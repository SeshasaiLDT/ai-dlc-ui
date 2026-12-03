import { useQueries, useQuery } from '@tanstack/react-query';
import { usePlatform } from '../../app/PlatformContext';
import { ErrorState, Loading } from '../../components/states';
import type { Workspace } from '../../platform/types';
import { useInitiative } from '../shell/InitiativeLayout';
import { TaskList } from './TaskList';

const WORKSPACES = 10;

/** The platform lists tasks per workspace only, so history covers the workspaces listed here. */
export function HistoryPage() {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const workspaces = useQuery({
    queryKey: [initiativeId, 'workspaces', 'history'],
    queryFn: async () => {
      const byId = new Map<string, Workspace>();
      let more = false;
      for (const scope of ['mine', 'initiative'] as const) {
        const page = await call('workspace.list', {
          initiative_id: initiativeId,
          scope,
          limit: WORKSPACES,
        });
        more ||= !!page.next_cursor;
        page.items.forEach((item) => byId.set(item.workspace_id, item));
      }
      return { items: [...byId.values()], more };
    },
  });
  const tasks = useQueries({
    queries: (workspaces.data?.items ?? []).map((workspace) => ({
      queryKey: [initiativeId, 'tasks', workspace.workspace_id],
      queryFn: () =>
        call('task.list', {
          initiative_id: initiativeId,
          workspace_id: workspace.workspace_id,
        }),
    })),
  });
  const failed = tasks.find((query) => query.error);

  return (
    <>
      <h1>Task history</h1>
      <p className="meta">
        The newest tasks from active workspaces you own or that are shared. Open a workspace for its
        full list, including archived workspaces.
        {workspaces.data?.more ? ' Only the first workspaces are included.' : ''}
      </p>
      {workspaces.isPending || tasks.some((query) => query.isPending) ? (
        <Loading label="Loading tasks…" />
      ) : null}
      {workspaces.error ? <ErrorState error={workspaces.error} /> : null}
      {failed ? (
        <>
          <p>Some workspaces could not be loaded, so this list is incomplete.</p>
          <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />
        </>
      ) : null}
      {workspaces.data && tasks.every((query) => !query.isPending) ? (
        <TaskList
          initiativeId={initiativeId}
          tasks={tasks.flatMap((query) => query.data?.items ?? [])}
        />
      ) : null}
    </>
  );
}
