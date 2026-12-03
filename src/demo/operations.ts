/** Fixture answers for the platform's operations, using the platform's envelopes and codes. */
import type { Workspace } from '../platform/types';
import { fail, grantFor, nextId, now, record, type DemoState } from './store';
import { taskOperations } from './tasks';
import type { Persona } from './data';

export interface Context {
  state: DemoState;
  persona: Persona;
  grant: ReturnType<typeof grantFor>;
  initiativeId: string;
}

// Requests arrive as untyped JSON, as they would at the platform boundary.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Handler = (context: Context, request: any) => unknown;

/** As the platform does, a workspace the caller may not see is reported like a missing one. */
export function visibleWorkspace(
  { state, persona, initiativeId }: Context,
  workspaceId: string,
  write = false,
): Workspace {
  const workspace = state.workspaces.find(
    (item) => item.workspace_id === workspaceId && item.initiative_id === initiativeId,
  );
  if (!workspace || (workspace.visibility !== 'initiative' && workspace.owner_id !== persona.id)) {
    return fail(404, 'workspace_not_found');
  }
  if (write && workspace.status !== 'active') fail(409, 'workspace_archived');
  return workspace;
}

export const operations: Record<string, Handler> = {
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
    if (!grant.capabilities.length) fail(403, 'authorization_failed');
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
        (!request.target_id || event.target_id === request.target_id),
    );
    return { items: items.slice(0, request.limit ?? 25), next_cursor: null };
  },
};

Object.assign(operations, taskOperations);
