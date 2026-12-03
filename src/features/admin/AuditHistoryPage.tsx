import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { usePlatform } from '../../app/PlatformContext';
import { ErrorState, Loading } from '../../components/states';
import { AuditTable } from '../approvals/AuditRecords';
import { useInitiative } from '../shell/InitiativeLayout';

export function AuditHistoryPage() {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const [day, setDay] = useState('');
  const query = useInfiniteQuery({
    queryKey: [initiativeId, 'audit', 'day', day],
    queryFn: ({ pageParam }) =>
      call('audit.list', {
        initiative_id: initiativeId,
        ...(day ? { day } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: '',
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
  return (
    <>
      <h1>Audit history</h1>
      <label htmlFor="audit-day">Day (UTC, today if empty)</label>
      <input
        id="audit-day"
        type="date"
        value={day}
        onChange={(event) => setDay(event.target.value)}
      />
      {query.isPending ? <Loading label="Loading audit history…" /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {query.data ? <AuditTable events={query.data.pages.flatMap((page) => page.items)} /> : null}
      {query.hasNextPage ? (
        <button type="button" onClick={() => void query.fetchNextPage()}>
          Load more
        </button>
      ) : null}
    </>
  );
}
