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
  /** Connection and model changes are platform-scoped. Platform administrators only. */
  'audit.platform': {
    request: Paged &
      ({ target_type: 'connection' | 'model_deployment'; target_id: string } | { day: string });
    response: Page<AuditEvent>;
  };
  /**
   * Creates an initiative and names its first administrator. Platform administrators only.
   * `dry_run`, or a profile with errors, answers `created: false` with the findings.
   */
  'initiative.onboard': {
    request: {
      initiative_id: string;
      profile: Record<string, unknown>;
      administrator_id: string;
      dry_run?: boolean;
    };
    response: OnboardingResult;
  };
  'initiative.admin.list': {
    request: Record<string, never>;
    response: { items: ManagedInitiative[] };
  };
  'initiative.admin.get': { request: InInitiative; response: ManagedInitiativeConfiguration };
  'initiative.admin.validate': {
    request: InInitiative & { profile: Record<string, unknown> };
    response: {
      initiative_id: string;
      valid: boolean;
      findings: OnboardingResult['findings'];
      current_revision: number;
    };
  };
  'initiative.admin.activate': {
    request: InInitiative & { profile: Record<string, unknown>; expected_revision: number };
    response: ManagedInitiativeConfiguration;
  };
  'initiative.admin.delete': {
    request: InInitiative & { expected_revision: number; confirmation: string };
    response: ManagedInitiativeConfiguration;
  };
  'platform.access': { request: Record<string, never>; response: { platform_admin: boolean } };
  /** What this deployment can do and how its connections are doing. Either administrator. */
  'platform.status': { request: MaybeInitiative; response: PlatformStatus };
  'connection.catalog': { request: MaybeInitiative; response: { providers: ProviderSpec[] } };
  'connection.list': { request: MaybeInitiative; response: { items: ConnectionView[] } };
  'connection.get': {
    request: MaybeInitiative & { connection_id: string };
    response: ConnectionView;
  };
  'connection.create': {
    request: {
      connection_id: string;
      provider_id: string;
      display_name: string;
      settings: Record<string, string>;
      secret_ref: string;
      access: AccessMode;
      initiatives: string[];
    };
    response: ConnectionView;
  };
  'connection.update': {
    request: {
      connection_id: string;
      display_name: string;
      settings: Record<string, string>;
      access: AccessMode;
      initiatives: string[];
      expected_revision: number;
    };
    response: ConnectionView;
  };
  'connection.set_status': {
    request: { connection_id: string; enabled: boolean; expected_revision: number };
    response: ConnectionView;
  };
  /**
   * A failed test is a normal answer: `health: "unhealthy"` with `last_error`. 503
   * `validation_unavailable` when the deployment cannot test; 409 `stale_connection` when the
   * connection changed while it was being tested (the result is discarded).
   */
  'connection.test': {
    request: MaybeInitiative & { connection_id: string };
    response: ConnectionView;
  };
  'connection.rotate': { request: { connection_id: string }; response: ConnectionView };
  'connection.targets': {
    request: MaybeInitiative & { connection_id: string; query?: string };
    /** Names the connection, and its revision, that these targets were read with. */
    response: { items: ConnectionTarget[]; connection_id: string; connection_revision: number };
  };
  'connection.assignments': { request: InInitiative; response: AssignmentList };
  'connection.assign': {
    request: InInitiative & {
      connection_id: string;
      logical_resource_id: string;
      access: AccessMode;
      target: AssignmentTarget;
      /**
       * The connection revision the target was listed with. 409 `stale_connection` when the
       * connection has changed since.
       */
      connection_revision?: number;
      /** `null` creates; a number changes (or re-activates) the existing assignment. */
      expected_revision: number | null;
    };
    response: AssignmentView;
  };
  'connection.unassign': {
    request: InInitiative & {
      resource_type: ResourceType;
      logical_resource_id: string;
      expected_revision: number;
    };
    response: AssignmentView;
  };
  'model.list': {
    request: MaybeInitiative;
    response: { items: ModelView[]; options: ModelOptions };
  };
  'model.available': {
    request: Record<string, never>;
    response: { available: boolean; items: AvailableModel[] };
  };
  /** Registered disabled. */
  'model.register': { request: { spec: ModelDeploymentSpec }; response: ModelView };
  'model.update': {
    request: { spec: ModelDeploymentSpec; expected_revision: number };
    response: ModelView;
  };
  'model.set_enabled': {
    request: { deployment_id: string; enabled: boolean; expected_revision: number };
    response: ModelView;
  };
}

export interface ManagedInitiative {
  initiative_id: string;
  name: string;
  description?: string | null;
  status: 'active' | 'disabled';
  revision: number;
}

export interface ManagedInitiativeConfiguration {
  initiative_id: string;
  status: 'active' | 'disabled';
  revision: number;
  profile: Record<string, unknown>;
  audit_recorded?: boolean | null;
}

export interface OnboardingResult {
  initiative_id: string;
  valid: boolean;
  findings: {
    severity: 'error' | 'warning' | 'info';
    code: string;
    path: string | null;
    message: string;
    validator?: string | null;
  }[];
  created: boolean;
  revision?: number | null;
  administrator_id?: string | null;
  audit_recorded?: boolean | null;
}

/** Without `initiative_id` the platform requires a platform administrator. */
type MaybeInitiative = { initiative_id?: string };

export type AccessMode = 'read_only' | 'read_write';
export type ResourceType = 'git_repository' | 'jira' | 'servicenow' | 'knowledge';
export type ProviderKind =
  'source_control' | 'work_tracking' | 'service_management' | 'knowledge' | 'test_management';

/** One non-secret setting a provider needs, as the catalog describes it. */
export interface SettingSpec {
  name: string;
  label: string;
  /** `url` is entered as a URL; anything else as text. */
  kind: string;
  required: boolean;
  default?: string | null;
  help?: string | null;
}

export interface ProviderSpec {
  provider_id: string;
  label: string;
  kind: ProviderKind;
  resource_type: ResourceType;
  target_kind: 'repository' | 'project' | 'scope' | 'table';
  access_modes: AccessMode[];
  settings: SettingSpec[];
  /** Alternatives: the secret's JSON must hold every field of one of these lists. */
  secret_fields: string[][];
  credential_help: string;
  /** Name of the secret in AWS Secrets Manager, with `{connection_id}` to fill in. */
  secret_ref_template: string;
  testable: boolean;
}

/** Why the last validation failed. Never provider text. */
export type ValidationCode =
  | 'secret_not_found'
  | 'secret_access_denied'
  | 'secret_malformed'
  | 'secret_unavailable'
  | 'secret_missing_fields'
  | 'secret_endpoint_unbound'
  | 'endpoint_not_approved'
  | 'secret_initiatives_not_allowed'
  | 'credential_rejected'
  | 'permission_denied'
  | 'endpoint_not_found'
  | 'endpoint_unreachable'
  | 'endpoint_timeout'
  | 'unexpected_response'
  | 'rate_limited'
  | 'probe_not_available';

export interface ConnectionView {
  connection_id: string;
  provider_id: string;
  provider_label: string;
  kind: ProviderKind;
  /** Absent for a provider nothing can be bound to. */
  resource_type: ResourceType | null;
  display_name: string;
  settings: Record<string, string>;
  /** A name in AWS Secrets Manager. The platform never returns a secret value. */
  secret_ref: string;
  access: AccessMode;
  /** For an initiative administrator: at most their own initiative. */
  initiatives: string[];
  status: 'enabled' | 'disabled';
  health: 'unknown' | 'healthy' | 'unhealthy';
  /**
   * The endpoint is new or was changed: the platform does not use the connection until a test
   * succeeds.
   */
  validation_required: boolean;
  last_validated_at: string | null;
  last_error: ValidationCode | null;
  secret_version: string | null;
  secret_rotated_at: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
  /** On changes only: false when it was saved but the audit record could not be written. */
  audit_recorded?: boolean | null;
}

export type CapabilityId =
  | 'connection_validation'
  | 'knowledge_validation'
  | 'enterprise_gateway'
  | 'workspace_git'
  | 'durable_approvals'
  | 'model_inventory';

export interface PlatformStatus {
  configuration_store: 'seed' | 'dynamodb';
  capabilities: { id: CapabilityId; available: boolean; detail_code: string | null }[];
  gateway_targets: { name: string; configured: boolean }[];
  connections: {
    total: number;
    enabled: number;
    disabled: number;
    healthy: number;
    unhealthy: number;
    unknown: number;
    validation_required: number;
  };
}

export interface ConnectionTarget {
  id: string;
  name: string;
  attributes: Record<string, string>;
  writable: boolean | null;
}

export type KnowledgeIsolation =
  'dedicated_instance' | 'separate_location' | 'filtered_shared_location';

export interface RepositoryTarget {
  owner: string;
  repository: string;
}
export interface KnowledgeTarget {
  table: string;
  namespace: string | null;
  isolation: KnowledgeIsolation;
}
/** Jira and ServiceNow take `{}`: their scope comes from the initiative's configuration. */
export type AssignmentTarget = RepositoryTarget | KnowledgeTarget | Record<string, never>;

export interface AssignmentSlot {
  resource_type: ResourceType;
  logical_resource_id: string;
  label: string;
  /** The initiative's write policy for that system. Always false for knowledge. */
  write_allowed: boolean;
}

export interface AssignmentView {
  initiative_id: string;
  resource_type: ResourceType;
  logical_resource_id: string;
  connection_id: string;
  provider_id: string | null;
  access: AccessMode;
  status: 'active' | 'disabled';
  target: Partial<RepositoryTarget & KnowledgeTarget>;
  revision: number;
  updated_at: string;
  audit_recorded?: boolean | null;
}

export interface RetrievalOptions {
  mode: 'semantic' | 'hybrid';
  reranking: boolean;
  embedding_profile: string;
  embedding_dimensions: number;
  candidates_per_leg: number;
  rerank_candidates: number;
}

export interface AssignmentList {
  items: AssignmentView[];
  slots: AssignmentSlot[];
  retrieval: RetrievalOptions | null;
}

export type ModelRole =
  'routing' | 'standard_reasoning' | 'deep_reasoning' | 'independent_reviewer';

export interface ModelDeploymentSpec {
  deployment_id: string;
  provider_id: string;
  model_identifier: string;
  inference_profile_id: string | null;
  model_family: string | null;
  region: string;
  deployment_type: string;
  capabilities: {
    structured_output: boolean;
    tool_calling: boolean;
    /** 0 none, 1 basic, 2 moderate, 3 extended. */
    reasoning: number;
    input_modalities: string[];
    response_capabilities: string[];
  };
  context: {
    max_context_tokens: number;
    max_output_tokens: number;
    reserved_tool_schema_tokens: number;
    reserved_protocol_tokens: number;
  };
  latency: { typical_latency_ms: number | null; performance_class: string };
  pricing: {
    input_cost_per_million_tokens: string | null;
    output_cost_per_million_tokens: string | null;
    currency: string;
    effective_date: string | null;
    cache_read_cost_per_million_tokens: string | null;
    cache_write_cost_per_million_tokens: string | null;
  };
  governance: { supported_classifications: string[]; eligible_roles: ModelRole[] };
}

export interface ModelView {
  spec: ModelDeploymentSpec;
  enabled: boolean;
  availability: 'unknown' | 'available' | 'degraded' | 'unavailable';
  revision: number;
  updated_at: string;
  audit_recorded?: boolean | null;
}

export interface ModelOptions {
  deployment_types: string[];
  classifications: string[];
  roles: string[];
  input_modalities: string[];
  response_capabilities: string[];
  performance_classes: string[];
}

export interface AvailableModel {
  model_identifier: string;
  name: string;
  provider: string;
  kind: 'foundation_model' | 'inference_profile';
  region: string;
  input_modalities: string[];
  active: boolean;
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
  /** Absent from a platform that predates connections. */
  can_manage_connections?: boolean;
  platform_admin?: boolean;
}

export type OperationName = keyof Operations;
