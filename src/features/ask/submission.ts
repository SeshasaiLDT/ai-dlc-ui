/**
 * Drives one task submission: session, task, plan, start. `task.create` is not idempotent, so the
 * progress of a submission is recorded and a task is created at most once per submission. When
 * the outcome of creation is unknown, only the user may decide to submit again.
 */
import type { Call } from '../../platform/client';
import { describeError, PlatformError } from '../../platform/errors';
import type { PlanStep } from '../../platform/types';

export interface Draft {
  initiativeId: string;
  workspaceId: string;
  title: string;
  message: string;
  steps: PlanStep[];
  /** Workflow named by the routing service, when Auto chose the steps. */
  workflow?: string | null;
}

export interface Submission {
  phase: 'sending' | 'unknown' | 'incomplete' | 'started';
  draft: Draft;
  sessionId?: string;
  taskId?: string;
  problem?: string;
}

const listeners = new Set<() => void>();
const inFlight = new Set<string>();

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const submissionKey = (subject: string, initiativeId: string, workspaceId: string) =>
  `aidlc.submission.${JSON.stringify([subject, initiativeId, workspaceId])}`;

export const readRaw = (key: string) => sessionStorage.getItem(key);

export function parse(key: string, raw: string | null): Submission | null {
  if (!raw) return null;
  const value = JSON.parse(raw) as Submission;
  if (value.phase !== 'sending' || inFlight.has(key)) return value;
  // The page was reloaded while sending: nobody is waiting for the answer any more.
  return { ...value, phase: value.taskId ? 'incomplete' : 'unknown' };
}

function write(key: string, value: Submission | null) {
  if (value) sessionStorage.setItem(key, JSON.stringify(value));
  else sessionStorage.removeItem(key);
  listeners.forEach((listener) => listener());
}

export const clearSubmission = (key: string) => write(key, null);

/**
 * Starts or continues the submission stored under `key`. Returns the task ID once execution is
 * admitted, or `null` if it did not get that far (the stored submission says why). A second call
 * while one is running does nothing.
 */
export async function submit(call: Call, key: string, draft: Draft): Promise<string | null> {
  if (inFlight.has(key)) return null;
  const previous = parse(key, readRaw(key));
  // Continue an unfinished task with its original content, never a new one.
  const resumable = previous?.phase === 'incomplete' && previous.taskId ? previous : null;
  const current: Submission = resumable
    ? { ...resumable, phase: 'sending', problem: undefined }
    : { phase: 'sending', draft };
  inFlight.add(key);
  write(key, current);
  const scope = {
    initiative_id: current.draft.initiativeId,
    workspace_id: current.draft.workspaceId,
  };
  try {
    if (!current.taskId) {
      current.sessionId = (await call('session.start', { ...scope })).session_id;
      current.taskId = (
        await call('task.create', {
          ...scope,
          title: current.draft.title,
          session_id: current.sessionId,
        })
      ).task_id;
      write(key, current);
      try {
        // Keeps the request readable later. Not idempotent, so a failure is not retried.
        await call('session.append_event', {
          ...scope,
          session_id: current.sessionId,
          kind: 'user_message',
          text: current.draft.message,
          task_id: current.taskId,
        });
      } catch {
        // The task still runs without the history entry.
      }
    }
    const task = { ...scope, task_id: current.taskId };
    await call('task.submit_plan', { ...task, steps: current.draft.steps });
    await call('task.start', task);
    inFlight.delete(key);
    write(key, null);
    return task.task_id;
  } catch (error) {
    inFlight.delete(key);
    const unknown = error instanceof PlatformError && error.outcomeUnknown;
    if (current.taskId) {
      write(key, { ...current, phase: 'incomplete', problem: describeError(error) });
    } else if (unknown) {
      write(key, { ...current, phase: 'unknown', problem: describeError(error) });
    } else {
      write(key, null);
      throw error;
    }
    return null;
  }
}
