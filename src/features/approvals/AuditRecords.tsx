import { useQuery } from '@tanstack/react-query';
import { formatTime } from '../../app/format';
import { usePlatform } from '../../app/PlatformContext';
import { ErrorState, Loading } from '../../components/states';
import type { AuditEvent } from '../../platform/types';

export function AuditTable({ events }: { events: AuditEvent[] }) {
  if (!events.length) return <p>No audit events.</p>;
  return (
    <ul className="rows">
      {events.map((event) => (
        <li key={event.event_id}>
          <span>
            <strong>{event.action}</strong> by {event.actor.id}
          </span>
          <span>
            {event.target_type} <code>{event.target_id}</code>
          </span>
          <span className="meta">
            {event.result} · {formatTime(event.occurred_at)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The platform lets initiative policy administrators read the audit trail. */
export function AuditRecords({
  initiativeId,
  targetType,
  targetId,
}: {
  initiativeId: string;
  targetType: string;
  targetId: string;
}) {
  const { call } = usePlatform();
  const query = useQuery({
    queryKey: [initiativeId, 'audit', targetType, targetId],
    queryFn: () =>
      call('audit.list', {
        initiative_id: initiativeId,
        target_type: targetType,
        target_id: targetId,
      }),
  });
  return (
    <>
      <h3>Audit record</h3>
      {query.isPending ? <Loading label="Loading audit record…" /> : null}
      {query.error ? <ErrorState error={query.error} /> : null}
      {query.data ? <AuditTable events={query.data.items} /> : null}
    </>
  );
}
