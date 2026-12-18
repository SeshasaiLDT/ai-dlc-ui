/** Fixture for the approval operations the platform does not expose yet. */
import type { Extensions, ToolApproval } from '../platform/extensions';
import { fail, grantFor, load, now, personaFor, record, save, type StoredApproval } from './store';
import type { Persona } from './data';
import { artifactOperations } from './artifacts';
import type { Handler } from './access';

const canDecide = (persona: Persona, item: StoredApproval) =>
  grantFor(persona, item.initiative_id).approver && item.requested_by !== persona.id;

const present = (persona: Persona, item: StoredApproval): ToolApproval => ({
  ...item,
  can_decide: canDecide(persona, item),
});

export const demoApprovals: NonNullable<Extensions['approvals']> = {
  async list(token, { initiative_id }) {
    const persona = personaFor(token);
    grantFor(persona, initiative_id);
    const state = load();
    return state.approvals
      .filter((item) => item.initiative_id === initiative_id)
      .map((item) => present(persona, item));
  },
  async get(token, { initiative_id, approval_id }) {
    const persona = personaFor(token);
    grantFor(persona, initiative_id);
    const item =
      load().approvals.find(
        (entry) => entry.approval_id === approval_id && entry.initiative_id === initiative_id,
      ) ?? fail(404, 'approval_not_found');
    return present(persona, item);
  },
  async decide(token, { initiative_id, approval_id, decision, expected_version }) {
    const persona = personaFor(token);
    grantFor(persona, initiative_id);
    const state = load();
    const item =
      state.approvals.find(
        (entry) => entry.approval_id === approval_id && entry.initiative_id === initiative_id,
      ) ?? fail(404, 'approval_not_found');
    const status = decision === 'approve' ? 'approved' : 'rejected';
    if (!canDecide(persona, item)) fail(403, 'authorization_failed');
    if (item.status !== 'pending') {
      // As the platform's service does: repeating your own decision is a no-op.
      if (item.status === status && item.decided_by === persona.id) {
        return present(persona, item);
      }
      fail(409, 'conflict');
    }
    if (item.version !== expected_version) fail(409, 'stale_revision');
    Object.assign(item, {
      status,
      version: item.version + 1,
      decided_by: persona.id,
      decided_at: now(),
    });
    const task = state.tasks.find((entry) => entry.task_id === item.task_id);
    if (task?.waiting_reason === 'approval_pending') {
      Object.assign(
        task,
        status === 'approved'
          ? { waiting_reason: 'queued', updated_at: now() }
          : { state: 'failed', waiting_reason: null, execution_state: 'failed' },
      );
      const execution = state.executions[item.task_id];
      if (execution && status === 'rejected') {
        execution.state = 'failed';
        execution.steps = execution.steps.map((step) => ({ ...step, state: 'cancelled' }));
      }
    }
    record(state, persona, initiative_id, `approval.${status}`, 'approval', approval_id);
    save(state);
    return present(persona, item);
  },
};

export const signOffOperations: Record<string, Handler> = {
  'artifact.approve': (context, request) => {
    const { state, persona, grant, initiativeId } = context;
    if (!grant.approver) fail(403, 'authorization_failed');
    artifactOperations['artifact.get'](context, request);
    const item = state.artifacts.find((a) => a.record.artifact_id === request.artifact_id)!;
    if (item.record.created_by === persona.id) fail(409, 'self_approval_denied');
    if (!item.approval) {
      item.approval = {
        artifact_id: item.record.artifact_id,
        sha256: item.record.sha256,
        approved_by: persona.id,
        approved_at: now(),
      };
      record(state, persona, initiativeId, 'artifact.approved', 'artifact', request.artifact_id);
    }
    return { artifact: item.record, approval: item.approval };
  },
};
