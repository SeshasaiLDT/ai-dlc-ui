/**
 * Information architecture. Navigation is organised around what people work on, never around
 * agents or protocols. See docs/information-architecture.md.
 */
export interface NavItem {
  id: string;
  label: string;
  /** Relative initiative path or absolute platform administration path. */
  path: string;
  /** Which server-granted access lists it. Administration items default to `admin`. */
  requires?: 'admin' | 'connections' | 'platformAdmin';
}

/** Conversations are the home of the console: New chat and the history live above this list. */
export const everydayNav: readonly NavItem[] = [
  { id: 'workspaces', label: 'Workspaces', path: 'workspaces' },
  { id: 'tasks', label: 'Task history', path: 'tasks' },
  { id: 'approvals', label: 'Approvals', path: 'approvals' },
];

export const adminNav: readonly NavItem[] = [
  { id: 'configuration', label: 'Configuration', path: 'admin' },
  { id: 'connections', label: 'Connections', path: 'admin/connections', requires: 'connections' },
  { id: 'models', label: 'Models', path: 'admin/models', requires: 'connections' },
  { id: 'audit', label: 'Audit history', path: 'admin/audit' },
  {
    id: 'initiatives',
    label: 'Manage initiatives',
    path: '/admin/initiatives',
    requires: 'platformAdmin',
  },
];

/** The administration destinations the server's access answer allows this caller to see. */
export function adminNavFor(access: {
  admin: boolean;
  connections: boolean;
  platformAdmin?: boolean;
}): NavItem[] {
  return adminNav.filter((item) => access[item.requires ?? 'admin']);
}

export function initiativePath(initiativeId: string, ...segments: string[]): string {
  return ['/i', encodeURIComponent(initiativeId), ...segments].join('/');
}
