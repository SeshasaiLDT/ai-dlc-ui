import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { usePlatform } from '../../app/PlatformContext';
import { ErrorState, Loading } from '../../components/states';
import type { Operations } from '../../platform/types';
import { NoAccess } from '../admin/RequireAdmin';
import { AuditTable } from '../approvals/AuditRecords';
import { isForbidden } from './data';

/** Collapsed until asked for; the records are only read when it is opened. */
export function AuditPanel({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="audit-panel" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{label}</summary>
      {open ? children : null}
    </details>
  );
}

type PlatformTarget = Extract<Operations['audit.platform']['request'], { target_id: string }>;

/** Connection and model changes are recorded for the platform, not for one initiative. */
export function PlatformAuditRecords({
  targetType,
  targetId,
}: {
  targetType: PlatformTarget['target_type'];
  targetId: string;
}) {
  const { call } = usePlatform();
  const query = useQuery({
    queryKey: ['platform-audit', targetType, targetId],
    queryFn: () => call('audit.platform', { target_type: targetType, target_id: targetId }),
    staleTime: 0,
  });
  if (query.isPending) return <Loading label="Loading audit history…" />;
  if (isForbidden(query.error)) return <NoAccess />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <AuditTable events={query.data.items} />;
}
