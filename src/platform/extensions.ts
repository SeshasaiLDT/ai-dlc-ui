/**
 * Capabilities beyond the workspace/task/artifact operations (docs/api-contracts.md). Platform mode
 * supplies them from the platform's console operations (`httpExtensions.ts`); the demo build
 * supplies labelled fixtures. A member that is absent means the deployment does not offer it, and
 * the screen says so instead of substituting something.
 */
import type { Capability } from '../app/capabilities';
import type { PlanStep } from './types';

export interface InitiativeSummary {
  initiative_id: string;
  name: string;
  description: string;
}

/** Why the router did not produce a plan. Every value is the platform's own outcome. */
export type UnroutedOutcome = 'needs_input' | 'unresolved' | 'unavailable' | 'denied' | 'invalid';

/** The platform's answer to `route.resolve`, as the conversation needs it. */
export type RouteOutcome =
  | {
      outcome: 'routed';
      /** What the server selected, to show the user. */
      workflow: string | null;
      capability: Capability;
      steps: PlanStep[];
    }
  | {
      outcome: UnroutedOutcome;
      /** The platform's reason code. It is shown as a detail, never rewritten as advice. */
      reason: string;
      capability: string | null;
      workflow: string | null;
      /** Required input fields the request did not supply (needs_input only). */
      missing_inputs: string[];
    };

/** Logical choices the platform offers every member (no settings, no credentials). */
export interface InitiativeOptions {
  repositories: { id: string; name: string; access: string }[];
  jira_projects: string[];
  workflows: string[];
  capabilities: string[];
}

/**
 * Mirrors the platform's `ApprovalRecord`, plus the reason, evidence and task link a reviewer
 * needs, which the platform record does not carry yet.
 */
export interface ToolApproval {
  approval_id: string;
  version: number;
  status: 'pending' | 'approved' | 'rejected';
  summary: string;
  operation: string;
  target: string;
  reason: string;
  risk: string;
  requested_by: string;
  requested_at: string;
  decided_by: string | null;
  decided_at: string | null;
  workspace_id: string;
  task_id: string;
  artifact_ids: string[];
  /** Server's view of whether this caller may decide. The server enforces it again. */
  can_decide: boolean;
}

export interface Repository {
  id: string;
  owner: string | null;
  name: string;
  default_branch: string;
  access: 'read_only' | 'read_write';
}

type OperationPolicy = { enabled: boolean; human_approval_required: boolean };

/** The edited subset of the platform's Initiative Profile 1.0. */
export interface InitiativeProfile {
  schema_version: string;
  initiative: { id: string; name: string; description?: string | null };
  integrations: {
    jira: { enabled: boolean; projects: string[] };
    servicenow: { enabled: boolean };
    git: { enabled: boolean; provider: string | null; repositories: Repository[] };
  };
  policies: Record<
    'code_analysis' | 'code_generation' | 'git_write' | 'jira_write' | 'servicenow_write',
    OperationPolicy
  >;
  defaults: {
    model_roles: Record<'routing' | 'reasoning' | 'complex_reasoning' | 'reviewer', string>;
  };
  /** Optional sections. An absent one means the platform's defaults apply. */
  knowledge?: {
    sources: { id: string; type: string; enabled?: boolean; description?: string | null }[];
  };
  reasoning?: Partial<ReasoningPolicy>;
  review?: Partial<ReviewPolicy> & Record<string, unknown>;
  inference_controls?: { budget?: Partial<BudgetPolicy> } & Record<string, unknown>;
}

/** When work moves from standard to deep reasoning. A `null` threshold switches that trigger off. */
export interface ReasoningPolicy {
  escalation_enabled: boolean;
  deep_reasoning_allowed: boolean;
  always_deep: boolean;
  max_escalations_per_task: number;
  context_size_threshold_tokens: number | null;
  complexity_score_threshold: number | null;
  affected_components_threshold: number | null;
  repositories_threshold: number | null;
  dependency_relationships_threshold: number | null;
  failed_attempt_threshold: number | null;
  deep_reasoning_level: number | null;
  deep_capabilities: string[];
}

export interface ReviewPolicy {
  enabled: boolean;
  require_different_deployment: boolean;
  require_different_model: boolean;
  require_different_family: boolean;
  require_different_provider: boolean;
}

/** Amounts are decimal strings, as the platform sends them. */
export interface BudgetPolicy {
  currency: string;
  period: 'daily' | 'monthly';
  initiative_limit: string | null;
  role_limits: { role: string; amount: string }[];
  request_limit: string | null;
  warning_threshold: number;
  on_exhausted: 'block' | 'require_approval' | 'allow';
  /** Must grow whenever the budget changes. */
  revision: number;
}

export interface Revision {
  revision: number;
  reason: 'created' | 'updated' | 'rollback';
  source_revision: number | null;
  created_at: string;
  profile: InitiativeProfile;
  /** On activation: false when it was committed but the audit outcome was not recorded. */
  audit_recorded?: boolean;
}

/** A history entry; older content is only present where the platform returns it. */
export type HistoryEntry = Omit<Revision, 'profile'> & { profile?: InitiativeProfile };

export interface Member {
  principal_id: string;
  roles: string[];
  enabled: boolean;
  /** Version of this member's record, sent back to change it. */
  etag?: string;
}

export interface Configuration {
  current: Revision;
  revisions: HistoryEntry[];
  memberships: Member[];
  /** False when the server withheld memberships from this caller. */
  managesMembers?: boolean;
}

export interface ValidationFinding {
  code: string;
  severity: 'error' | 'warning' | 'info';
  path: string | null;
  message: string;
}

export interface ValidationReport {
  findings: ValidationFinding[];
  validated_at: string;
}

type ForInitiative = { initiative_id: string };

export interface Extensions {
  admin?: {
    get(token: string, request: ForInitiative): Promise<Configuration>;
    validate(
      token: string,
      request: ForInitiative & { profile: InitiativeProfile },
    ): Promise<ValidationReport>;
    activate(
      token: string,
      request: ForInitiative & { profile: InitiativeProfile; expected_revision: number },
    ): Promise<Revision>;
    /** Absent when the platform offers no rollback. */
    rollback?(
      token: string,
      request: ForInitiative & { target_revision: number; expected_revision: number },
    ): Promise<Revision>;
    /** Absent when the platform offers no membership management. */
    setMember?(
      token: string,
      request: ForInitiative & {
        principal_id: string;
        roles: string[];
        enabled: boolean;
        expected_etag?: string;
      },
    ): Promise<{ audit_recorded?: boolean } | void>;
  };
  approvals?: {
    list(token: string, request: { initiative_id: string }): Promise<ToolApproval[]>;
    /** Reads one request by ID, including one that is no longer waiting. */
    get?(
      token: string,
      request: { initiative_id: string; approval_id: string },
    ): Promise<ToolApproval>;
    decide(
      token: string,
      request: {
        initiative_id: string;
        approval_id: string;
        decision: 'approve' | 'reject';
        expected_version: number;
      },
    ): Promise<ToolApproval>;
  };
  routing?: {
    resolve(
      token: string,
      request: { initiative_id: string; content: string; known_inputs?: Record<string, string> },
    ): Promise<RouteOutcome>;
  };
  options?: {
    get(token: string, request: { initiative_id: string }): Promise<InitiativeOptions>;
  };
  initiatives?: { list(token: string): Promise<InitiativeSummary[]> };
}
