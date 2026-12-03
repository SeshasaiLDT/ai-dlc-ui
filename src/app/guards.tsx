import { Navigate, Outlet, useLocation } from 'react-router';
import { Loading } from '../components/states';
import { usePlatform } from './PlatformContext';

/**
 * A usability guard, not authorization: it avoids showing screens that cannot work. Every piece
 * of data behind it is authorized by the platform.
 */
export function RequireSession() {
  const { state } = usePlatform();
  const location = useLocation();
  if (state.status === 'loading') return <Loading label="Checking your session…" />;
  if (state.status !== 'authenticated') {
    // Signing out is deliberate; every other loss of session returns to where the user was.
    const query =
      state.reason === 'signed_out'
        ? ''
        : `?returnTo=${encodeURIComponent(location.pathname + location.search)}`;
    return <Navigate to={`/signin${query}`} replace />;
  }
  return <Outlet />;
}
