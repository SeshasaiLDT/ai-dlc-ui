import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { formatTime } from '../../app/format';
import { initiativePath } from '../../app/nav';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { ConfirmDialog } from '../../components/Dialog';
import { EmptyState, ErrorState, FixtureTag, Loading, Unavailable } from '../../components/states';
import { StatusBadge } from '../../components/StatusBadge';
import { describeError, PlatformError } from '../../platform/errors';
import type { ToolApproval } from '../../platform/extensions';
import { Content } from '../artifacts/ArtifactPage';
import { useInitiative } from '../shell/InitiativeLayout';
import { taskStatus, type Tone } from '../tasks/status';
import { AuditRecords } from './AuditRecords';

const STATUS: Record<ToolApproval['status'], [string, Tone]> = {
  pending: ['Pending decision', 'warn'],
  approved: ['Approved', 'good'],
  rejected: ['Rejected', 'bad'],
};

export function ApprovalsPage() {
  const { runtime } = usePlatform();
  return (
    <>
      <h1>Approvals</h1>
      <p>
        Approvals are human decisions. A verification verdict is advice and never approves anything.
      </p>
      {runtime.ext.approvals ? (
        <ActionApprovals />
      ) : (
        <>
          <Unavailable
            title="Reviewing pending actions"
            dependency="approval.list, approval.get, approval.approve and approval.reject operations, with the reason and diff or evidence for each request"
          />
          <p>
            Artifact sign-off is available: open an artifact from its task and use “Human sign-off”.
          </p>
        </>
      )}
    </>
  );
}

function ActionApprovals() {
  const { initiativeId } = useInitiative();
  const { runtime } = usePlatform();
  const { token } = useSession();
  const [params, setParams] = useSearchParams();
  const list = useQuery({
    queryKey: [initiativeId, 'approvals'],
    queryFn: () => runtime.ext.approvals!.list(token, { initiative_id: initiativeId }),
  });
  const wanted = params.get('approval');
  const pendingMatch = list.data?.find((item) => item.approval_id === wanted);
  const getOne = runtime.ext.approvals?.get;
  // The queue holds what is waiting. A decided request is read by its ID so its record stays
  // visible after the decision instead of vanishing from the screen.
  const decided = useQuery({
    queryKey: [initiativeId, 'approval', wanted],
    enabled: !!wanted && !!list.data && !pendingMatch && !!getOne,
    queryFn: () => getOne!(token, { initiative_id: initiativeId, approval_id: wanted! }),
  });
  if (list.isPending) return <Loading label="Loading approvals…" />;
  if (list.error) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  const selected = pendingMatch ?? decided.data;
  return (
    <>
      {runtime.mode === 'demo' ? <FixtureTag /> : null}
      {!list.data.length ? <EmptyState title="Nothing is waiting for a decision." /> : null}
      <ul className="rows">
        {list.data.map((item) => (
          <li key={item.approval_id}>
            <button
              type="button"
              className="link"
              aria-current={item === selected}
              onClick={() => setParams({ approval: item.approval_id })}
            >
              {item.summary}
            </button>
            <StatusBadge label={STATUS[item.status][0]} tone={STATUS[item.status][1]} />
          </li>
        ))}
      </ul>
      {selected ? <Detail key={selected.approval_id} approval={selected} /> : null}
    </>
  );
}

function Detail({ approval }: { approval: ToolApproval }) {
  const { initiativeId, access } = useInitiative();
  const { runtime, call } = usePlatform();
  const { token } = useSession();
  const client = useQueryClient();
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const task = useQuery({
    queryKey: [initiativeId, 'task', approval.task_id, 'status'],
    queryFn: () =>
      call('task.status', {
        initiative_id: initiativeId,
        workspace_id: approval.workspace_id,
        task_id: approval.task_id,
      }),
  });
  const decide = useMutation({
    mutationFn: (choice: 'approve' | 'reject') =>
      runtime.ext.approvals!.decide(token, {
        initiative_id: initiativeId,
        approval_id: approval.approval_id,
        decision: choice,
        // A decision applies to the version the reviewer was shown, or not at all.
        expected_version: approval.version,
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
  const artifactBase = (id: string) =>
    initiativePath(initiativeId, 'workspaces', approval.workspace_id, 'artifacts', id);

  return (
    <section aria-labelledby="approval-title" className="panel">
      <h2 id="approval-title">{approval.summary}</h2>
      <dl className="facts">
        <dt>Proposed action</dt>
        <dd>
          <code>{approval.operation}</code>
        </dd>
        <dt>Target</dt>
        <dd>{approval.target}</dd>
        <dt>Reason</dt>
        <dd>{approval.reason}</dd>
        <dt>Risk</dt>
        <dd>{approval.risk}</dd>
        <dt>Requested by</dt>
        <dd>
          {approval.requested_by}, {formatTime(approval.requested_at)}
        </dd>
        <dt>Task</dt>
        <dd>
          <Link
            to={initiativePath(
              initiativeId,
              'workspaces',
              approval.workspace_id,
              'tasks',
              approval.task_id,
            )}
          >
            {task.data?.task.title ?? approval.task_id}
          </Link>
          {task.data ? <> · {taskStatus(task.data.task).label}</> : null}
        </dd>
      </dl>

      <h3>Diff and evidence</h3>
      {approval.artifact_ids.length ? (
        approval.artifact_ids.map((id) => (
          <Evidence key={id} artifactId={id} href={artifactBase(id)} />
        ))
      ) : (
        <p>No diff or evidence was attached to this request.</p>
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
          <p>You cannot decide this request. An approver other than the requester must.</p>
        )
      ) : (
        <p data-testid="decision-record">
          {STATUS[approval.status][0]} by {approval.decided_by} on{' '}
          {formatTime(approval.decided_at ?? '')} (version {approval.version}).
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
      {access.admin ? (
        <AuditRecords
          initiativeId={initiativeId}
          targetType="approval"
          targetId={approval.approval_id}
        />
      ) : null}
    </section>
  );
}

function Evidence({ artifactId, href }: { artifactId: string; href: string }) {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const query = useQuery({
    queryKey: [initiativeId, 'artifact', artifactId],
    queryFn: () => call('artifact.get', { initiative_id: initiativeId, artifact_id: artifactId }),
  });
  if (query.isPending) return <Loading label="Loading evidence…" />;
  if (query.error) return <ErrorState error={query.error} />;
  const { artifact } = query.data;
  return (
    <>
      <h4>
        <Link to={href}>{artifact.title}</Link>
      </h4>
      <Content initiativeId={initiativeId} artifact={artifact} />
    </>
  );
}
