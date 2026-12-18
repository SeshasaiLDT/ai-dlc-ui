/** Fixture sessions, tasks and execution. `task.resume` completes every queued step at once. */
import { publishReport } from './artifacts';
import type { DurableStep, Execution, PlanStep, TaskRecord, TaskView } from '../platform/types';
import { visibleWorkspace, type Context, type Handler } from './access';
import { sampleOutput } from './outputs';
import { fail, nextId, now, record } from './store';

export function findTask(context: Context, request: { workspace_id: string; task_id: string }) {
  visibleWorkspace(context, request.workspace_id);
  return (
    context.state.tasks.find(
      (item) => item.task_id === request.task_id && item.workspace_id === request.workspace_id,
    ) ?? fail(404, 'task_not_found')
  );
}

function ownedTask(context: Context, request: { workspace_id: string; task_id: string }) {
  const task = findTask(context, request);
  if (task.principal_id !== context.persona.id) fail(403, 'authorization_failed');
  return task;
}

function view(context: Context, task: TaskRecord): TaskView {
  const owner = task.principal_id === context.persona.id;
  return {
    task,
    execution: owner ? (context.state.executions[task.task_id] ?? null) : null,
    view: owner ? 'owner' : 'reader',
  };
}

export function queuedStep(step: PlanStep, taskId: string): DurableStep {
  return { step_id: step.step_id, task_id: taskId, state: 'queued', attempts: [], result: null };
}

function succeed(step: DurableStep, planned: PlanStep): DurableStep {
  return {
    ...step,
    state: 'succeeded',
    attempts: [
      {
        number: 1,
        started_at: now(),
        finished_at: now(),
        agent_id: `${planned.capability.replace('_', '-')}-agent`,
        outcome: 'succeeded',
        retry_eligible: false,
        retry_at: null,
      },
    ],
    result: {
      step_id: step.step_id,
      capability: planned.capability,
      agent_id: `${planned.capability.replace('_', '-')}-agent`,
      status: 'succeeded',
      output: sampleOutput(planned.capability),
      evidence_metadata: null,
      error: null,
      blocked_dependencies: [],
    },
  };
}

export const taskOperations: Record<string, Handler> = {
  'session.start': (context, request) => {
    visibleWorkspace(context, request.workspace_id, true);
    const session = {
      session_id: nextId(context.state, 'session'),
      workspace_id: request.workspace_id,
      initiative_id: context.initiativeId,
      principal_id: context.persona.id,
      title: request.title ?? '',
      status: 'active' as const,
      started_at: now(),
      revision: 1,
    };
    context.state.sessions.push(session);
    return session;
  },
  'session.list': (context, request) => {
    visibleWorkspace(context, request.workspace_id);
    return {
      items: context.state.sessions
        .filter((item) => item.workspace_id === request.workspace_id)
        .sort((a, b) => b.started_at.localeCompare(a.started_at)),
      next_cursor: null,
    };
  },
  'session.append_event': (context, request) => {
    visibleWorkspace(context, request.workspace_id, true);
    const event = {
      session_id: request.session_id,
      sequence: context.state.events.length + 1,
      kind: request.kind,
      text: request.text,
      task_id: request.task_id ?? null,
      artifact_id: null,
      principal_id: context.persona.id,
      created_at: now(),
    };
    context.state.events.push(event);
    return event;
  },
  'session.events': (context, request) => {
    visibleWorkspace(context, request.workspace_id);
    return {
      items: context.state.events.filter((item) => item.session_id === request.session_id),
      next_cursor: null,
    };
  },
  'task.create': (context, request) => {
    const { state, persona, grant, initiativeId } = context;
    visibleWorkspace(context, request.workspace_id, true);
    if (!grant.capabilities.length) fail(403, 'authorization_failed');
    const task: TaskRecord = {
      task_id: nextId(state, 'task'),
      workspace_id: request.workspace_id,
      initiative_id: initiativeId,
      session_id: request.session_id ?? null,
      title: request.title,
      principal_id: persona.id,
      provider: 'demo',
      created_at: now(),
      updated_at: now(),
      initiative_revision: 1,
      plan_id: null,
      execution_id: null,
      state: 'waiting',
      waiting_reason: 'not_started',
      execution_state: null,
      revision: 1,
    };
    state.tasks.push(task);
    record(state, persona, initiativeId, 'task.created', 'task', task.task_id);
    return task;
  },
  'task.list': (context, request) => {
    visibleWorkspace(context, request.workspace_id);
    return {
      items: context.state.tasks.filter((item) => item.workspace_id === request.workspace_id),
      next_cursor: null,
    };
  },
  'task.submit_plan': (context, request) => {
    const task = ownedTask(context, request);
    const steps = request.steps as PlanStep[];
    if (steps.some((step) => !context.grant.capabilities.includes(step.capability))) {
      fail(403, 'authorization_failed');
    }
    const existing = context.state.plans[task.task_id];
    if (existing && JSON.stringify(existing) !== JSON.stringify(steps)) fail(409, 'plan_conflict');
    context.state.plans[task.task_id] = steps;
    task.plan_id = `plan-${task.task_id}`;
    return view(context, task);
  },
  'task.start': (context, request) => {
    const task = ownedTask(context, request);
    const steps = context.state.plans[task.task_id] ?? fail(409, 'plan_required');
    if (!task.execution_id) {
      task.execution_id = `exec-${task.task_id}`;
      const execution: Execution = {
        execution_id: task.execution_id,
        plan_id: task.plan_id!,
        trace_id: `trace-${task.task_id}`,
        correlation_id: task.task_id,
        created_at: now(),
        updated_at: now(),
        deadline: now(),
        steps: steps.map((step) => queuedStep(step, task.task_id)),
        state: 'queued',
        cancel_requested: false,
        cancellation: 'none',
      };
      context.state.executions[task.task_id] = execution;
      Object.assign(task, {
        state: 'waiting',
        waiting_reason: 'queued',
        execution_state: 'queued',
      });
    }
    return view(context, task);
  },
  'task.resume': (context, request) => {
    const task = ownedTask(context, request);
    const execution = context.state.executions[task.task_id] ?? fail(409, 'execution_required');
    if (execution.state === 'queued') {
      const plan = context.state.plans[task.task_id];
      execution.steps = execution.steps.map((step) =>
        succeed(
          step,
          plan.find((item) => item.step_id === step.step_id)!,
        ),
      );
      execution.state = 'succeeded';
      context.state.artifacts.push(publishReport(context.state, task));
      Object.assign(task, {
        state: 'completed',
        waiting_reason: null,
        execution_state: 'succeeded',
        updated_at: now(),
      });
    }
    return view(context, task);
  },
  'task.cancel': (context, request) => {
    const task = ownedTask(context, request);
    const execution = context.state.executions[task.task_id] ?? fail(409, 'execution_required');
    if (!['succeeded', 'failed', 'partial', 'cancelled'].includes(execution.state)) {
      execution.state = 'cancelled';
      execution.cancel_requested = true;
      execution.cancellation = 'completed';
      execution.steps = execution.steps.map((step) =>
        step.state === 'succeeded' ? step : { ...step, state: 'cancelled' },
      );
      Object.assign(task, {
        state: 'cancelled',
        waiting_reason: null,
        execution_state: 'cancelled',
      });
      record(
        context.state,
        context.persona,
        context.initiativeId,
        'task.cancelled',
        'task',
        task.task_id,
      );
    }
    return view(context, task);
  },
  'task.status': (context, request) => view(context, findTask(context, request)),
  'task.approvals': (context, request) => {
    const task = findTask(context, request);
    return {
      items:
        task.task_id === 'task-approval'
          ? [
              {
                approval_id: 'approval-push',
                task_id: task.task_id,
                linked_by: task.principal_id,
                linked_at: task.created_at,
              },
            ]
          : [],
      next_cursor: null,
    };
  },
  'task.trace': (context, request) => {
    const task = ownedTask(context, request);
    const execution = context.state.executions[task.task_id] ?? fail(409, 'execution_required');
    return {
      trace_id: execution.trace_id,
      correlation_id: execution.correlation_id,
      execution_id: execution.execution_id,
      execution_state: execution.state,
      spans: execution.steps.map((step) => ({
        span_id: `span-${step.step_id}`,
        name: `demo.step.${step.step_id}`,
        kind: 'agent',
        status: step.state === 'failed' ? 'error' : 'ok',
      })),
      next_cursor: null,
    };
  },
};
