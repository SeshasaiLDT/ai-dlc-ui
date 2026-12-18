/**
 * Builds the visible conversation from what the platform recorded: the session's events and the
 * workspace's tasks. Nothing is invented. A task that has no recorded message still appears,
 * under its own title, so a turn is never hidden because a history write failed.
 */
import type { SessionEvent, TaskRecord } from '../../platform/types';

export interface Turn {
  key: string;
  kind: 'user' | 'assistant' | 'note';
  text: string;
  at: string;
  taskId: string | null;
  principal: string | null;
  /** The text is the task's title, because no message was recorded for it. */
  fromTitle?: boolean;
}

export function buildTurns(events: SessionEvent[], tasks: TaskRecord[], sessionId: string): Turn[] {
  const ordered = [...events].sort((a, b) => a.sequence - b.sequence);
  const turns: Turn[] = [];
  const covered = new Set<string>();
  for (const event of ordered) {
    if (event.kind === 'task_created') continue;
    if (event.kind === 'user_message' && event.task_id) covered.add(event.task_id);
    turns.push({
      key: `event-${event.sequence}`,
      kind:
        event.kind === 'user_message'
          ? 'user'
          : event.kind === 'assistant_message'
            ? 'assistant'
            : 'note',
      text: event.text,
      at: event.created_at,
      taskId: event.kind === 'user_message' ? event.task_id : null,
      principal: event.principal_id,
    });
  }
  for (const task of tasks) {
    if (task.session_id !== sessionId || covered.has(task.task_id)) continue;
    turns.push({
      key: `task-${task.task_id}`,
      kind: 'user',
      text: task.title,
      at: task.created_at,
      taskId: task.task_id,
      principal: task.principal_id,
      fromTitle: true,
    });
  }
  // Array.prototype.sort is stable, so events that share a time keep their recorded order.
  return turns.sort((a, b) => a.at.localeCompare(b.at));
}

/** The last thing the user said, when no task answered it: the router needs to explain. */
export function unanswered(turns: Turn[]): Turn | null {
  const last = turns.at(-1);
  return last && last.kind === 'user' && !last.taskId && !last.fromTitle ? last : null;
}

export type Recency = 'Today' | 'Yesterday' | 'Previous 7 days' | 'Earlier';
const ORDER: Recency[] = ['Today', 'Yesterday', 'Previous 7 days', 'Earlier'];

export function recency(startedAt: string, now: Date): Recency {
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate());
  const started = new Date(startedAt);
  if (Number.isNaN(started.getTime())) return 'Earlier';
  const days = Math.round((day(now).getTime() - day(started).getTime()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return days <= 7 ? 'Previous 7 days' : 'Earlier';
}

export function groupByRecency<T extends { started_at: string }>(
  items: T[],
  now = new Date(),
): { label: Recency; items: T[] }[] {
  const groups = new Map<Recency, T[]>();
  for (const item of [...items].sort((a, b) => b.started_at.localeCompare(a.started_at))) {
    const label = recency(item.started_at, now);
    groups.set(label, [...(groups.get(label) ?? []), item]);
  }
  return ORDER.filter((label) => groups.has(label)).map((label) => ({
    label,
    items: groups.get(label)!,
  }));
}
