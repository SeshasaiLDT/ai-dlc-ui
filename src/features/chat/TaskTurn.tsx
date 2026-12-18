/**
 * The platform's answer to one request: live progress, the results, artifacts, approvals, and the
 * controls the platform allows (cancel, continue, try again). Every state shown is read from
 * `task.status`; nothing is predicted or simulated.
 */
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { formatTime } from '../../app/format';
import { initiativePath } from '../../app/nav';
import { usePlatform } from '../../app/PlatformContext';
import { ConfirmDialog } from '../../components/Dialog';
import { ErrorState } from '../../components/states';
import { StatusBadge } from '../../components/StatusBadge';
import { describeError } from '../../platform/errors';
import type { ArtifactView, TaskView } from '../../platform/types';
import { useInitiative } from '../shell/InitiativeLayout';
import { pollInterval } from '../tasks/TaskPage';
import { STEP, stepName } from '../tasks/StepList';
import { taskStatus, type Tone } from '../tasks/status';
import { AgentMessage } from './AgentMessage';
import { ArtifactPreview } from './ArtifactPreview';
import { TaskApprovals } from './InlineApproval';

interface Ids {
  workspaceId: string;
  taskId: string;
}

export function TaskTurn({
  workspaceId,
  taskId,
  requestText,
  onRetry,
  retrying,
}: Ids & {
  requestText: string;
  /** Sends the same request again as a new turn. The platform has no retry for a finished task. */
  onRetry: (text: string) => void;
  retrying: boolean;
}) {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const client = useQueryClient();
  const scope = { initiative_id: initiativeId, workspace_id: workspaceId, task_id: taskId };
  const key = [initiativeId, 'task', taskId];
  const [confirmCancel, setConfirmCancel] = useState(false);
  const query = useQuery({
    queryKey: [...key, 'status'],
    queryFn: () => call('task.status', scope),
    refetchInterval: (state) => pollInterval(state.state.data),
  });
  const settled = () => client.invalidateQueries({ queryKey: key });
  const resume = useMutation({
    mutationFn: async (start: boolean) => {
      if (start) await call('task.start', scope);
      return call('task.resume', scope);
    },
    onSettled: settled,
  });
  const cancel = useMutation({ mutationFn: () => call('task.cancel', scope), onSettled: settled });

  if (query.isPending) {
    return (
      <p className="state state-loading" role="status">
        Loading the result…
      </p>
    );
  }
  if (!query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const { task, execution, view } = query.data;
  const owner = view === 'owner';
  const status = taskStatus(task);
  const live = !!execution && (task.state === 'waiting' || task.state === 'running');
  const canStart = owner && !!task.plan_id && !task.execution_id;
  const waitingForPerson =
    task.waiting_reason === 'approval_pending' || task.waiting_reason === 'cancellation_pending';
  const canContinue = owner && task.state === 'waiting' && !waitingForPerson && (live || canStart);
  const finishedBadly = task.state === 'failed' || task.state === 'cancelled';
  const steps = execution?.steps ?? [];

  return (
    <section className="turn-result" aria-label="AI-DLC response" data-task-state={task.state}>
      <p className="msg-who">
        <span className="avatar" aria-hidden="true">
          AI
        </span>
        <strong>AI-DLC</strong>
        <span role="status" className="turn-status">
          <StatusBadge {...status} />{' '}
          <span className="meta">as of {formatTime(task.updated_at)}</span>
        </span>
      </p>
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}

      {steps.length ? (
        <ol className="progress" aria-label="Progress">
          {steps.map((step) => {
            const [label, tone] = STEP[step.state] ?? [step.state, 'neutral' as Tone];
            return (
              <li key={step.step_id} data-state={step.state}>
                <span className="dot" aria-hidden="true" />
                <span>{stepName(step)}</span> <StatusBadge label={label} tone={tone} />
              </li>
            );
          })}
        </ol>
      ) : null}
      {!execution && !owner ? (
        <p className="meta">Only the person who started this can see its steps and results.</p>
      ) : null}
      {!task.plan_id && task.state === 'waiting' && task.waiting_reason === 'not_started' ? (
        <p className="notice">No plan was accepted for this request, so there is nothing to run.</p>
      ) : null}
      {execution?.state === 'partial' ? (
        <p className="notice">
          Some steps succeeded and others did not. Review each step before relying on the result.
        </p>
      ) : null}
      {execution?.state === 'uncertain' || task.waiting_reason === 'reconciliation_required' ? (
        <p className="notice">
          The outcome of remote work is unknown. It is not repeated automatically.
        </p>
      ) : null}
      {task.waiting_reason === 'retry_backoff' ? (
        <p className="notice">A step failed and the platform will try it again.</p>
      ) : null}
      {execution?.cancel_requested && execution.state !== 'cancelled' ? (
        <p className="notice">
          Cancellation was requested. Remote confirmation: {execution.cancellation}.
        </p>
      ) : null}

      {steps.map((step) => {
        const result = step.result;
        if (result?.error) {
          return (
            <div
              key={step.step_id}
              className="state state-error"
              role="group"
              aria-label={`${stepName(step)} failed`}
            >
              <p>
                <strong>{stepName(step)} did not finish.</strong> Reported error:{' '}
                <code>{result.error.code}</code>
              </p>
              {result.error.message && result.error.message !== result.error.code ? (
                <p>{result.error.message}</p>
              ) : null}
            </div>
          );
        }
        if (result?.blocked_dependencies?.length) {
          return (
            <p key={step.step_id} className="notice">
              {stepName(step)} was blocked by {result.blocked_dependencies.join(', ')}.
            </p>
          );
        }
        return result?.output ? (
          <AgentMessage key={step.step_id} label={result.capability} output={result.output} />
        ) : null;
      })}
      {task.state === 'failed' && !steps.some((step) => step.result?.error) ? (
        <p className="state state-error" role="alert">
          The platform reports that this request did not complete.
        </p>
      ) : null}

      <TaskApprovals
        workspaceId={workspaceId}
        taskId={taskId}
        waiting={task.waiting_reason === 'approval_pending'}
      />
      <Artifacts workspaceId={workspaceId} taskId={taskId} />

      {resume.error ? (
        <p className="state state-error" role="alert">
          {describeError(resume.error)}
        </p>
      ) : null}
      <div className="actions turn-actions">
        {canContinue ? (
          <button
            type="button"
            className="primary"
            disabled={resume.isPending}
            onClick={() => resume.mutate(!task.execution_id)}
          >
            {resume.isPending ? 'Running…' : task.execution_id ? 'Continue' : 'Start'}
          </button>
        ) : null}
        {owner && live && !execution?.cancel_requested ? (
          <button
            type="button"
            onClick={() => {
              cancel.reset();
              setConfirmCancel(true);
            }}
          >
            Cancel
          </button>
        ) : null}
        {finishedBadly ? (
          <button type="button" disabled={retrying} onClick={() => onRetry(requestText)}>
            Try again
          </button>
        ) : null}
        <Link to={initiativePath(initiativeId, 'workspaces', workspaceId, 'tasks', taskId)}>
          Open task page
        </Link>
      </div>
      {finishedBadly ? (
        <p className="meta">
          Trying again sends the request as a new turn. It does not change this one.
        </p>
      ) : null}
      {confirmCancel ? (
        <ConfirmDialog
          title="Cancel this request?"
          confirmLabel="Request cancellation"
          busy={cancel.isPending}
          error={cancel.error ? describeError(cancel.error) : null}
          onClose={() => setConfirmCancel(false)}
          onConfirm={() => cancel.mutate(undefined, { onSuccess: () => setConfirmCancel(false) })}
        >
          <p>Work already performed is not undone. Remote work may not stop immediately.</p>
        </ConfirmDialog>
      ) : null}

      <Activity {...{ workspaceId, taskId }} view={query.data} />
    </section>
  );
}

function Artifacts({ workspaceId, taskId }: Ids) {
  const { initiativeId, access } = useInitiative();
  const { call } = usePlatform();
  const links = useQuery({
    queryKey: [initiativeId, 'task', taskId, 'artifacts'],
    queryFn: () =>
      call('artifact.list_task', {
        initiative_id: initiativeId,
        workspace_id: workspaceId,
        task_id: taskId,
      }),
  });
  const items = links.data?.items ?? [];
  const details = useQueries({
    queries: items.map((link) => ({
      queryKey: [initiativeId, 'artifact', link.artifact_id],
      queryFn: () =>
        call('artifact.get', { initiative_id: initiativeId, artifact_id: link.artifact_id }),
    })),
  });
  if (links.error) return <ErrorState error={links.error} />;
  if (!items.length) return null;
  return (
    <div className="artifacts">
      <p className="md-heading">
        <strong>Generated artifacts</strong>
      </p>
      <ul className="artifact-list">
        {items.map((link, index) => {
          const view = details[index]?.data;
          return (
            <li key={link.artifact_id}>
              <ArtifactCard
                artifactId={link.artifact_id}
                workspaceId={workspaceId}
                kind={link.kind}
                view={view}
                canApprove={access.approver}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ArtifactCard({
  artifactId,
  workspaceId,
  kind,
  view,
  canApprove,
}: {
  artifactId: string;
  workspaceId: string;
  kind: string;
  view: ArtifactView | undefined;
  canApprove: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="artifact-card">
      <p className="artifact-head">
        <strong>{view?.artifact.title ?? artifactId}</strong>{' '}
        <span className="meta">{kind.replaceAll('_', ' ')}</span>{' '}
        {view?.approval ? <StatusBadge label="Signed off" tone="good" /> : null}
      </p>
      <details onToggle={(event) => setOpen((event.target as HTMLDetailsElement).open)}>
        <summary>Preview</summary>
        {open ? <ArtifactPreview artifactId={artifactId} workspaceId={workspaceId} /> : null}
      </details>
      {view ? <SignOffInline view={view} canApprove={canApprove} /> : null}
    </div>
  );
}

/** The platform's write-once human sign-off of an artifact's exact content. */
function SignOffInline({ view, canApprove }: { view: ArtifactView; canApprove: boolean }) {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const { artifact, approval } = view;
  const approve = useMutation({
    mutationFn: () =>
      call('artifact.approve', { initiative_id: initiativeId, artifact_id: artifact.artifact_id }),
    onSettled: () => client.invalidateQueries({ queryKey: [initiativeId] }),
  });
  if (approval) {
    return (
      <p className="meta" data-testid="signoff-record">
        Approved by {approval.approved_by} on {formatTime(approval.approved_at)} for content{' '}
        <code>{approval.sha256.slice(0, 12)}</code>.
      </p>
    );
  }
  if (!canApprove) return null;
  return (
    <>
      <p className="meta">
        Not signed off. The platform allows approval only for approvers who did not publish it.
      </p>
      <button
        type="button"
        onClick={() => {
          approve.reset();
          setOpen(true);
        }}
      >
        Approve “{artifact.title}”
      </button>
      {open ? (
        <ConfirmDialog
          title={`Approve “${artifact.title}”?`}
          confirmLabel="Record approval"
          busy={approve.isPending}
          error={approve.error ? describeError(approve.error) : null}
          onClose={() => setOpen(false)}
          onConfirm={() => approve.mutate(undefined, { onSuccess: () => setOpen(false) })}
        >
          <p>The approval is permanent and applies only to the content shown.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

/** What the agents did, from the platform's execution record. Collapsed until asked for. */
function Activity({ workspaceId, taskId, view }: Ids & { view: TaskView }) {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const [open, setOpen] = useState(false);
  const { task, execution } = view;
  const trace = useQuery({
    queryKey: [initiativeId, 'task', taskId, 'trace'],
    enabled: open && view.view === 'owner' && !!task.execution_id,
    queryFn: () =>
      call('task.trace', {
        initiative_id: initiativeId,
        workspace_id: workspaceId,
        task_id: taskId,
      }),
  });
  if (!execution) return null;
  return (
    <details
      className="technical"
      onToggle={(event) => setOpen((event.target as HTMLDetailsElement).open)}
    >
      <summary>Agent activity</summary>
      <ul className="activity">
        {execution.steps.map((step) => (
          <li key={step.step_id}>
            <strong>{stepName(step)}</strong>{' '}
            <span className="meta">
              {step.attempts.length
                ? step.attempts
                    .map(
                      (attempt) =>
                        `attempt ${attempt.number}: ${attempt.outcome}${
                          attempt.agent_id ? ` (${attempt.agent_id})` : ''
                        }, ${formatTime(attempt.started_at)}`,
                    )
                    .join('; ')
                : 'not started'}
            </span>
          </li>
        ))}
      </ul>
      <p className="meta">
        Task <code>{taskId}</code> · execution <code>{execution.execution_id}</code> · configuration
        revision {task.initiative_revision}
      </p>
      {trace.error ? <p>Trace: {describeError(trace.error)}</p> : null}
      {trace.data ? (
        <ul>
          {trace.data.spans.map((span) => (
            <li key={span.span_id}>
              {span.name} · {span.status}
              {span.error_code ? ` · ${span.error_code}` : ''}
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}
