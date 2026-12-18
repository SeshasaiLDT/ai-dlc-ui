import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { usePlatform, useSession } from '../../app/PlatformContext';
import type { Tone } from '../tasks/status';
import { PlatformError } from '../../platform/errors';
import type {
  AccessMode,
  AssignmentView,
  ConnectionView,
  KnowledgeIsolation,
  ResourceType,
} from '../../platform/types';
import { useInitiative } from '../shell/InitiativeLayout';

/**
 * A platform administrator asks for everything; an initiative administrator must name their
 * initiative and is answered only about it. The platform decides which the caller is.
 */
export function useScope(): { initiative_id?: string } {
  const { initiativeId, access } = useInitiative();
  return useMemo(
    () => (access.platformAdmin ? {} : { initiative_id: initiativeId }),
    [access.platformAdmin, initiativeId],
  );
}

export const connectionsKey = (initiativeId: string) => [initiativeId, 'connections'];
export const statusKey = (initiativeId: string) => [initiativeId, 'platform-status'];
export const assignmentsKey = (initiativeId: string) => [initiativeId, 'assignments'];

export function useConnections() {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const scope = useScope();
  return useQuery({
    queryKey: connectionsKey(initiativeId),
    queryFn: async () => (await call('connection.list', scope)).items,
  });
}

export function useCatalog(enabled = true) {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const scope = useScope();
  return useQuery({
    queryKey: [initiativeId, 'connection-catalog'],
    queryFn: async () => (await call('connection.catalog', scope)).providers,
    staleTime: 300_000,
    enabled,
  });
}

export function useAssignments() {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  return useQuery({
    queryKey: assignmentsKey(initiativeId),
    queryFn: () => call('connection.assignments', { initiative_id: initiativeId }),
  });
}

/** The initiatives this account can open, for choosing where a connection may be used. */
export function useInitiativeChoices() {
  const { runtime } = usePlatform();
  const { token, subject } = useSession();
  const directory = runtime.ext.initiatives;
  return useQuery({
    queryKey: ['initiatives', subject],
    enabled: !!directory,
    queryFn: () => directory!.list(token),
  });
}

export const isForbidden = (error: unknown) =>
  error instanceof PlatformError && error.status === 403;
export const hasCode = (error: unknown, code: string) =>
  error instanceof PlatformError && error.code === code;

export const ACCESS_LABELS: Record<AccessMode, string> = {
  read_only: 'Read only',
  read_write: 'Read and write',
};

export const HEALTH: Record<ConnectionView['health'], [string, Tone]> = {
  healthy: ['Healthy', 'good'],
  unhealthy: ['Unhealthy', 'bad'],
  unknown: ['Not tested', 'neutral'],
};

export const RESOURCE_GROUPS: [ResourceType, string, string][] = [
  ['git_repository', 'Repositories', 'repository'],
  ['jira', 'Jira', 'Jira'],
  ['servicenow', 'ServiceNow', 'ServiceNow'],
  ['knowledge', 'Knowledge sources', 'knowledge source'],
];

export const ISOLATION: [KnowledgeIsolation, string, string][] = [
  [
    'dedicated_instance',
    'Dedicated database',
    "The whole database instance holds only this initiative's knowledge.",
  ],
  [
    'separate_location',
    'Separate table',
    "The database is shared, but this table holds only this initiative's knowledge.",
  ],
  [
    'filtered_shared_location',
    'Shared table, filtered',
    'Other initiatives use the same table. The platform always filters rows to this initiative.',
  ],
];

export function describeTarget(assignment: AssignmentView): string {
  const { target } = assignment;
  if (target.repository) return [target.owner, target.repository].filter(Boolean).join('/');
  if (target.table) {
    const isolation = ISOLATION.find(([id]) => id === target.isolation)?.[1];
    return `${[target.namespace, target.table].filter(Boolean).join('.')}${isolation ? `, ${isolation.toLowerCase()}` : ''}`;
  }
  return '';
}

/** Enough of a version to tell two apart; the whole value is in the title. */
export const shortVersion = (version: string) =>
  version.length > 8 ? `${version.slice(0, 8)}…` : version;
