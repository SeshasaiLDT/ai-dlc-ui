import type { TaskRecord } from '../../platform/types';

export type Tone = 'neutral' | 'busy' | 'good' | 'warn' | 'bad';

const WAITING: Record<string, [string, Tone]> = {
  not_started: ['Not started', 'neutral'],
  approval_pending: ['Waiting for approval', 'warn'],
  queued: ['Queued', 'busy'],
  retry_backoff: ['Waiting to retry', 'warn'],
  reconciliation_required: ['Outcome unknown, needs reconciliation', 'warn'],
  cancellation_pending: ['Cancelling', 'warn'],
};

/** Names a state exactly as the platform reports it; nothing is inferred or upgraded. */
export function taskStatus(task: TaskRecord): { label: string; tone: Tone } {
  if (task.state === 'waiting') {
    const [label, tone] = WAITING[task.waiting_reason ?? ''] ?? ['Waiting', 'neutral'];
    return { label, tone };
  }
  if (task.state === 'running') return { label: 'Running', tone: 'busy' };
  if (task.state === 'completed') return { label: 'Completed', tone: 'good' };
  if (task.state === 'cancelled') return { label: 'Cancelled', tone: 'neutral' };
  return task.execution_state === 'partial'
    ? { label: 'Partially completed', tone: 'bad' }
    : { label: 'Failed', tone: 'bad' };
}
