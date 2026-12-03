import { Outlet } from 'react-router';
import { useInitiative } from '../shell/InitiativeLayout';

/** Avoids showing screens the server would refuse. The server enforces access itself. */
export function RequireAdmin() {
  const context = useInitiative();
  if (!context.access.admin) {
    return (
      <div className="state state-error" role="alert">
        <p>You do not have administration access to this initiative.</p>
      </div>
    );
  }
  return <Outlet context={context} />;
}
