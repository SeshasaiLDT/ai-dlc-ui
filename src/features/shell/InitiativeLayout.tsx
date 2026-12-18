import { Link, NavLink, Outlet, useLocation, useOutletContext, useParams } from 'react-router';
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ContextBar } from '../../app/ContextBar';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { initiativePath } from '../../app/nav';
import { useAccess, type Access } from '../../app/useAccess';
import { useCurrentWorkspace } from '../../app/workspaceContext';
import { ErrorState, Loading } from '../../components/states';
import { PlatformError } from '../../platform/errors';
import { Sidebar } from './Sidebar';

export interface InitiativeOutlet {
  initiativeId: string;
  access: Access;
}

export const useInitiative = () => useOutletContext<InitiativeOutlet>();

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

const WIDE = '(min-width: 48rem)';
const SIDEBAR_KEY = 'aidlc.sidebar';

function subscribeWide(listener: () => void) {
  if (typeof matchMedia !== 'function') return () => {};
  const query = matchMedia(WIDE);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
const isWide = () => typeof matchMedia !== 'function' || matchMedia(WIDE).matches;

/**
 * Wide screens keep the sidebar beside the conversation and remember if it was collapsed. Narrow
 * screens show it over the page, closed by default, and close it again after any navigation.
 */
function useSidebar() {
  const wide = useSyncExternalStore(subscribeWide, isWide);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === 'closed';
    } catch {
      return false;
    }
  });
  const [overlay, setOverlay] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setOverlay(false), [pathname]);
  useEffect(() => {
    if (wide || !overlay) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOverlay(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [wide, overlay]);

  const open = wide ? !collapsed : overlay;
  const toggle = () => {
    if (!wide) return setOverlay((value) => !value);
    setCollapsed((value) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, value ? 'open' : 'closed');
      } catch {
        // The preference simply is not remembered.
      }
      return !value;
    });
  };
  return { open, toggle, close: () => (wide ? toggle() : setOverlay(false)), mobile: !wide };
}

export function InitiativeLayout() {
  const { initiativeId = '' } = useParams();
  // Keyed so that no component state survives a switch to another initiative.
  return <InitiativeFrame key={initiativeId} initiativeId={initiativeId} />;
}

function InitiativeFrame({ initiativeId }: { initiativeId: string }) {
  const { runtime } = usePlatform();
  const access = useAccess(initiativeId);
  const [workspace] = useCurrentWorkspace(initiativeId);
  const name = useInitiativeName(initiativeId);
  const sidebar = useSidebar();
  const sidebarId = useId();
  const base = initiativePath(initiativeId);
  const denied = access.error instanceof PlatformError && access.error.status === 403;
  const chat = /\/chat(\/|$)/.test(useLocation().pathname);

  return (
    <div
      className="app"
      data-sidebar={sidebar.open ? 'open' : 'closed'}
      data-mobile={sidebar.mobile}
    >
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Sidebar
        id={sidebarId}
        initiativeId={initiativeId}
        access={access.data}
        open={sidebar.open}
        mobile={sidebar.mobile}
        onClose={sidebar.close}
      />
      {sidebar.mobile && sidebar.open ? (
        // Tapping outside closes the drawer. Keyboard users have Escape and the close button.
        <div className="scrim" aria-hidden="true" onClick={sidebar.close} />
      ) : null}
      <div className="workarea">
        {runtime.mode === 'demo' ? (
          <p className="demo-banner">
            Demo mode: all data and results are fixtures. Nothing is sent to a platform.
          </p>
        ) : null}
        <header className="topbar">
          <button
            type="button"
            className="quiet toggle"
            aria-expanded={sidebar.open}
            aria-controls={sidebarId}
            onClick={sidebar.toggle}
          >
            <span aria-hidden="true" className="icon">
              ☰
            </span>
            <span className="toggle-label">
              {sidebar.open ? 'Collapse sidebar' : 'Open sidebar'}
            </span>
          </button>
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
        </header>
        <main id="main" tabIndex={-1} className={chat ? 'main-chat' : undefined}>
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
