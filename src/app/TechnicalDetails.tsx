import type { ReactNode } from 'react';

/** Execution internals stay collapsed until someone asks for them. */
export function TechnicalDetails({
  children,
  label = 'Technical details',
}: {
  children: ReactNode;
  label?: string;
}) {
  return (
    <details className="technical">
      <summary>{label}</summary>
      <div>{children}</div>
    </details>
  );
}
