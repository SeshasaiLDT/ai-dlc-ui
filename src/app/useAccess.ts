import { useQuery } from '@tanstack/react-query';
import { PlatformError } from '../platform/errors';
import { usePlatform } from './PlatformContext';

export interface Access {
  /** Server confirmed this caller may read initiative administration data. */
  admin: boolean;
}

/**
 * Derived only from server decisions. The platform has no "who am I" operation, so membership is
 * checked with a one-item workspace listing and administration with a one-item audit listing.
 * This drives what is shown; the platform authorizes every request regardless.
 */
export function useAccess(initiativeId: string) {
  const { call } = usePlatform();
  return useQuery<Access>({
    queryKey: [initiativeId, 'access'],
    queryFn: async () => {
      await call('workspace.list', { initiative_id: initiativeId, limit: 1 });
      try {
        await call('audit.list', { initiative_id: initiativeId, limit: 1 });
        return { admin: true };
      } catch (error) {
        if (error instanceof PlatformError && (error.status === 403 || error.status === 503)) {
          return { admin: false };
        }
        throw error;
      }
    },
    staleTime: 60_000,
  });
}
