import { useQuery } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useOutletContext, useParams } from 'react-router';
import { ContextBar } from '../../app/ContextBar';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { adminNav, everydayNav, initiativePath, type NavItem } from '../../app/nav';
import { useAccess, type Access } from '../../app/useAccess';
import { useCurrentWorkspace } from '../../app/workspaceContext';
import { ErrorState, Loading } from '../../components/states';
import { PlatformError } from '../../platform/errors';
import { AppHeader } from './AppHeader';

export interface InitiativeOutlet {
  initiativeId: string;
  access: Access;
}

export const useInitiative = () => useOutletContext<InitiativeOutlet>();

function NavGroup({
  title,
  items,
  base,
}: {
  title: string;
  items: readonly NavItem[];
  base: string;
}) {
  return (
    <div className="nav-group">
      <h2>{title}</h2>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <NavLink to={`${base}/${item.path}`} end={item.path === 'admin'}>
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The name where the server provides one; otherwise the ID the user opened. */
function useInitiativeName(initiativeId: string): string {
  const { runtime } = usePlatform();
  const { token, subject } = useSession();
  const directory = runtime.ext.initiatives;
  const query = useQuery({
    queryKey: ['initiatives', subject],
    enabled: !!directory,
    queryFn: () => directory!.list(token),
  });
  return query.data?.find((item) => item.initiative_id === initiativeId)?.name ?? initiativeId;
}

export function InitiativeLayout() {
  const { initiativeId = '' } = useParams();
  // Keyed so that no component state survives a switch to another initiative.
  return <InitiativeFrame key={initiativeId} initiativeId={initiativeId} />;
}

function InitiativeFrame({ initiativeId }: { initiativeId: string }) {
  const access = useAccess(initiativeId);
  const [workspace] = useCurrentWorkspace(initiativeId);
  const name = useInitiativeName(initiativeId);
  const base = initiativePath(initiativeId);
  const denied = access.error instanceof PlatformError && access.error.status === 403;

  return (
    <div className="app">
      <AppHeader>
        <ContextBar
          initiative={name}
          workspace={
            access.data && workspace ? (
              <Link to={`${base}/workspaces/${encodeURIComponent(workspace.id)}`}>
                {workspace.name}
              </Link>
            ) : null
          }
        />
        <Link to="/initiatives" className="switch">
          Switch initiative
        </Link>
      </AppHeader>
      <div className="app-body">
        {access.data ? (
          <nav aria-label="Primary" className="app-nav">
            <NavGroup title="Work" items={everydayNav} base={base} />
            {access.data.admin ? (
              <NavGroup title="Administration" items={adminNav} base={base} />
            ) : null}
          </nav>
        ) : null}
        <main id="main" tabIndex={-1}>
          {access.isPending ? <Loading label="Checking your access…" /> : null}
          {denied ? (
            <div className="state state-error" role="alert">
              <p>You do not have access to this initiative.</p>
              <NavLink to="/initiatives">Choose another initiative</NavLink>
            </div>
          ) : access.error ? (
            <ErrorState error={access.error} onRetry={() => void access.refetch()} />
          ) : null}
          {access.data && !access.error ? (
            <Outlet context={{ initiativeId, access: access.data } satisfies InitiativeOutlet} />
          ) : null}
        </main>
      </div>
    </div>
  );
}
