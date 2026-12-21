/** Fixture answers for the platform's operations, using the platform's envelopes and codes. */
import type { Workspace } from '../platform/types';
import { visibleWorkspace, type Handler } from './access';
import { fail, nextId, now, record } from './store';

export const workspaceOperations: Record<string, Handler> = {
  'access.get': ({ grant, persona, initiativeId }) => ({
    initiative_id: initiativeId,
    initiative_name: initiativeId,
    initiative_revision: 1,
    roles: [grant.role],
    capabilities: grant.capabilities,
    tool_permissions: [],
    admin_permissions: [],
    can_create_workspace: grant.capabilities.length > 0 || grant.policyAdmin,
    can_decide_approvals: grant.approver,
    can_manage_configuration: grant.policyAdmin,
    can_manage_memberships: false,
    can_manage_connections: grant.policyAdmin || !!persona.platformAdmin,
    platform_admin: !!persona.platformAdmin,
  }),
  'workspace.list': ({ state, persona, initiativeId }, request) => ({
    items: state.workspaces.filter(
      (item) =>
        item.initiative_id === initiativeId &&
        item.status === (request.status ?? 'active') &&
        (request.scope === 'initiative'
          ? item.visibility === 'initiative'
          : item.owner_id === persona.id),
    ),
    next_cursor: null,
  }),
  'workspace.create': ({ state, persona, grant, initiativeId }, request) => {
    if (!grant.capabilities.length && !grant.policyAdmin) fail(403, 'authorization_failed');
    const workspace: Workspace = {
      workspace_id: nextId(state, 'ws'),
      initiative_id: initiativeId,
      name: request.name,
      description: request.description ?? '',
      owner_id: persona.id,
      owner_provider: 'demo',
      visibility: request.visibility ?? 'private',
      status: 'active',
      created_at: now(),
      updated_at: now(),
      archived_at: null,
      revision: 1,
    };
    state.workspaces.unshift(workspace);
    record(state, persona, initiativeId, 'workspace.created', 'workspace', workspace.workspace_id);
    return workspace;
  },
  'workspace.open': (context, request) => {
    const workspace = visibleWorkspace(context, request.workspace_id);
    const inWorkspace = (item: { workspace_id: string }) =>
      item.workspace_id === workspace.workspace_id;
    return {
      workspace,
      tasks: { items: context.state.tasks.filter(inWorkspace), next_cursor: null },
      sessions: { items: context.state.sessions.filter(inWorkspace), next_cursor: null },
    };
  },
  'workspace.archive': (context, request) => {
    const { state, persona, grant, initiativeId } = context;
    const workspace = visibleWorkspace(context, request.workspace_id);
    if (workspace.owner_id !== persona.id && !grant.policyAdmin) fail(403, 'authorization_failed');
    if (workspace.status === 'archived') return workspace;
    if (workspace.revision !== request.expected_revision) fail(409, 'stale_revision');
    Object.assign(workspace, {
      status: 'archived',
      archived_at: now(),
      updated_at: now(),
      revision: workspace.revision + 1,
    });
    record(state, persona, initiativeId, 'workspace.archived', 'workspace', workspace.workspace_id);
    return workspace;
  },
  'audit.list': ({ state, grant, initiativeId }, request) => {
    if (!grant.policyAdmin) fail(403, 'authorization_failed');
    const items = state.audit.filter(
      (event) =>
        event.initiative_id === initiativeId &&
        (!request.target_type || event.target_type === request.target_type) &&
        (!request.target_id || event.target_id === request.target_id),
    );
    return { items: items.slice(0, request.limit ?? 25), next_cursor: null };
  },
};
