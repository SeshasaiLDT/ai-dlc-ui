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

export interface Extensions {
  routing?: {
    plan(token: string, request: { initiative_id: string; objective: string }): Promise<RoutedPlan>;
  };
  initiatives?: { list(token: string): Promise<InitiativeSummary[]> };
}
