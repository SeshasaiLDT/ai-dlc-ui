/** Seeded tasks that show states a single click cannot produce: partial failure and approval. */
import type { Revision } from '../platform/extensions';
import type { DurableStep, Execution, TaskRecord } from '../platform/types';
import { seedArtifact } from './artifacts';
import { SAMPLE_PATCH, sampleOutput } from './outputs';
import type { DemoState, StoredApproval } from './store';

const at = '2026-12-01T09:20:00.000Z';

const task = (
  id: string,
  title: string,
  state: Pick<TaskRecord, 'state' | 'waiting_reason' | 'execution_state'>,
): TaskRecord => ({
  task_id: id,
  workspace_id: 'ws-release',
  initiative_id: 'atlas-travel',
  session_id: 'sess-consent',
  title,
  principal_id: 'dana',
  provider: 'demo',
  created_at: at,
  updated_at: at,
  initiative_revision: 1,
  plan_id: `plan-${id}`,
  execution_id: `exec-${id}`,
  revision: 2,
  ...state,
});

const step = (id: string, taskId: string, fields: Partial<DurableStep>): DurableStep => ({
  step_id: id,
  task_id: taskId,
  state: 'queued',
  attempts: [],
  result: null,
  ...fields,
});

const attempt = (outcome: 'succeeded' | 'failed') => ({
  number: 1,
  started_at: at,
  finished_at: at,
  agent_id: 'demo-fixture',
  outcome,
  retry_eligible: false,
  retry_at: null,
});

const execution = (taskId: string, state: Execution['state'], steps: DurableStep[]): Execution => ({
  execution_id: `exec-${taskId}`,
  plan_id: `plan-${taskId}`,
  trace_id: `trace-${taskId}`,
  correlation_id: taskId,
  created_at: at,
  updated_at: at,
  deadline: at,
  steps,
  state,
  cancel_requested: false,
  cancellation: 'none',
});

export function seedTasks(state: DemoState): void {
  state.tasks.push(
    task('task-partial', 'Assess sharing consent change', {
      state: 'failed',
      waiting_reason: null,
      execution_state: 'partial',
    }),
    task('task-approval', 'Require consent before sharing', {
      state: 'waiting',
      waiting_reason: 'approval_pending',
      execution_state: 'queued',
    }),
  );
  state.sessions.push(
    {
      session_id: 'sess-consent',
      workspace_id: 'ws-release',
      initiative_id: 'atlas-travel',
      principal_id: 'dana',
      title: 'Why does sharing skip consent?',
      status: 'active',
      started_at: '2026-12-01T09:10:00.000Z',
      revision: 1,
    },
    {
      session_id: 'sess-help',
      workspace_id: 'ws-release',
      initiative_id: 'atlas-travel',
      principal_id: 'dana',
      title: 'help',
      status: 'active',
      started_at: '2026-11-20T15:00:00.000Z',
      revision: 1,
    },
  );
  const message = (
    sequence: number,
    sessionId: string,
    text: string,
    taskId: string | null,
    created: string,
  ) => ({
    session_id: sessionId,
    sequence,
    kind: 'user_message' as const,
    text,
    task_id: taskId,
    artifact_id: null,
    principal_id: 'dana',
    created_at: created,
  });
  state.events.push(
    message(
      1,
      'sess-consent',
      'Why does sharing skip consent, and what would a fix change?',
      'task-partial',
      '2026-12-01T09:10:30.000Z',
    ),
    message(
      2,
      'sess-consent',
      'Implement the consent check in atlas-travel-api',
      'task-approval',
      '2026-12-01T09:21:00.000Z',
    ),
    message(3, 'sess-help', 'help', null, '2026-11-20T15:00:30.000Z'),
  );
  state.executions['task-partial'] = execution('task-partial', 'partial', [
    step('investigation', 'task-partial', {
      state: 'succeeded',
      attempts: [attempt('succeeded')],
      result: {
        step_id: 'investigation',
        capability: 'investigation',
        agent_id: 'demo-fixture',
        status: 'succeeded',
        output: sampleOutput('investigation'),
        evidence_metadata: null,
        error: null,
        blocked_dependencies: [],
      },
    }),
    step('change_impact', 'task-partial', {
      state: 'failed',
      attempts: [attempt('failed')],
      result: {
        step_id: 'change_impact',
        capability: 'change_impact',
        agent_id: 'demo-fixture',
        status: 'failed',
        output: null,
        evidence_metadata: null,
        error: { code: 'remote_unavailable', message: 'remote_unavailable' },
        blocked_dependencies: [],
      },
    }),
    step('verification', 'task-partial', {
      state: 'blocked',
      result: {
        step_id: 'verification',
        capability: 'verification',
        agent_id: null,
        status: 'blocked',
        output: null,
        evidence_metadata: null,
        error: null,
        blocked_dependencies: ['change_impact'],
      },
    }),
  ]);
  state.executions['task-approval'] = execution('task-approval', 'queued', [
    step('implementation', 'task-approval', {}),
  ]);
  state.artifacts.push(
    seedArtifact({
      artifact_id: 'artifact-verdict',
      task_id: 'task-approval',
      kind: 'verification_report',
      title: 'Verification report (advisory)',
      media_type: 'application/json',
      content: JSON.stringify({ verdict: 'pass', authority: 'advisory' }, null, 2),
    }),
    seedArtifact({
      artifact_id: 'artifact-diff',
      task_id: 'task-approval',
      kind: 'diff',
      title: 'Consent check diff',
      media_type: 'text/x-diff',
      content: SAMPLE_PATCH,
    }),
    seedArtifact({
      artifact_id: 'artifact-report',
      task_id: 'task-partial',
      kind: 'report',
      title: 'Investigation report',
      media_type: 'text/html',
      content: '<script>alert("never executed")</script>\nSharing sends before consent is checked.',
    }),
  );
}

export const seedApproval = (): StoredApproval => ({
  initiative_id: 'atlas-travel',
  approval_id: 'approval-push',
  version: 1,
  status: 'pending',
  summary: 'Commit consent check to atlas-travel-api',
  operation: 'git.commit',
  target: 'repository atlas-travel-api, branch main',
  reason: 'The initiative requires human approval for Git writes.',
  risk: 'write',
  requested_by: 'dana',
  requested_at: '2026-12-01T09:25:00.000Z',
  decided_by: null,
  decided_at: null,
  workspace_id: 'ws-release',
  task_id: 'task-approval',
  artifact_ids: ['artifact-diff', 'artifact-verdict'],
});

export function seedRevision(initiativeId: string, name: string): Revision {
  const policy = (enabled: boolean, approval = false) => ({
    enabled,
    human_approval_required: approval,
  });
  return {
    revision: 1,
    reason: 'created',
    source_revision: null,
    created_at: '2026-12-01T08:00:00.000Z',
    profile: {
      schema_version: '1.0',
      initiative: { id: initiativeId, name, description: 'Fictional demo configuration.' },
      integrations: {
        jira: { enabled: true, projects: ['DEMO'] },
        servicenow: { enabled: false },
        git: {
          enabled: true,
          provider: 'github',
          repositories: [
            {
              id: 'atlas-travel-api',
              owner: 'example-org',
              name: 'atlas-travel-api',
              default_branch: 'main',
              access: 'read_write',
            },
          ],
        },
      },
      policies: {
        code_analysis: policy(true),
        code_generation: policy(true),
        git_write: policy(true, true),
        jira_write: policy(false),
        servicenow_write: policy(false),
      },
      defaults: {
        model_roles: {
          routing: 'routing',
          reasoning: 'standard_reasoning',
          complex_reasoning: 'deep_reasoning',
          reviewer: 'independent_reviewer',
        },
      },
      knowledge: {
        sources: [
          { id: 'product-docs', type: 'documentation', description: 'Product documentation' },
          { id: 'incident-history', type: 'incident', description: 'Past incidents' },
        ],
      },
      reasoning: {
        escalation_enabled: true,
        deep_reasoning_allowed: true,
        always_deep: false,
        max_escalations_per_task: 1,
        context_size_threshold_tokens: 64000,
        complexity_score_threshold: 0.7,
        affected_components_threshold: 10,
        repositories_threshold: 3,
        dependency_relationships_threshold: 25,
        failed_attempt_threshold: 2,
        deep_reasoning_level: 3,
        deep_capabilities: [],
      },
      review: {
        enabled: true,
        require_different_deployment: true,
        require_different_model: false,
        require_different_family: false,
        require_different_provider: false,
      },
      inference_controls: {
        budget: {
          currency: 'USD',
          period: 'monthly',
          initiative_limit: '500.00',
          role_limits: [{ role: 'deep_reasoning', amount: '200.00' }],
          request_limit: null,
          warning_threshold: 0.8,
          on_exhausted: 'block',
          revision: 1,
        },
      },
    },
  };
}
