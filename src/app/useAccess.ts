import { useQuery } from '@tanstack/react-query';
import { usePlatform } from './PlatformContext';

export interface Access {
  /** The server says this caller may manage the initiative's configuration and read its audit. */
  admin: boolean;
  /** The server says this caller may decide tool approvals. */
  approver: boolean;
  /** The server says this caller may manage memberships. */
  members: boolean;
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
      };
    },
    staleTime: 60_000,
  });
}
