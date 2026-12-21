import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { usePlatformAccess } from '../../app/useAccess';

export function AppHeader({ children }: { children?: ReactNode }) {
  const { runtime, signOut } = usePlatform();
  const session = useSession();
  const access = usePlatformAccess();
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      {runtime.mode === 'demo' ? (
        <p className="demo-banner">
          Demo mode: all data and results are fixtures. Nothing is sent to a platform.
        </p>
      ) : null}
      <header className="app-header">
        <Link to="/initiatives" className="brand">
          AI-DLC
        </Link>
        {access.data?.platform_admin ? <Link to="/admin/initiatives">Admin portal</Link> : null}
        {children}
        <div className="account">
          <span>{session.displayName}</span>
          <button type="button" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </header>
    </>
  );
}
