/**
 * Information architecture. Navigation is organised around what people work on, never around
 * agents or protocols. See docs/information-architecture.md.
 */
export interface NavItem {
  id: string;
  label: string;
  /** Path below `/i/:initiativeId`. */
  path: string;
}

export const everydayNav: readonly NavItem[] = [
  { id: 'workspaces', label: 'Workspaces', path: 'workspaces' },
  { id: 'ask', label: 'Ask AI-DLC', path: 'ask' },
  { id: 'tasks', label: 'Task history', path: 'tasks' },
  { id: 'approvals', label: 'Approvals', path: 'approvals' },
];

export const adminNav: readonly NavItem[] = [
  { id: 'configuration', label: 'Configuration', path: 'admin' },
  { id: 'audit', label: 'Audit history', path: 'admin/audit' },
];

export function initiativePath(initiativeId: string, ...segments: string[]): string {
  return ['/i', encodeURIComponent(initiativeId), ...segments].join('/');
}
