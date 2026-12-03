/** Fixture answers for the platform's operations, using the platform's envelopes and codes. */
import { fail, grantFor, type DemoState } from './store';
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

export const operations: Record<string, Handler> = {
  'workspace.list': () => ({ items: [], next_cursor: null }),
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
