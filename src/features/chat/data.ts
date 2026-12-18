import { useQuery } from '@tanstack/react-query';
import { usePlatform } from '../../app/PlatformContext';
import type { Page, Session, Workspace } from '../../platform/types';

/** Follows cursors, bounded, so a long list never turns into an unbounded loop. */
export async function allPages<T>(
  fetchPage: (cursor?: string) => Promise<Page<T>>,
  maxPages = 10,
): Promise<{ items: T[]; complete: boolean }> {
  const items: T[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const result = await fetchPage(cursor);
    items.push(...result.items);
    if (!result.next_cursor) return { items, complete: true };
    cursor = result.next_cursor;
  }
  return { items, complete: false };
}

/** Workspaces the caller can use, own and shared, de-duplicated. */
export function useWorkspaces(initiativeId: string) {
  const { call } = usePlatform();
  return useQuery({
    queryKey: [initiativeId, 'workspaces', 'writable'],
    queryFn: async () => {
      const [mine, shared] = await Promise.all(
        (['mine', 'initiative'] as const).map((scope) =>
          call('workspace.list', { initiative_id: initiativeId, scope, limit: 100 }),
        ),
      );
      const byId = new Map<string, Workspace>();
      for (const item of [...mine.items, ...shared.items]) byId.set(item.workspace_id, item);
      return [...byId.values()];
    },
  });
}

/** The conversations of one workspace, newest first. */
export function useSessions(initiativeId: string, workspaceId: string | undefined) {
  const { call } = usePlatform();
  return useQuery({
    queryKey: [initiativeId, 'sessions', workspaceId],
    enabled: !!workspaceId,
    queryFn: async () => {
      const { items, complete } = await allPages<Session>((cursor) =>
        call('session.list', {
          initiative_id: initiativeId,
          workspace_id: workspaceId!,
          limit: 100,
          ...(cursor ? { cursor } : {}),
        }),
      );
      return {
        items: items.sort((a, b) => b.started_at.localeCompare(a.started_at)),
        complete,
      };
    },
  });
}
