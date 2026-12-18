/**
 * Sends one turn of a conversation. A turn is a request typed in the conversation (Auto routing),
 * a request with an explicitly chosen action, an answer to a clarification, or the continuation
 * of a submission that stopped part-way. Every path ends in the same platform sequence as before:
 * session, task, plan, start, then one bounded resume. The console never decides what a request
 * means; where it needs routing it asks the platform and shows the platform's answer.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import type { Capability } from '../../app/capabilities';
import { initiativePath } from '../../app/nav';
import { usePlatform, useSession } from '../../app/PlatformContext';
import type { RouteOutcome } from '../../platform/extensions';
import { stepFor, type ActionForm } from './actions';
import {
  parse,
  readRaw,
  recordUnrouted,
  submissionKey,
  submit,
  subscribe,
  type Draft,
} from './submission';

export type Routed = Extract<RouteOutcome, { outcome: 'routed' }>;

export type SendInput =
  | { kind: 'auto'; text: string }
  | { kind: 'resolved'; routed: Routed; text: string; reply?: string }
  | { kind: 'explicit'; capability: Capability; form: ActionForm }
  | { kind: 'continue'; draft: Draft };

export interface SendResult {
  /** `stopped`: nothing was sent, or the sign-in ended; the recovery record says what is left. */
  status: 'sent' | 'unrouted' | 'stopped';
  sessionId?: string;
}

const firstLine = (text: string, max: number) => text.split('\n')[0].slice(0, max);

export function useTurnSender({
  initiativeId,
  workspaceId,
  sessionId,
}: {
  initiativeId: string;
  workspaceId: string;
  sessionId: string | null;
}) {
  const { call, runtime } = usePlatform();
  const { subject, token } = useSession();
  const client = useQueryClient();
  const navigate = useNavigate();
  const routing = runtime.ext.routing;
  const key = submissionKey(subject, initiativeId, workspaceId);
  const raw = useSyncExternalStore(subscribe, () => readRaw(key));
  const scope = { initiative_id: initiativeId, workspace_id: workspaceId };
  const conversationPath = (id: string) => initiativePath(initiativeId, 'chat', workspaceId, id);

  const mutation = useMutation({
    mutationFn: async (input: SendInput): Promise<SendResult> => {
      let draft: Draft;
      if (input.kind === 'continue') {
        draft = input.draft;
      } else if (input.kind === 'explicit') {
        const objective = input.form.objective.trim();
        draft = {
          initiativeId,
          workspaceId,
          title: firstLine(objective, 200),
          message: objective.slice(0, 2000),
          workflow: null,
          steps: [stepFor(input.capability, input.form)],
          sessionId,
        };
      } else {
        let routed: Routed;
        if (input.kind === 'resolved') {
          routed = input.routed;
        } else {
          if (!routing) throw new Error('routing_unavailable');
          const outcome = await routing.resolve(token, {
            initiative_id: initiativeId,
            content: input.text,
          });
          // Routing may outlive the sign-in that asked for it.
          if (call.ended()) return { status: 'stopped' };
          if (outcome.outcome !== 'routed') {
            const id = await recordUnrouted(call, scope, sessionId, input.text);
            // The clarification shown next is this very answer, not a second request.
            client.setQueryData([initiativeId, 'clarify', id, input.text.slice(0, 2000)], outcome);
            return { status: 'unrouted', sessionId: id };
          }
          routed = outcome;
        }
        draft = {
          initiativeId,
          workspaceId,
          title: firstLine(input.text, 200),
          message: (input.kind === 'resolved' ? (input.reply ?? input.text) : input.text).slice(
            0,
            2000,
          ),
          workflow: routed.workflow,
          steps: routed.steps,
          sessionId,
        };
      }
      const submitted = await submit(call, key, draft);
      if (!submitted) return { status: 'stopped' };
      const { taskId } = submitted;
      // Execution is one long request. The conversation reports progress from the platform.
      void call('task.resume', { ...scope, task_id: taskId })
        .catch(() => {})
        .finally(() => {
          if (call.ended()) return;
          void client.invalidateQueries({ queryKey: [initiativeId, 'task', taskId] });
        });
      return { status: 'sent', sessionId: submitted.sessionId };
    },
  });

  // Held until the caller has reset its input: a second submit can arrive after the submission
  // resolves and before the next render, and must not create a second task.
  const locked = useRef(false);
  const run = async (
    input: SendInput,
    afterSend?: (result: SendResult) => void,
  ): Promise<SendResult | null> => {
    if (locked.current) return null;
    locked.current = true;
    try {
      const result = await mutation.mutateAsync(input);
      if (call.ended() || result.status === 'stopped') return result;
      void client.invalidateQueries({ queryKey: [initiativeId] });
      afterSend?.(result);
      if (result.sessionId) navigate(conversationPath(result.sessionId), { replace: !sessionId });
      return result;
    } catch {
      // The error is on `mutation`, where the composer shows it.
      return null;
    } finally {
      locked.current = false;
    }
  };

  const pending = parse(key, raw);
  return {
    run,
    key,
    routing: !!routing,
    error: mutation.error,
    reset: mutation.reset,
    sending: mutation.isPending || pending?.phase === 'sending',
    /** A submission that did not finish. Only its owner is offered it. */
    unfinished: pending && pending.phase !== 'sending' && !mutation.isPending ? pending : null,
  };
}

export type TurnSender = ReturnType<typeof useTurnSender>;
