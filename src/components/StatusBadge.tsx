import type { Tone } from '../features/tasks/status';

/** Status is always words; colour only reinforces it. */
export function StatusBadge({ label, tone }: { label: string; tone: Tone }) {
  return <span className={`badge badge-${tone}`}>{label}</span>;
}
