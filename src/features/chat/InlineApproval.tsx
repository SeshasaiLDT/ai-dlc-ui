/**
 * Governed operations are decided in the conversation they came from. The request, target, risk,
 * reason and evidence are the platform's own record; the decision applies to the version the
 * reviewer saw, or not at all, and the answer shown is always the one read back.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatTime } from '../../app/format';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { ConfirmDialog } from '../../components/Dialog';
import { ErrorState } from '../../components/states';
import { StatusBadge } from '../../components/StatusBadge';
import { describeError, PlatformError } from '../../platform/errors';
import type { ToolApproval } from '../../platform/extensions';
import { useInitiative } from '../shell/InitiativeLayout';
import type { Tone } from '../tasks/status';
import { ArtifactPreview } from './ArtifactPreview';

const STATUS: Record<ToolApproval['status'], [string, Tone]> = {
  pending: ['Waiting for a decision', 'warn'],
  approved: ['Approved', 'good'],
  rejected: ['Rejected', 'bad'],
};

export function TaskApprovals({
  workspaceId,
  taskId,
  waiting,
}: {
  workspaceId: string;
  taskId: string;
  waiting: boolean;
}) {
  const { initiativeId } = useInitiative();
  const { call, runtime } = usePlatform();
  const links = useQuery({
    queryKey: [initiativeId, 'task', taskId, 'approvals'],
    enabled: !!runtime.ext.approvals?.get,
    queryFn: () =>
      call('task.approvals', {
        initiative_id: initiativeId,
        workspace_id: workspaceId,
        task_id: taskId,
      }),
    refetchInterval: waiting ? 5_000 : false,
  });
  if (!links.data?.items.length) return null;
  return (
    <>
      {links.data.items.map((link) => (
        <InlineApproval
          key={link.approval_id}
          approvalId={link.approval_id}
          workspaceId={workspaceId}
        />
      ))}
    </>
  );
}

function InlineApproval({ approvalId, workspaceId }: { approvalId: string; workspaceId: string }) {
  const { initiativeId } = useInitiative();
  const { runtime } = usePlatform();
  const { token } = useSession();
  const client = useQueryClient();
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const query = useQuery({
    queryKey: [initiativeId, 'approval', approvalId],
    queryFn: () =>
      runtime.ext.approvals!.get!(token, { initiative_id: initiativeId, approval_id: approvalId }),
    refetchInterval: (state) => (state.state.data?.status === 'pending' ? 5_000 : false),
  });
  const decide = useMutation({
    mutationFn: (choice: 'approve' | 'reject') =>
      runtime.ext.approvals!.decide(token, {
        initiative_id: initiativeId,
        approval_id: approvalId,
        decision: choice,
        expected_version: query.data!.version,
      }),
    onSuccess: () => setNotice('Decision recorded.'),
    onError: (error) =>
      setNotice(
        error instanceof PlatformError && error.status === 409
          ? 'This request changed before your decision. Nothing was recorded by you; review the current state.'
          : describeError(error),
      ),
    onSettled: () => {
      setDecision(null);
      return client.invalidateQueries({ queryKey: [initiativeId] });
    },
  });

  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return null;
  const approval = query.data;
  const [label, tone] = STATUS[approval.status];

  return (
    <section className="msg msg-approval" aria-label={`Approval request: ${approval.summary}`}>
      <p className="msg-who">
        <strong>Approval needed</strong> <StatusBadge label={label} tone={tone} />
      </p>
      <p>{approval.summary}</p>
      <dl className="facts compact">
        <dt>Proposed action</dt>
        <dd>
          <code>{approval.operation}</code> on {approval.target}
        </dd>
        <dt>Risk</dt>
        <dd>{approval.risk}</dd>
        <dt>Reason</dt>
        <dd>{approval.reason}</dd>
        <dt>Requested by</dt>
        <dd>
          {approval.requested_by}, {formatTime(approval.requested_at)}
        </dd>
      </dl>
      {approval.artifact_ids.length ? (
        <details
          className="technical"
          onToggle={(event) => setEvidenceOpen((event.target as HTMLDetailsElement).open)}
        >
          <summary>Diff and evidence ({approval.artifact_ids.length})</summary>
          {evidenceOpen
            ? approval.artifact_ids.map((id) => (
                <ArtifactPreview key={id} artifactId={id} workspaceId={workspaceId} />
              ))
            : null}
        </details>
      ) : (
        <p className="meta">No diff or evidence was attached to this request.</p>
      )}
      <div role="status">{notice ? <p className="notice">{notice}</p> : null}</div>
      {approval.status === 'pending' ? (
        approval.can_decide ? (
          <div className="actions">
            <button type="button" className="primary" onClick={() => setDecision('approve')}>
              Approve
            </button>
            <button type="button" onClick={() => setDecision('reject')}>
              Reject
            </button>
          </div>
        ) : (
          <p className="meta">
            You cannot decide this request. An approver other than the requester must.
          </p>
        )
      ) : (
        <p data-testid="decision-record">
          {label} by {approval.decided_by} on {formatTime(approval.decided_at ?? '')}.
        </p>
      )}
      {decision ? (
        <ConfirmDialog
          title={decision === 'approve' ? 'Approve this action?' : 'Reject this action?'}
          confirmLabel={decision === 'approve' ? 'Confirm approval' : 'Confirm rejection'}
          busy={decide.isPending}
          onClose={() => setDecision(null)}
          onConfirm={() => !decide.isPending && decide.mutate(decision)}
        >
          <p>
            {approval.operation} on {approval.target}
          </p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
