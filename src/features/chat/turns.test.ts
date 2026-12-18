import { describe, expect, it } from 'vitest';
import type { SessionEvent, TaskRecord } from '../../platform/types';
import { buildTurns, groupByRecency, recency, unanswered } from './turns';

const event = (sequence: number, fields: Partial<SessionEvent>): SessionEvent => ({
  session_id: 's1',
  sequence,
  kind: 'user_message',
  text: `message ${sequence}`,
  task_id: null,
  artifact_id: null,
  principal_id: 'dana',
  created_at: `2026-12-01T09:0${sequence}:00.000Z`,
  ...fields,
});

const task = (id: string, fields: Partial<TaskRecord> = {}) =>
  ({
    task_id: id,
    session_id: 's1',
    title: `title ${id}`,
    principal_id: 'dana',
    created_at: '2026-12-01T09:05:30.000Z',
    ...fields,
  }) as TaskRecord;

describe('buildTurns', () => {
  it('orders the recorded messages and links each to its task', () => {
    const turns = buildTurns(
      [
        event(2, { task_id: 't2' }),
        event(1, { task_id: 't1' }),
        event(3, { kind: 'task_created' }),
      ],
      [],
      's1',
    );
    expect(turns.map((turn) => [turn.text, turn.taskId])).toEqual([
      ['message 1', 't1'],
      ['message 2', 't2'],
    ]);
  });

  it('keeps a task whose message was never recorded, under its title', () => {
    const turns = buildTurns([event(1, { task_id: 't1' })], [task('t1'), task('t9')], 's1');
    expect(turns.map((turn) => turn.key)).toEqual(['event-1', 'task-t9']);
    expect(turns[1]).toMatchObject({ text: 'title t9', fromTitle: true, taskId: 't9' });
  });

  it("ignores another conversation's tasks", () => {
    expect(buildTurns([], [task('t1', { session_id: 'other' })], 's1')).toEqual([]);
  });

  it('shows platform-written assistant messages and notes as such', () => {
    const turns = buildTurns(
      [event(1, { kind: 'assistant_message' }), event(2, { kind: 'note' })],
      [],
      's1',
    );
    expect(turns.map((turn) => turn.kind)).toEqual(['assistant', 'note']);
  });
});

describe('unanswered', () => {
  it('is the last user message when no task answered it', () => {
    const turns = buildTurns([event(1, { task_id: 't1' }), event(2, {})], [], 's1');
    expect(unanswered(turns)?.text).toBe('message 2');
  });

  it('is nothing once a task follows, or for a title-only task', () => {
    expect(
      unanswered(buildTurns([event(1, {}), event(2, { task_id: 't2' })], [], 's1')),
    ).toBeNull();
    expect(unanswered(buildTurns([], [task('t1')], 's1'))).toBeNull();
  });
});

describe('history grouping', () => {
  const now = new Date(2026, 11, 18, 12);
  it('labels by calendar day', () => {
    expect(recency(new Date(2026, 11, 18, 1).toISOString(), now)).toBe('Today');
    expect(recency(new Date(2026, 11, 17, 23).toISOString(), now)).toBe('Yesterday');
    expect(recency(new Date(2026, 11, 12).toISOString(), now)).toBe('Previous 7 days');
    expect(recency(new Date(2026, 10, 1).toISOString(), now)).toBe('Earlier');
    expect(recency('not a date', now)).toBe('Earlier');
  });

  it('groups newest first and drops empty groups', () => {
    const groups = groupByRecency(
      [
        { id: 'old', started_at: new Date(2026, 10, 1).toISOString() },
        { id: 'new', started_at: new Date(2026, 11, 18, 9).toISOString() },
        { id: 'newer', started_at: new Date(2026, 11, 18, 11).toISOString() },
      ],
      now,
    );
    expect(groups.map((group) => [group.label, group.items.map((item) => item.id)])).toEqual([
      ['Today', ['newer', 'new']],
      ['Earlier', ['old']],
    ]);
  });
});
