import type { ReactNode } from 'react';

/** Always-visible statement of where the user is working. */
export function ContextBar({
  initiative,
  workspace,
}: {
  initiative: string;
  workspace?: ReactNode;
}) {
  return (
    <dl className="context-bar" aria-label="Current context">
      <div>
        <dt>Initiative</dt>
        <dd data-testid="active-initiative">{initiative}</dd>
      </div>
      {workspace ? (
        <div>
          <dt>Workspace</dt>
          <dd data-testid="active-workspace">{workspace}</dd>
        </div>
      ) : null}
    </dl>
  );
}
