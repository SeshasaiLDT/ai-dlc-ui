import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link, useParams } from 'react-router';
import { initiativePath } from '../../app/nav';
import { usePlatform } from '../../app/PlatformContext';
import { TechnicalDetails } from '../../app/TechnicalDetails';
import { useCurrentWorkspace } from '../../app/workspaceContext';
import { ErrorState, Loading } from '../../components/states';
import { useInitiative } from '../shell/InitiativeLayout';
import { TaskList } from '../tasks/TaskList';
import { ArchiveWorkspace } from './ArchiveWorkspace';

export function WorkspacePage() {
  const { initiativeId } = useInitiative();
  const { workspaceId = '' } = useParams();
  const { call } = usePlatform();
  const [, setCurrent] = useCurrentWorkspace(initiativeId);
  const query = useQuery({
    queryKey: [initiativeId, 'workspace', workspaceId],
    queryFn: () =>
      call('workspace.open', { initiative_id: initiativeId, workspace_id: workspaceId }),
  });
  const workspace = query.data?.workspace;
  const name = workspace?.name;

  useEffect(() => {
    if (name) setCurrent({ id: workspaceId, name });
  }, [name, workspaceId, setCurrent]);

  if (query.isPending) return <Loading label="Opening workspace…" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const active = workspace!.status === 'active';

  return (
    <>
      <div className="page-head">
        <h1>{workspace!.name}</h1>
        {active ? (
          <div className="actions">
            <Link
              className="button primary"
              to={`${initiativePath(initiativeId, 'ask')}?workspace=${encodeURIComponent(workspaceId)}`}
            >
              Ask AI-DLC
            </Link>
            <ArchiveWorkspace workspace={workspace!} />
          </div>
        ) : (
          <span className="tag">Archived, read-only</span>
        )}
      </div>
      {workspace!.description ? <p>{workspace!.description}</p> : null}
      <h2>Tasks</h2>
      <Tasks initiativeId={initiativeId} workspaceId={workspaceId} />
      <TechnicalDetails>
        <p>
          Workspace ID <code>{workspace!.workspace_id}</code> · revision {workspace!.revision}
        </p>
      </TechnicalDetails>
    </>
  );
}

/** Newest first, as the platform pages them. */
function Tasks({ initiativeId, workspaceId }: { initiativeId: string; workspaceId: string }) {
  const { call } = usePlatform();
  const query = useInfiniteQuery({
    queryKey: [initiativeId, 'tasks', workspaceId, 'paged'],
    queryFn: ({ pageParam }) =>
      call('task.list', {
        initiative_id: initiativeId,
        workspace_id: workspaceId,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: '',
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
  if (query.isPending) return <Loading label="Loading tasks…" />;
  if (!query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return (
    <>
      <TaskList
        initiativeId={initiativeId}
        tasks={query.data.pages.flatMap((page) => page.items)}
      />
      {query.hasNextPage ? (
        <button type="button" onClick={() => void query.fetchNextPage()}>
          Load older tasks
        </button>
      ) : null}
    </>
  );
}
