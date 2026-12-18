import { describe, expect, it } from 'vitest';
import type { Envelope, Transport } from './client';
import { PlatformError } from './errors';
import { createHttpExtensions } from './httpExtensions';
import type { InitiativeProfile } from './extensions';

type Reply = { status: number; body: unknown };

function fake(replies: Record<string, Reply>) {
  const sent: { envelope: Envelope; token: string }[] = [];
  const transport: Transport = {
    async send(envelope, token) {
      sent.push({ envelope, token });
      return replies[envelope.operation] ?? { status: 404, body: { error: 'unknown' } };
    },
  };
  return { ext: createHttpExtensions(transport), sent };
}

const approval = {
  approval_id: 'a1',
  version: 1,
  status: 'pending',
  tool: 'git',
  operation: 'push',
  risk: 'high',
  target: { repository_id: 'repo-one', branch_name: 'feature/x' },
  requested_by: 'owner',
  requested_at: '2026-12-02T09:00:00Z',
  reason: 'Initiative policy requires human approval.',
  decided_by: null,
  decided_at: null,
  task: { task_id: 't1', workspace_id: 'w1' },
  effect: 'Task is waiting.',
  evidence: [{ artifact_id: 'art-1' }],
  can_decide: true,
};

describe('approvals', () => {
  it('maps the platform record and sends the version the reviewer saw', async () => {
    const { ext, sent } = fake({
      'approval.list': { status: 200, body: { items: [approval] } },
      'approval.reject': { status: 200, body: { ...approval, status: 'rejected', version: 2 } },
    });
    const [item] = await ext.approvals!.list('tok', { initiative_id: 'i' });
    expect(item).toMatchObject({
      task_id: 't1',
      workspace_id: 'w1',
      artifact_ids: ['art-1'],
      can_decide: true,
    });
    expect(item.target).toContain('repo-one');
    const decided = await ext.approvals!.decide('tok', {
      initiative_id: 'i',
      approval_id: 'a1',
      decision: 'reject',
      expected_version: 1,
    });
    expect(decided.status).toBe('rejected');
    expect(sent[1].envelope).toEqual({
      operation: 'approval.reject',
      request: { initiative_id: 'i', approval_id: 'a1', expected_version: 1 },
    });
    expect(sent[1].token).toBe('tok');
  });

  it('surfaces the platform refusal instead of faking success', async () => {
    const { ext } = fake({
      'approval.approve': { status: 409, body: { error: 'stale_approval' } },
    });
    await expect(
      ext.approvals!.decide('t', {
        initiative_id: 'i',
        approval_id: 'a1',
        decision: 'approve',
        expected_version: 1,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'stale_approval' });
  });
});

describe('routing', () => {
  const routed = {
    outcome: 'routed',
    reason: 'workflow_matched',
    capability: 'investigation',
    workflow_id: 'triage',
    invocation_input: { objective: 'why slow' },
    missing_inputs: [],
  };

  it('turns the selected capability into one step carrying the server-named inputs', async () => {
    const { ext, sent } = fake({ 'route.resolve': { status: 200, body: routed } });
    const plan = await ext.routing!.resolve('t', { initiative_id: 'i', content: 'why slow' });
    if (plan.outcome !== 'routed') throw new Error('expected a routed plan');
    expect(plan.workflow).toBe('triage');
    expect(plan.steps).toHaveLength(1);
    expect(plan.steps[0]).toMatchObject({
      step_id: 'investigation',
      capability: 'investigation',
      invocation: { input: { objective: 'why slow' } },
    });
    // No known inputs are sent unless the user supplied some.
    expect(sent[0].envelope.request).toEqual({ initiative_id: 'i', content: 'why slow' });
  });

  it('sends the answers the user gave to a clarification as known inputs', async () => {
    const { ext, sent } = fake({
      'route.resolve': {
        status: 200,
        body: {
          ...routed,
          capability: 'implementation',
          invocation_input: { objective: 'x', repository_id: 'api' },
        },
      },
    });
    const plan = await ext.routing!.resolve('t', {
      initiative_id: 'i',
      content: 'x',
      known_inputs: { repository_id: 'api' },
    });
    expect(sent[0].envelope.request).toMatchObject({ known_inputs: { repository_id: 'api' } });
    expect(plan).toMatchObject({
      outcome: 'routed',
      steps: [{ invocation: { input: { objective: 'x', repository_id: 'api' } } }],
    });
  });

  it.each(['needs_input', 'unresolved', 'unavailable', 'denied', 'invalid'])(
    'reports %s as the platform said it, without choosing for the user',
    async (outcome) => {
      const { ext } = fake({
        'route.resolve': {
          status: 200,
          body: { ...routed, outcome, capability: null, missing_inputs: ['repository_id'] },
        },
      });
      await expect(
        ext.routing!.resolve('t', { initiative_id: 'i', content: 'x' }),
      ).resolves.toEqual({
        outcome,
        reason: 'workflow_matched',
        capability: null,
        workflow: 'triage',
        missing_inputs: ['repository_id'],
      });
    },
  );

  it('treats a capability this console does not know as unavailable', async () => {
    const { ext } = fake({
      'route.resolve': { status: 200, body: { ...routed, capability: 'something_new' } },
    });
    await expect(
      ext.routing!.resolve('t', { initiative_id: 'i', content: 'x' }),
    ).resolves.toMatchObject({ outcome: 'unavailable', capability: 'something_new' });
  });

  it('reads the initiative options the platform offers every member', async () => {
    const { ext, sent } = fake({
      'initiative.options': {
        status: 200,
        body: {
          initiative_id: 'i',
          name: 'I',
          repositories: [{ id: 'api', name: 'api', access: 'read_write' }],
          jira_projects: [],
          artifact_stores: ['s'],
          workflows: ['triage'],
          capabilities: ['investigation'],
        },
      },
    });
    const options = await ext.options!.get('t', { initiative_id: 'i' });
    expect(sent[0].envelope.operation).toBe('initiative.options');
    expect(options.repositories).toEqual([{ id: 'api', name: 'api', access: 'read_write' }]);
    expect(options.capabilities).toEqual(['investigation']);
  });
});

describe('administration', () => {
  const profile = { initiative: { id: 'i', name: 'I' } } as InitiativeProfile;

  it('assembles configuration, history and members, newest revision last', async () => {
    const { ext } = fake({
      'initiative.get': { status: 200, body: { revision: 2, profile } },
      'initiative.revisions': {
        status: 200,
        body: {
          current_revision: 2,
          items: [
            {
              revision: 2,
              reason: 'updated',
              created_at: '2026-12-02T10:00:00Z',
              source_revision: null,
            },
            {
              revision: 1,
              reason: 'created',
              created_at: '2026-12-01T10:00:00Z',
              source_revision: null,
            },
          ],
        },
      },
      'membership.list': {
        status: 200,
        body: { items: [{ principal_id: 'p', roles: ['viewer'], enabled: true, etag: 'e1' }] },
      },
    });
    const config = await ext.admin!.get('t', { initiative_id: 'i' });
    expect(config.current.revision).toBe(2);
    expect(config.revisions.map((item) => item.revision)).toEqual([1, 2]);
    expect(config.revisions[0].profile).toBeUndefined();
    expect(config.memberships[0].etag).toBe('e1');
    expect(ext.admin!.rollback).toBeUndefined();
  });

  it('withholds members from a caller without membership management', async () => {
    const { ext } = fake({
      'initiative.get': { status: 200, body: { revision: 1, profile } },
      'initiative.revisions': {
        status: 200,
        body: {
          current_revision: 1,
          items: [
            {
              revision: 1,
              reason: 'created',
              created_at: '2026-12-01T10:00:00Z',
              source_revision: null,
            },
          ],
        },
      },
      'membership.list': { status: 403, body: { error: 'authorization_failed' } },
    });
    const config = await ext.admin!.get('t', { initiative_id: 'i' });
    expect(config.managesMembers).toBe(false);
  });

  it('activates the whole profile against the expected revision and reports stale ones', async () => {
    const { ext, sent } = fake({
      'initiative.activate': { status: 409, body: { error: 'stale_revision' } },
    });
    const error = await ext
      .admin!.activate('t', { initiative_id: 'i', profile, expected_revision: 3 })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PlatformError);
    expect(sent[0].envelope.request).toEqual({
      initiative_id: 'i',
      profile,
      expected_revision: 3,
    });
  });
});

describe('initiatives', () => {
  it('lists what the server returned', async () => {
    const { ext } = fake({
      'initiative.list': {
        status: 200,
        body: {
          items: [{ initiative_id: 'a', name: 'A', description: null, revision: 1, roles: [] }],
        },
      },
    });
    expect(await ext.initiatives!.list('t')).toEqual([
      { initiative_id: 'a', name: 'A', description: '' },
    ]);
  });
});
