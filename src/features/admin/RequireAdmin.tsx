import { Outlet } from 'react-router';
import { useInitiative } from '../shell/InitiativeLayout';

/** The one way the console says a screen is not for this account. */
export function NoAccess() {
  return (
    <div className="state state-error" role="alert">
      <p>You do not have administration access to this initiative.</p>
    </div>
  );
}

/** Avoids showing screens the server would refuse. The server enforces access itself. */
export function RequireAdmin({
  access = 'admin',
}: {
  access?: 'admin' | 'connections' | 'platformAdmin';
}) {
  const context = useInitiative();
  if (!context.access[access]) return <NoAccess />;
  return <Outlet context={context} />;
}
