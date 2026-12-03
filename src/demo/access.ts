/** Shared shape of a fixture request and the workspace visibility rule. */
import type { Workspace } from '../platform/types';
import type { Persona } from './data';
import { fail, grantFor, type DemoState } from './store';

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
