import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { usePlatform } from '../../app/PlatformContext';
import { ConfirmDialog } from '../../components/Dialog';
import { EmptyState, ErrorState, Loading } from '../../components/states';
import { describeError } from '../../platform/errors';
import type {
  AssignmentSlot,
  AssignmentView,
  ConnectionView,
  RetrievalOptions,
} from '../../platform/types';
import { NoAccess } from '../admin/RequireAdmin';
import { AuditRecords } from '../approvals/AuditRecords';
import { useInitiative } from '../shell/InitiativeLayout';
import { AssignDialog } from './AssignDialog';
import { AuditPanel } from './AuditPanel';
import type { Saved } from './ConnectionsPage';
import {
  ACCESS_LABELS,
  assignmentsKey,
  describeTarget,
  hasCode,
  isForbidden,
  RESOURCE_GROUPS,
  useAssignments,
} from './data';

const sameSlot = (slot: AssignmentSlot) => (item: AssignmentView) =>
  item.resource_type === slot.resource_type &&
  item.logical_resource_id === slot.logical_resource_id;

function Retrieval({ options }: { options: RetrievalOptions }) {
  return (
    <>
      <h4>How knowledge is searched</h4>
      <p className="meta">
        Set for this deployment of the platform. It applies to every knowledge source above.
      </p>
      <dl className="facts compact">
        <dt>Search mode</dt>
        <dd>
          {options.mode === 'hybrid'
            ? 'Hybrid (meaning and keywords)'
            : options.mode === 'semantic'
              ? 'Semantic (meaning)'
              : options.mode}
        </dd>
        <dt>Reranking</dt>
        <dd>{options.reranking ? 'On' : 'Off'}</dd>
        <dt>Embedding profile</dt>
        <dd>
          {options.embedding_profile} ({options.embedding_dimensions} dimensions)
        </dd>
        <dt>Candidates</dt>
        <dd>
          {options.candidates_per_leg} from each search, {options.rerank_candidates} considered for
          reranking
        </dd>
      </dl>
    </>
  );
}

/** What this initiative's configuration declares, and which connection serves each of them. */
export function Assignments({
  connections,
  onSaved,
}: {
  connections: ConnectionView[];
  onSaved: (saved: Saved | null) => void;
}) {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const client = useQueryClient();
  const query = useAssignments();
  const [assigning, setAssigning] = useState<AssignmentSlot | null>(null);
  const [removing, setRemoving] = useState<AssignmentView | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: assignmentsKey(initiativeId) });
  const remove = useMutation({
    mutationFn: (assignment: AssignmentView) =>
      call('connection.unassign', {
        initiative_id: initiativeId,
        resource_type: assignment.resource_type,
        logical_resource_id: assignment.logical_resource_id,
        expected_revision: assignment.revision,
      }),
    onSuccess: (view) => {
      onSaved({ text: 'Assignment removed.', audit_recorded: view.audit_recorded });
      setRemoving(null);
    },
    onSettled: refresh,
  });

  const heading = <h2>What this initiative uses</h2>;
  if (query.isPending) {
    return (
      <>
        {heading}
        <Loading label="Loading assignments…" />
      </>
    );
  }
  if (query.error) {
    return (
      <>
        {heading}
        {isForbidden(query.error) ? (
          <NoAccess />
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )}
      </>
    );
  }
  const { slots, items, retrieval } = query.data;
  const nameOf = (id: string) =>
    connections.find((item) => item.connection_id === id)?.display_name ?? id;

  return (
    <>
      {heading}
      <p className="meta">
        Each repository, tracker and knowledge source in this initiative&apos;s configuration can be
        served by one connection.
      </p>
      {!slots.length ? (
        <EmptyState title="Nothing to connect">
          <p>
            This initiative&apos;s configuration declares no repository, tracker or knowledge
            source.
          </p>
        </EmptyState>
      ) : null}
      {RESOURCE_GROUPS.map(([type, title]) => {
        const group = slots.filter((slot) => slot.resource_type === type);
        if (!group.length) return null;
        return (
          <section key={type} aria-label={title}>
            <h3>{title}</h3>
            <ul className="rows slots">
              {group.map((slot) => {
                const assignment = items.find(sameSlot(slot));
                const active = assignment?.status === 'active' ? assignment : null;
                const id = slot.logical_resource_id;
                return (
                  <li key={id} data-testid={`slot-${type}-${id}`}>
                    <span className="slot-name">
                      <strong>{slot.label}</strong>
                    </span>
                    <span className="slot-state">
                      {active ? (
                        <>
                          {nameOf(active.connection_id)} ·{' '}
                          {ACCESS_LABELS[active.access] ?? active.access}
                          {describeTarget(active) ? ` · ${describeTarget(active)}` : ''}
                        </>
                      ) : (
                        'Not connected'
                      )}
                    </span>
                    <span className="actions">
                      <button
                        type="button"
                        onClick={() => {
                          onSaved(null);
                          setAssigning(slot);
                        }}
                      >
                        {active ? 'Change' : 'Assign'} {id}
                      </button>
                      {active ? (
                        <button
                          type="button"
                          onClick={() => {
                            onSaved(null);
                            remove.reset();
                            setRemoving(active);
                          }}
                        >
                          Remove {id}
                        </button>
                      ) : null}
                    </span>
                    <AuditPanel label={`Audit history for ${id}`}>
                      <AuditRecords
                        initiativeId={initiativeId}
                        targetType="resource_binding"
                        targetId={`${type}:${id}`}
                      />
                    </AuditPanel>
                  </li>
                );
              })}
            </ul>
            {type === 'knowledge' && retrieval ? <Retrieval options={retrieval} /> : null}
          </section>
        );
      })}

      {assigning ? (
        <AssignDialog
          slot={assigning}
          existing={items.find(sameSlot(assigning)) ?? null}
          connections={connections}
          onClose={() => setAssigning(null)}
          onSaved={(view) => {
            onSaved({ text: 'Assignment saved.', audit_recorded: view.audit_recorded });
            setAssigning(null);
            void refresh();
          }}
        />
      ) : null}
      {removing ? (
        <ConfirmDialog
          title={`Remove the connection from ${removing.logical_resource_id}?`}
          confirmLabel="Remove assignment"
          busy={remove.isPending}
          error={
            hasCode(remove.error, 'stale_assignment')
              ? 'Someone else changed this assignment, so nothing was removed. The list has been reloaded: close this, check it and try again.'
              : remove.error
                ? describeError(remove.error)
                : null
          }
          onClose={() => setRemoving(null)}
          onConfirm={() => remove.mutate(removing)}
        >
          <p>
            {nameOf(removing.connection_id)} will no longer serve this resource. Work that needs it
            will stop until another connection is assigned.
          </p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
