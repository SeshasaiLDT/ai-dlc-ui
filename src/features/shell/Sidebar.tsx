import { useQuery } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { Link, NavLink, useMatch, useNavigate } from 'react-router';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { adminNavFor, everydayNav, initiativePath, type NavItem } from '../../app/nav';
import type { Access } from '../../app/useAccess';
import { useCurrentWorkspace } from '../../app/workspaceContext';
import { groupByRecency } from '../chat/turns';
import { useSessions, useWorkspaces } from '../chat/data';
import { Logo } from './Logo';
import { SettingsDialog } from './SettingsDialog';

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
            <NavLink
              to={item.path.startsWith('/') ? item.path : `${base}/${item.path}`}
              end={item.path === 'admin'}
            >
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Where the person is and what they can return to: new chat, the initiative and workspace they
 * are working in, the workspace's conversations, and the rest of the console. Everything listed
 * comes from the platform; searching filters only the conversations already loaded.
 */
export function Sidebar({
  id,
  initiativeId,
  access,
  open,
  mobile,
  onClose,
}: {
  id: string;
  initiativeId: string;
  /** Absent while access is unknown or refused: only the way out is offered. */
  access: Access | undefined;
  open: boolean;
  mobile: boolean;
  onClose: () => void;
}) {
  const { runtime, signOut } = usePlatform();
  const { token, subject, displayName } = useSession();
  const navigate = useNavigate();
  const ids = useId();
  const base = initiativePath(initiativeId);
  const [settings, setSettings] = useState(false);
  const [search, setSearch] = useState('');
  const [current, setCurrent] = useCurrentWorkspace(initiativeId);
  const inConversation = useMatch('/i/:initiativeId/chat/:workspaceId/:sessionId');

  const directory = runtime.ext.initiatives;
  const initiatives = useQuery({
    queryKey: ['initiatives', subject],
    enabled: !!directory,
    queryFn: () => directory!.list(token),
  });
  const workspaces = useWorkspaces(initiativeId);
  const activeId =
    inConversation?.params.workspaceId ??
    workspaces.data?.find((item) => item.workspace_id === current?.id)?.workspace_id ??
    workspaces.data?.[0]?.workspace_id;
  const sessions = useSessions(initiativeId, access ? activeId : undefined);
  const groups = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const items = (sessions.data?.items ?? []).filter(
      (item) => !needle || (item.title || 'Untitled conversation').toLowerCase().includes(needle),
    );
    return groupByRecency(items);
  }, [sessions.data, search]);
  const shown = groups.reduce((total, group) => total + group.items.length, 0);

  // Each entry is listed only on the server's say-so; the platform authorizes every request.
  const administration = access ? adminNavFor(access) : [];

  const newChat = `${initiativePath(initiativeId, 'chat')}${activeId ? `?workspace=${encodeURIComponent(activeId)}` : ''}`;

  return (
    <aside id={id} className="sidebar" hidden={!open} aria-label="Sidebar" data-mobile={mobile}>
      <div className="sidebar-head">
        <Link to="/initiatives" className="brand" onClick={mobile ? onClose : undefined}>
          <Logo />
          <span>AI-DLC</span>
        </Link>
        <button type="button" className="quiet close-sidebar" onClick={onClose}>
          Close sidebar
        </button>
      </div>

      {access ? (
        <>
          <Link
            to={newChat}
            className="button primary new-chat"
            onClick={mobile ? onClose : undefined}
          >
            New chat
          </Link>

          <div className="side-section">
            <label htmlFor={`${ids}-initiative`}>Initiative</label>
            <select
              id={`${ids}-initiative`}
              value={initiativeId}
              onChange={(event) => navigate(initiativePath(event.target.value, 'chat'))}
            >
              {!initiatives.data?.some((item) => item.initiative_id === initiativeId) ? (
                <option value={initiativeId}>{initiativeId}</option>
              ) : null}
              {(initiatives.data ?? []).map((item) => (
                <option key={item.initiative_id} value={item.initiative_id}>
                  {item.name}
                </option>
              ))}
            </select>
            <Link to="/initiatives" className="switch" onClick={mobile ? onClose : undefined}>
              Switch initiative
            </Link>
            <label htmlFor={`${ids}-workspace`}>Workspace</label>
            <select
              id={`${ids}-workspace`}
              value={activeId ?? ''}
              disabled={!workspaces.data?.length}
              onChange={(event) => {
                const next = workspaces.data?.find(
                  (item) => item.workspace_id === event.target.value,
                );
                if (!next) return;
                setCurrent({ id: next.workspace_id, name: next.name });
                navigate(
                  `${initiativePath(initiativeId, 'chat')}?workspace=${encodeURIComponent(next.workspace_id)}`,
                );
              }}
            >
              {!workspaces.data?.length ? <option value="">No workspaces yet</option> : null}
              {(workspaces.data ?? []).map((item) => (
                <option key={item.workspace_id} value={item.workspace_id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>

          <div className="side-section history">
            <label htmlFor={`${ids}-search`}>Search conversations</label>
            <input
              id={`${ids}-search`}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search this workspace"
            />
            <p className="visually-hidden" role="status">
              {search.trim() ? `${shown} conversations match` : ''}
            </p>
            <nav aria-label="Conversations">
              {sessions.isPending && activeId ? (
                <p className="meta">Loading conversations…</p>
              ) : null}
              {sessions.error ? <p className="meta">Conversations could not be loaded.</p> : null}
              {sessions.data && !shown ? (
                <p className="meta">
                  {search.trim() ? 'No loaded conversation matches.' : 'No conversations yet.'}
                </p>
              ) : null}
              {groups.map((group) => (
                <div key={group.label} className="history-group">
                  <p className="group-label">{group.label}</p>
                  <ul>
                    {group.items.map((item) => (
                      <li key={item.session_id}>
                        <NavLink
                          to={initiativePath(
                            initiativeId,
                            'chat',
                            item.workspace_id,
                            item.session_id,
                          )}
                          onClick={mobile ? onClose : undefined}
                        >
                          {item.title || 'Untitled conversation'}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {sessions.data && !sessions.data.complete ? (
                <p className="meta">Showing the newest conversations only.</p>
              ) : null}
            </nav>
            {search.trim() ? (
              <p className="meta">Search covers the conversations loaded here.</p>
            ) : null}
          </div>

          <nav aria-label="Primary" className="app-nav">
            <NavGroup title="Work" items={everydayNav} base={base} />
            {administration.length ? (
              <NavGroup title="Administration" items={administration} base={base} />
            ) : null}
          </nav>
        </>
      ) : (
        <Link to="/initiatives" className="switch">
          Switch initiative
        </Link>
      )}

      <div className="sidebar-foot">
        <span className="account-name">{displayName}</span>
        <div className="actions">
          <button type="button" onClick={() => setSettings(true)}>
            Settings
          </button>
          <button type="button" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </div>
      {settings ? <SettingsDialog onClose={() => setSettings(false)} /> : null}
    </aside>
  );
}
