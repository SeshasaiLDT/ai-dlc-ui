/**
 * Drives one task submission: session, task, plan, start. `task.create` is not idempotent, so the
 * progress of a submission is recorded and a task is created at most once per submission. When
 * the outcome of creation is unknown, only the user may decide to submit again.
 *
 * A submission belongs to the sign-in that started it: it sends nothing once that ends. What it
 * had learned stays in the recovery record, which is keyed by the account that started it.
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
  /** Which run wrote this record. A late run never overwrites a newer or dismissed one. */
  attempt?: string;
}

const listeners = new Set<() => void>();
const inFlight = new Map<string, Call>();

function isRunning(key: string) {
  const call = inFlight.get(key);
  return !!call && !call.ended();
}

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
  if (value.phase !== 'sending' || isRunning(key)) return value;
  // The page was reloaded or the sign-in ended while sending: nobody will finish this.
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
 * admitted, or `null` if it did not get that far or the sign-in ended (the stored submission says
 * what is left). A second call while one is running does nothing.
 */
export async function submit(call: Call, key: string, draft: Draft): Promise<string | null> {
  if (call.ended() || isRunning(key)) return null;
  const previous = parse(key, readRaw(key));
  // Continue an unfinished task with its original content, never a new one.
  const resumable = previous?.phase === 'incomplete' && previous.taskId ? previous : null;
  const attempt = `${Date.now()}-${Math.random()}`;
  const current: Submission = resumable
    ? { ...resumable, phase: 'sending', problem: undefined, attempt }
    : { phase: 'sending', draft, attempt };
  inFlight.set(key, call);
  write(key, current);

  const save = (value: Submission | null) => {
    const raw = readRaw(key);
    if (raw && (JSON.parse(raw) as Submission).attempt === attempt) write(key, value);
  };
  const finish = () => {
    if (inFlight.get(key) === call) inFlight.delete(key);
  };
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
      save(current);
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
    finish();
    if (call.ended()) {
      // Admitted but not dispatched. Leave it for the original account to continue.
      const problem = describeError(new PlatformError(401, 'session_ended'));
      save({ ...current, phase: 'incomplete', problem });
      return null;
    }
    save(null);
    return task.task_id;
  } catch (error) {
    finish();
    const unknown = error instanceof PlatformError && error.outcomeUnknown;
    if (current.taskId) {
      save({ ...current, phase: 'incomplete', problem: describeError(error) });
    } else if (unknown) {
      save({ ...current, phase: 'unknown', problem: describeError(error) });
    } else {
      save(null);
      if (!call.ended()) throw error;
    }
    return null;
  }
}
