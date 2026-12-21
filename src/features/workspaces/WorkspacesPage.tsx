import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { formatTime } from '../../app/format';
import { initiativePath } from '../../app/nav';
import { usePlatform } from '../../app/PlatformContext';
import { EmptyState, ErrorState, Loading } from '../../components/states';
import { useInitiative } from '../shell/InitiativeLayout';
import { ArchiveWorkspace } from './ArchiveWorkspace';
import { CreateWorkspaceDialog } from './CreateWorkspaceDialog';

export function WorkspacesPage() {
  const { initiativeId, access } = useInitiative();
  const { call } = usePlatform();
  const navigate = useNavigate();
  const [scope, setScope] = useState<'mine' | 'initiative'>('mine');
  const [status, setStatus] = useState<'active' | 'archived'>('active');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);

  const query = useInfiniteQuery({
    queryKey: [initiativeId, 'workspaces', scope, status],
    queryFn: ({ pageParam }) =>
      call('workspace.list', {
        initiative_id: initiativeId,
        scope,
        status,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: '',
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
  const loaded = query.data?.pages.flatMap((page) => page.items) ?? [];
  const needle = search.trim().toLowerCase();
  const shown = loaded.filter((item) =>
    `${item.name} ${item.description}`.toLowerCase().includes(needle),
  );

  return (
    <>
      <div className="page-head">
        <h1>Workspaces</h1>
        {access.canCreateWorkspace ? (
          <button type="button" className="primary" onClick={() => setCreating(true)}>
            New workspace
          </button>
        ) : null}
      </div>
      <div className="filters">
        <div>
          <label htmlFor="scope">Show</label>
          <select
            id="scope"
            value={scope}
            onChange={(event) => setScope(event.target.value as typeof scope)}
          >
            <option value="mine">My workspaces</option>
            <option value="initiative">Shared with the team</option>
          </select>
        </div>
        <div>
          <label htmlFor="status">Status</label>
          <select
            id="status"
            value={status}
            onChange={(event) => setStatus(event.target.value as typeof status)}
          >
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </select>
        </div>
        <div>
          <label htmlFor="search">Search loaded workspaces</label>
          <input
            id="search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>
      {query.isPending ? <Loading label="Loading workspaces…" /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {query.data && !shown.length ? (
        <EmptyState title={needle ? 'No loaded workspace matches.' : `No ${status} workspaces.`}>
          {query.hasNextPage ? <p>There are more to load.</p> : null}
        </EmptyState>
      ) : null}
      <ul className="cards">
        {shown.map((item) => (
          <li key={item.workspace_id}>
            <h2>
              <Link to={initiativePath(initiativeId, 'workspaces', item.workspace_id)}>
                {item.name}
              </Link>
            </h2>
            {item.description ? <p>{item.description}</p> : null}
            <p className="meta">
              {item.visibility === 'initiative' ? 'Shared' : 'Private'} · updated{' '}
              {formatTime(item.updated_at)}
            </p>
            {item.status === 'active' ? <ArchiveWorkspace workspace={item} /> : null}
          </li>
        ))}
      </ul>
      {query.hasNextPage ? (
        <button
          type="button"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? 'Loading…' : 'Load more'}
        </button>
      ) : null}
      {creating ? (
        <CreateWorkspaceDialog
          initiativeId={initiativeId}
          onClose={() => setCreating(false)}
          onCreated={(workspace) =>
            navigate(initiativePath(initiativeId, 'workspaces', workspace.workspace_id))
          }
        />
      ) : null}
    </>
  );
}
