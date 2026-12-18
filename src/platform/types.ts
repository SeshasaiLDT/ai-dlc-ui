/**
 * Wire types for the operations `ai-dlc-platform` exposes on `POST /invocations`, transcribed
 * from its contract models (see docs/api-contracts.md). Operations the platform does not expose
 * are declared separately in `extensions.ts`.
 */
import type { Capability } from '../app/capabilities';

export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}

export interface Workspace {
  workspace_id: string;
  initiative_id: string;
  name: string;
  description: string;
  owner_id: string;
  owner_provider: string;
  visibility: 'private' | 'initiative';
  status: 'active' | 'archived';
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  revision: number;
}

export interface Session {
  session_id: string;
  workspace_id: string;
  initiative_id: string;
  principal_id: string;
  title: string;
  status: 'active' | 'ended';
  started_at: string;
  revision: number;
}

export interface SessionEvent {
  session_id: string;
  sequence: number;
  kind: 'user_message' | 'assistant_message' | 'task_created' | 'note';
  text: string;
  task_id: string | null;
  artifact_id: string | null;
  principal_id: string;
  created_at: string;
}

export type TaskState = 'waiting' | 'running' | 'failed' | 'cancelled' | 'completed';
export type WaitingReason =
  | 'not_started'
  | 'approval_pending'
  | 'queued'
  | 'retry_backoff'
  | 'reconciliation_required'
  | 'cancellation_pending';

export interface TaskRecord {
  task_id: string;
  workspace_id: string;
  initiative_id: string;
  session_id: string | null;
  title: string;
  principal_id: string;
  provider: string;
  created_at: string;
  updated_at: string;
  initiative_revision: number;
  plan_id: string | null;
  execution_id: string | null;
  state: TaskState;
  waiting_reason: WaitingReason | null;
  execution_state: string | null;
  revision: number;
}

export interface StepError {
  code: string;
  message: string;
}

export interface StepResult {
  step_id: string;
  capability: Capability;
  agent_id: string | null;
  status: 'succeeded' | 'failed' | 'blocked';
  output: Record<string, unknown> | null;
  evidence_metadata: Record<string, unknown> | null;
  error: StepError | null;
  blocked_dependencies: string[];
}

export interface Attempt {
  number: number;
  started_at: string;
  finished_at: string | null;
  agent_id: string | null;
  outcome: 'active' | 'succeeded' | 'failed' | 'uncertain' | 'cancelled';
  retry_eligible: boolean;
  retry_at: string | null;
}

export type StepState =
  'queued' | 'active' | 'succeeded' | 'failed' | 'blocked' | 'uncertain' | 'cancelled';

export interface DurableStep {
  step_id: string;
  task_id: string;
  state: StepState;
  attempts: Attempt[];
  result: StepResult | null;
}

export type ExecutionState =
  'queued' | 'active' | 'succeeded' | 'partial' | 'failed' | 'cancelled' | 'uncertain';

export interface Execution {
  execution_id: string;
  plan_id: string;
  trace_id: string;
  correlation_id: string;
  created_at: string;
  updated_at: string;
  deadline: string;
  steps: DurableStep[];
  state: ExecutionState;
  cancel_requested: boolean;
  cancellation: 'none' | 'requested' | 'confirmed' | 'unsupported' | 'unknown' | 'completed';
}

export interface TaskView {
  task: TaskRecord;
  execution: Execution | null;
  view: 'owner' | 'reader';
}

export interface PlanStep {
  step_id: string;
  capability: Capability;
  dependencies: string[];
  invocation: { input: Record<string, unknown> };
  upstream_outputs?: Record<string, string>;
  expected_output: Record<string, unknown>;
}

export interface ApprovalLink {
  approval_id: string;
  task_id: string;
  linked_by: string;
  linked_at: string;
}

export interface Span {
  span_id: string;
  name: string;
  kind: string;
  status: string;
  start_time?: string;
  end_time?: string;
  error_code?: string | null;
  attributes?: Record<string, unknown>;
}

export interface TraceView {
  trace_id: string;
  correlation_id: string;
  execution_id: string;
  execution_state: string;
  spans: Span[];
  next_cursor: string | null;
}

export interface ArtifactLink {
  artifact_id: string;
  workspace_id: string;
  task_id: string | null;
  kind: string;
  created_at: string;
  sensitivity: 'standard' | 'restricted';
}

export type Provenance = 'verified' | 'reported' | 'unavailable';

export interface ArtifactRecord {
  artifact_id: string;
  initiative_id: string;
  workspace_id: string;
  task_id: string | null;
  kind: string;
  title: string;
  media_type: string;
  sensitivity: 'standard' | 'restricted';
  sha256: string;
  size_bytes: number;
  producer: { status: Provenance; agent_id: string | null; capability: string | null };
  model: { status: Provenance; model_id: string | null };
  evidence: { status: 'verified' | 'reported'; source_id: string; citation: string | null }[];
  predecessors: { artifact_id: string; relation: string }[];
  created_by: string;
  created_at: string;
}

export interface ArtifactApproval {
  artifact_id: string;
  sha256: string;
  approved_by: string;
  approved_at: string;
}

export interface ArtifactView {
  artifact: ArtifactRecord;
  approval: ArtifactApproval | null;
}

export interface ArtifactBody {
  artifact_id: string;
  media_type: string;
  sha256: string;
  size_bytes: number;
  body_base64: string;
}

export interface ArtifactLineage {
  artifact: ArtifactView;
  ancestors: ArtifactView[];
  successors: { artifact_id: string; relation: string }[];
  withheld: number;
  truncated: boolean;
}

export interface AuditEvent {
  event_id: string;
  occurred_at: string;
  actor: { type: string; id: string };
  action: string;
  target_type: string;
  target_id: string;
  result: 'success' | 'denied' | 'failure' | 'unknown';
  reason_code: string | null;
  details: Record<string, unknown>;
}

type InInitiative = { initiative_id: string };
type InWorkspace = InInitiative & { workspace_id: string };
type OnTask = InWorkspace & { task_id: string };
type OnArtifact = InInitiative & { artifact_id: string };
type Paged = { limit?: number; cursor?: string };

export interface Operations {
  'workspace.list': {
    request: InInitiative &
      Paged & { scope?: 'mine' | 'initiative'; status?: 'active' | 'archived' };
    response: Page<Workspace>;
  };
  'workspace.create': {
    request: InInitiative & {
      name: string;
      description?: string;
      visibility?: Workspace['visibility'];
    };
    response: Workspace;
  };
  'workspace.open': {
    request: InWorkspace;
    response: { workspace: Workspace; tasks: Page<TaskRecord>; sessions: Page<Session> };
  };
  'workspace.archive': {
    request: InWorkspace & { expected_revision: number };
    response: Workspace;
  };
  'session.start': { request: InWorkspace & { title?: string }; response: Session };
  'session.list': { request: InWorkspace & Paged; response: Page<Session> };
  'session.append_event': {
    request: InWorkspace & {
      session_id: string;
      kind: 'user_message' | 'note';
      text: string;
      task_id?: string;
    };
    response: SessionEvent;
  };
  'session.events': {
    request: InWorkspace & Paged & { session_id: string };
    response: Page<SessionEvent>;
  };
  'task.create': {
    request: InWorkspace & { title: string; session_id?: string };
    response: TaskRecord;
  };
  'task.list': { request: InWorkspace & Paged; response: Page<TaskRecord> };
  'task.submit_plan': { request: OnTask & { steps: PlanStep[] }; response: TaskView };
  'task.start': { request: OnTask; response: TaskView };
  'task.resume': { request: OnTask; response: TaskView };
  'task.cancel': { request: OnTask; response: TaskView };
  'task.status': { request: OnTask; response: TaskView };
  'task.trace': { request: OnTask & Paged; response: TraceView };
  'task.approvals': { request: OnTask & Paged; response: Page<ApprovalLink> };
  'artifact.list': { request: InWorkspace & Paged; response: Page<ArtifactLink> };
  'artifact.list_task': { request: OnTask & Paged; response: Page<ArtifactLink> };
  'artifact.get': { request: OnArtifact; response: ArtifactView };
  'artifact.body': { request: OnArtifact; response: ArtifactBody };
  'artifact.lineage': { request: OnArtifact; response: ArtifactLineage };
  'artifact.approve': { request: OnArtifact; response: ArtifactView };
  'access.get': { request: InInitiative; response: AccessView };
  'audit.list': {
    request: InInitiative & Paged & { day?: string; target_type?: string; target_id?: string };
    response: Page<AuditEvent>;
  };
}

export interface AccessView {
  initiative_id: string;
  initiative_name: string;
  initiative_revision: number;
  roles: string[];
  capabilities: string[];
  tool_permissions: string[];
  admin_permissions: string[];
  can_create_workspace: boolean;
  can_decide_approvals: boolean;
  can_manage_configuration: boolean;
  can_manage_memberships: boolean;
}

export type OperationName = keyof Operations;
