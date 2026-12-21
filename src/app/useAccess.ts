import { useQuery } from '@tanstack/react-query';
import { usePlatform, useSession } from './PlatformContext';

export interface Access {
  /** The server says this caller may manage the initiative's configuration and read its audit. */
  admin: boolean;
  /** The server says this caller may decide tool approvals. */
  approver: boolean;
  /** The server says this caller may manage memberships. */
  members: boolean;
  /** Capability IDs the server granted this caller in this initiative. */
  capabilities: string[];
  /** The server says this caller may create workspaces. */
  canCreateWorkspace: boolean;
  /** The server says this caller may manage connections and models for this initiative. */
  connections: boolean;
  /** The server says this caller is a platform administrator. */
  platformAdmin: boolean;
}

/**
 * Derived only from the platform's `access.get` answer, which is computed from the caller's
 * current membership and roles. It decides what is shown; the platform authorizes every request.
 * A non-member is refused (403), which the layout reports as no access.
 */
export function useAccess(initiativeId: string) {
  const { call } = usePlatform();
  return useQuery<Access>({
    queryKey: [initiativeId, 'access'],
    queryFn: async () => {
      const view = await call('access.get', { initiative_id: initiativeId });
      return {
        admin: view.can_manage_configuration,
        approver: view.can_decide_approvals,
        members: view.can_manage_memberships,
        capabilities: view.capabilities,
        canCreateWorkspace: view.can_create_workspace,
        // A platform that predates connections does not answer these: nothing is offered.
        connections: view.can_manage_connections === true,
        platformAdmin: view.platform_admin === true,
      };
    },
    staleTime: 60_000,
  });
}

/** Global administration is independent of membership in any particular initiative. */
export function usePlatformAccess() {
  const { call } = usePlatform();
  const { subject } = useSession();
  return useQuery({
    queryKey: ['platform-access', subject],
    queryFn: () => call('platform.access', {}),
    staleTime: 60_000,
    retry: false,
  });
}
