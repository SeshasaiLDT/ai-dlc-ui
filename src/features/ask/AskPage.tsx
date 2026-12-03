import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { CAPABILITIES, CAPABILITY_LABELS, type Capability } from '../../app/capabilities';
import { initiativePath } from '../../app/nav';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { useCurrentWorkspace } from '../../app/workspaceContext';
import { EmptyState, ErrorState, FixtureTag, Loading } from '../../components/states';
import { describeError } from '../../platform/errors';
import type { Workspace } from '../../platform/types';
import { useInitiative } from '../shell/InitiativeLayout';
import { emptyForm, problems, stepFor, type ActionForm } from './actions';
import {
  clearSubmission,
  parse,
  readRaw,
  submissionKey,
  submit,
  subscribe,
  type Draft,
} from './submission';

type Mode = Capability | 'auto';

export function AskPage() {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const [params, setParams] = useSearchParams();
  const [current] = useCurrentWorkspace(initiativeId);
  const query = useQuery({
    queryKey: [initiativeId, 'workspaces', 'writable'],
    queryFn: async () => {
      const [mine, shared] = await Promise.all(
        (['mine', 'initiative'] as const).map((scope) =>
          call('workspace.list', { initiative_id: initiativeId, scope, limit: 100 }),
        ),
      );
      const byId = new Map<string, Workspace>();
      for (const item of [...mine.items, ...shared.items]) byId.set(item.workspace_id, item);
      return [...byId.values()];
    },
  });

  const wanted = params.get('workspace') ?? current?.id;
  const selected = query.data?.find((item) => item.workspace_id === wanted) ?? query.data?.[0];

  return (
    <>
      <h1>Ask AI-DLC</h1>
      {query.isPending ? <Loading label="Loading workspaces…" /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {query.data && !selected ? (
        <EmptyState title="Create a workspace first.">
          <Link to={initiativePath(initiativeId, 'workspaces')}>Go to workspaces</Link>
        </EmptyState>
      ) : null}
      {selected ? (
        <>
          <label htmlFor="ask-workspace">Workspace</label>
          <select
            id="ask-workspace"
            value={selected.workspace_id}
            onChange={(event) => setParams({ workspace: event.target.value }, { replace: true })}
          >
            {query.data!.map((item) => (
              <option key={item.workspace_id} value={item.workspace_id}>
                {item.name}
              </option>
            ))}
          </select>
          <ActionComposer key={selected.workspace_id} workspaceId={selected.workspace_id} />
        </>
      ) : null}
    </>
  );
}

function ActionComposer({ workspaceId }: { workspaceId: string }) {
  const { initiativeId } = useInitiative();
  const { call, runtime } = usePlatform();
  const { subject, token } = useSession();
  const client = useQueryClient();
  const navigate = useNavigate();
  const routing = runtime.ext.routing;
  const [mode, setMode] = useState<Mode>(routing ? 'auto' : 'investigation');
  const [form, setForm] = useState<ActionForm>(emptyForm);
  const [errors, setErrors] = useState<string[]>([]);

  const key = submissionKey(subject, initiativeId, workspaceId);
  const raw = useSyncExternalStore(subscribe, () => readRaw(key));
  const pending = parse(key, raw);
  const taskLink = (taskId: string) =>
    initiativePath(initiativeId, 'workspaces', workspaceId, 'tasks', taskId);

  const run = useMutation({
    mutationFn: async (draft: Draft | null) => {
      const objective = form.objective.trim();
      let next = draft;
      if (!next) {
        const routed =
          mode === 'auto'
            ? await routing!.plan(token, { initiative_id: initiativeId, objective })
            : { workflow: null, steps: [stepFor(mode, form)] };
        // Routing may outlive the sign-in that asked for it.
        if (call.ended()) return { taskId: null, selected: '' };
        next = {
          initiativeId,
          workspaceId,
          title: objective.split('\n')[0].slice(0, 200),
          message: objective.slice(0, 2000),
          workflow: routed.workflow,
          steps: routed.steps,
        };
      }
      const names = next.steps.map((step) => CAPABILITY_LABELS[step.capability]).join(' → ');
      const taskId = await submit(call, key, next);
      // Resumed here, not in a callback, so it uses the same sign-in as the rest.
      if (taskId) {
        // Execution is one long request. The task page reports progress from the platform.
        void call('task.resume', {
          initiative_id: initiativeId,
          workspace_id: workspaceId,
          task_id: taskId,
        })
          .catch(() => {})
          .finally(() => {
            if (call.ended()) return;
            void client.invalidateQueries({ queryKey: [initiativeId, 'task', taskId] });
          });
      }
      return { taskId, selected: next.workflow ? `${next.workflow} (${names})` : names };
    },
    onSuccess: () => {
      if (!call.ended()) void client.invalidateQueries({ queryKey: [initiativeId] });
    },
  });

  // Held until this screen navigates away, or the attempt ends without a task. Rendered state is
  // too late: a second click can arrive after the submission resolves and before the next render.
  const locked = useRef(false);
  const send = (draft: Draft | null) => {
    if (locked.current) return;
    locked.current = true;
    run.mutate(draft, {
      // Only navigate if the user is still on this screen.
      onSuccess: ({ taskId, selected }) => {
        if (call.ended()) return;
        if (taskId) navigate(taskLink(taskId), { state: { selected } });
        else locked.current = false;
      },
      onError: () => {
        locked.current = false;
      },
    });
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const found =
      mode === 'auto'
        ? form.objective.trim()
          ? []
          : ['Describe what you want done.']
        : problems(mode, form);
    setErrors(found);
    if (!found.length) send(null);
  };

  const field = (name: keyof ActionForm) => ({
    id: `ask-${name}`,
    value: form[name],
    onChange: (event: { target: { value: string } }) =>
      setForm((previous) => ({ ...previous, [name]: event.target.value })),
  });
  const sending = pending?.phase === 'sending' || run.isPending;

  if (pending && pending.phase !== 'sending' && !run.isPending) {
    return (
      <div className="state state-error" role="alert">
        <p>
          <strong>“{pending.draft.title}” was not fully submitted.</strong> {pending.problem}
        </p>
        {pending.phase === 'incomplete' ? (
          <>
            <p>The task exists. Continuing finishes the same task.</p>
            <div className="actions">
              <Link to={taskLink(pending.taskId!)}>View the task</Link>
              <button type="button" className="primary" onClick={() => send(pending.draft)}>
                Continue this task
              </button>
              <button type="button" onClick={() => clearSubmission(key)}>
                Dismiss
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              The task may or may not have been created. Check the workspace’s tasks before
              submitting again.
            </p>
            <div className="actions">
              <Link to={initiativePath(initiativeId, 'workspaces', workspaceId)}>Check tasks</Link>
              <button type="button" onClick={() => clearSubmission(key)}>
                I checked, start over
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <fieldset className="modes" disabled={sending}>
        <legend>Action</legend>
        <label>
          <input
            type="radio"
            name="mode"
            checked={mode === 'auto'}
            disabled={!routing}
            onChange={() => setMode('auto')}
          />
          Auto
        </label>
        {CAPABILITIES.map((capability) => (
          <label key={capability}>
            <input
              type="radio"
              name="mode"
              checked={mode === capability}
              onChange={() => setMode(capability)}
            />
            {CAPABILITY_LABELS[capability]}
          </label>
        ))}
      </fieldset>
      {!routing ? (
        <p className="meta" data-testid="auto-unavailable">
          Auto is not available: the platform has no supported routing operation yet. Choose an
          action.
        </p>
      ) : null}
      <p className="selected" role="status">
        {mode === 'auto' ? (
          <>
            The routing service chooses the capability.{' '}
            {runtime.mode === 'demo' ? <FixtureTag /> : null}
          </>
        ) : (
          <>
            Runs <strong>{CAPABILITY_LABELS[mode]}</strong> only.
          </>
        )}
      </p>

      <label htmlFor="ask-objective">What do you want done?</label>
      <textarea {...field('objective')} maxLength={4000} rows={4} disabled={sending} required />
      {mode === 'investigation' ? (
        <>
          <label htmlFor="ask-symptom">Symptom (optional)</label>
          <textarea {...field('symptom')} maxLength={4000} disabled={sending} />
        </>
      ) : null}
      {mode === 'change_impact' ? (
        <>
          <label htmlFor="ask-changeDescription">Change to assess</label>
          <textarea {...field('changeDescription')} maxLength={4000} disabled={sending} required />
        </>
      ) : null}
      {mode === 'investigation' || mode === 'change_impact' || mode === 'code_analysis' ? (
        <>
          <label htmlFor="ask-repositories">Repository IDs (optional, comma separated)</label>
          <input {...field('repositories')} disabled={sending} />
        </>
      ) : null}
      {mode === 'implementation' ? (
        <>
          <label htmlFor="ask-repositoryId">Repository ID</label>
          <input {...field('repositoryId')} disabled={sending} required />
        </>
      ) : null}
      {mode === 'verification' ? (
        <>
          <label htmlFor="ask-subjectArtifactId">Artifact ID to verify</label>
          <input {...field('subjectArtifactId')} disabled={sending} required />
          <label htmlFor="ask-criteria">Acceptance criteria (one per line)</label>
          <textarea {...field('criteria')} disabled={sending} required />
        </>
      ) : null}

      {errors.length ? (
        <ul className="state state-error" role="alert">
          {errors.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : null}
      {run.error ? (
        <p className="state state-error" role="alert">
          {describeError(run.error)}
        </p>
      ) : null}
      <button type="submit" className="primary" disabled={sending}>
        {sending ? 'Submitting…' : 'Submit'}
      </button>
      {sending ? (
        <p role="status">Waiting for the platform. Submitting again is not needed.</p>
      ) : null}
    </form>
  );
}
