/**
 * Capabilities the UI needs that the platform does not expose over HTTP (docs/api-contracts.md).
 * Platform mode supplies none of them, so the UI shows the gap. Only the demo build implements
 * them, with fixtures. There is deliberately no HTTP implementation to guess an API shape.
 */
import type { PlanStep } from './types';

export interface InitiativeSummary {
  initiative_id: string;
  name: string;
  description: string;
}

export interface RoutedPlan {
  /** What the server selected, to show the user. */
  workflow: string | null;
  steps: PlanStep[];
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
}

export interface Revision {
  revision: number;
  reason: 'created' | 'updated' | 'rollback';
  source_revision: number | null;
  created_at: string;
  profile: InitiativeProfile;
}

export interface Configuration {
  current: Revision;
  revisions: Revision[];
  memberships: { principal_id: string; roles: string[]; enabled: boolean }[];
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
    rollback(
      token: string,
      request: ForInitiative & { target_revision: number; expected_revision: number },
    ): Promise<Revision>;
  };
  approvals?: {
    list(token: string, request: { initiative_id: string }): Promise<ToolApproval[]>;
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
    plan(token: string, request: { initiative_id: string; objective: string }): Promise<RoutedPlan>;
  };
  initiatives?: { list(token: string): Promise<InitiativeSummary[]> };
}
