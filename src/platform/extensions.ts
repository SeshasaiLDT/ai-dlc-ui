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

export interface Extensions {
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
