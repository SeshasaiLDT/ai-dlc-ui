import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { formatTime } from '../../app/format';
import { initiativePath } from '../../app/nav';
import { usePlatform } from '../../app/PlatformContext';
import { TechnicalDetails } from '../../app/TechnicalDetails';
import { ConfirmDialog } from '../../components/Dialog';
import { ErrorState, Loading } from '../../components/states';
import { StatusBadge } from '../../components/StatusBadge';
import { describeError } from '../../platform/errors';
import type { TaskView } from '../../platform/types';
import { useInitiative } from '../shell/InitiativeLayout';
import { taskStatus } from './status';
import { StepList } from './StepList';

export function pollInterval(view: TaskView | undefined): number | false {
  const task = view?.task;
  if (!task) return false;
  if (task.state === 'running') return 3_000;
  if (task.state === 'waiting' && task.waiting_reason !== 'not_started') return 5_000;
  return false;
}

export function TaskPage() {
  const { initiativeId } = useInitiative();
  const { workspaceId = '', taskId = '' } = useParams();
  return <Task key={taskId} {...{ initiativeId, workspaceId, taskId }} />;
}

interface Ids {
  initiativeId: string;
  workspaceId: string;
  taskId: string;
}

function Task({ initiativeId, workspaceId, taskId }: Ids) {
  const { call } = usePlatform();
  const client = useQueryClient();
  const scope = { initiative_id: initiativeId, workspace_id: workspaceId, task_id: taskId };
  const key = [initiativeId, 'task', taskId];
  const [confirmCancel, setConfirmCancel] = useState(false);
  const selected = (useLocation().state as { selected?: string } | null)?.selected;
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
  const cancel = useMutation({
    mutationFn: () => call('task.cancel', scope),
    onSettled: settled,
  });

  if (query.isPending) return <Loading label="Loading task…" />;
  if (!query.data) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }
  const { task, execution, view } = query.data;
  const status = taskStatus(task);
  const owner = view === 'owner';
  // The platform's task state decides: a partial execution with a permitted retry is "waiting".
  const live = !!execution && (task.state === 'waiting' || task.state === 'running');
  const canStart = owner && task.plan_id && !task.execution_id;

  return (
    <>
      <p>
        <Link to={initiativePath(initiativeId, 'workspaces', workspaceId)}>Back to workspace</Link>
      </p>
      <h1>{task.title}</h1>
      <p role="status">
        <StatusBadge {...status} />{' '}
        <span className="meta">as of {formatTime(task.updated_at)}</span>
      </p>
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {selected ? <p data-testid="selected-route">Selected: {selected}</p> : null}
      <RequestMessage {...{ initiativeId, workspaceId, taskId }} sessionId={task.session_id} />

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
      {task.waiting_reason === 'approval_pending' ? (
        <p className="notice">
          Waiting for a human approval.{' '}
          <Link to={initiativePath(initiativeId, 'approvals')}>Open approvals</Link>
        </p>
      ) : null}
      {execution?.cancel_requested && execution.state !== 'cancelled' ? (
        <p className="notice">
          Cancellation was requested. Remote confirmation: {execution.cancellation}.
        </p>
      ) : null}
      {!task.plan_id && task.state === 'waiting' && task.waiting_reason === 'not_started' ? (
        <p className="notice">No plan was accepted for this task, so there is nothing to run.</p>
      ) : null}

      {owner && (live || canStart) ? (
        <div className="actions">
          <button
            type="button"
            className="primary"
            disabled={resume.isPending}
            onClick={() => resume.mutate(!task.execution_id)}
          >
            {resume.isPending ? 'Running…' : task.execution_id ? 'Continue' : 'Start'}
          </button>
          {live && !execution?.cancel_requested ? (
            <button
              type="button"
              onClick={() => {
                cancel.reset();
                setConfirmCancel(true);
              }}
            >
              Cancel task
            </button>
          ) : null}
        </div>
      ) : null}
      {resume.error ? (
        <p className="state state-error" role="alert">
          {describeError(resume.error)}
        </p>
      ) : null}
      {confirmCancel ? (
        <ConfirmDialog
          title="Cancel this task?"
          confirmLabel="Request cancellation"
          busy={cancel.isPending}
          error={cancel.error ? describeError(cancel.error) : null}
          onClose={() => setConfirmCancel(false)}
          onConfirm={() => cancel.mutate(undefined, { onSuccess: () => setConfirmCancel(false) })}
        >
          <p>Work already performed is not undone. Remote work may not stop immediately.</p>
        </ConfirmDialog>
      ) : null}

      <h2>Steps</h2>
      {execution ? <StepList steps={execution.steps} /> : null}
      {!execution && owner ? <p>No steps have been admitted yet.</p> : null}
      {!owner ? <p>Only the person who created this task can see its step details.</p> : null}

      <ArtifactList {...{ initiativeId, workspaceId, taskId }} />
      <LinkedApprovals {...{ initiativeId, workspaceId, taskId }} />
      <Technical {...{ initiativeId, workspaceId, taskId }} view={query.data} />
    </>
  );
}

function RequestMessage({
  initiativeId,
  workspaceId,
  taskId,
  sessionId,
}: Ids & { sessionId: string | null }) {
  const { call } = usePlatform();
  const query = useQuery({
    queryKey: [initiativeId, 'session', sessionId],
    enabled: !!sessionId,
    queryFn: () =>
      call('session.events', {
        initiative_id: initiativeId,
        workspace_id: workspaceId,
        session_id: sessionId!,
      }),
  });
  const message = query.data?.items.find(
    (event) => event.kind === 'user_message' && event.task_id === taskId,
  );
  return message ? (
    <>
      <h2>Request</h2>
      <blockquote>{message.text}</blockquote>
    </>
  ) : null;
}

function ArtifactList({ initiativeId, workspaceId, taskId }: Ids) {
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
  return (
    <>
      <h2>Artifacts</h2>
      {links.isPending ? <Loading label="Loading artifacts…" /> : null}
      {links.error ? <ErrorState error={links.error} /> : null}
      {links.data && !items.length ? <p>No artifacts have been published for this task.</p> : null}
      <ul className="rows">
        {items.map((link, index) => (
          <li key={link.artifact_id}>
            <Link
              to={initiativePath(
                initiativeId,
                'workspaces',
                workspaceId,
                'artifacts',
                link.artifact_id,
              )}
            >
              {details[index]?.data?.artifact.title ?? link.artifact_id}
            </Link>
            <span className="meta">{link.kind.replaceAll('_', ' ')}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function LinkedApprovals({ initiativeId, workspaceId, taskId }: Ids) {
  const { call } = usePlatform();
  const query = useQuery({
    queryKey: [initiativeId, 'task', taskId, 'approvals'],
    queryFn: () =>
      call('task.approvals', {
        initiative_id: initiativeId,
        workspace_id: workspaceId,
        task_id: taskId,
      }),
  });
  if (!query.data?.items.length) return null;
  return (
    <>
      <h2>Linked approvals</h2>
      <ul className="rows">
        {query.data.items.map((link) => (
          <li key={link.approval_id}>
            <Link
              to={`${initiativePath(initiativeId, 'approvals')}?approval=${encodeURIComponent(link.approval_id)}`}
            >
              {link.approval_id}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function Technical({ initiativeId, workspaceId, taskId, view }: Ids & { view: TaskView }) {
  const { call } = usePlatform();
  const [open, setOpen] = useState(false);
  const trace = useQuery({
    queryKey: [initiativeId, 'task', taskId, 'trace'],
    enabled: open && view.view === 'owner' && !!view.task.execution_id,
    queryFn: () =>
      call('task.trace', {
        initiative_id: initiativeId,
        workspace_id: workspaceId,
        task_id: taskId,
      }),
  });
  return (
    <div onToggle={(event) => setOpen((event.target as HTMLDetailsElement).open)}>
      <TechnicalDetails>
        <p>
          Task <code>{taskId}</code>
          {view.task.execution_id ? (
            <>
              {' '}
              · execution <code>{view.task.execution_id}</code>
            </>
          ) : null}{' '}
          · configuration revision {view.task.initiative_revision}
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
      </TechnicalDetails>
    </div>
  );
}
