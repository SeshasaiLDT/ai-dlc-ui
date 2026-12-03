import type { ReactNode } from 'react';
import { describeError } from '../platform/errors';

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <p className="state state-loading" role="status">
      {label}
    </p>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="state state-error" role="alert">
      <p>{describeError(error)}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="state state-empty">
      <p>
        <strong>{title}</strong>
      </p>
      {children}
    </div>
  );
}

/** A feature the platform does not support yet. States the dependency; offers no substitute. */
export function Unavailable({ title, dependency }: { title: string; dependency: string }) {
  return (
    <div className="state state-unavailable" data-testid="unavailable">
      <p>
        <strong>{title} is not available from the platform yet.</strong>
      </p>
      <p>Backend dependency: {dependency}</p>
    </div>
  );
}

/** Marks content produced by demo fixtures so it is never mistaken for platform data. */
export function FixtureTag() {
  return <span className="tag tag-fixture">Fixture</span>;
}
