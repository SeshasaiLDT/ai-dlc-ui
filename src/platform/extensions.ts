/**
 * Capabilities the UI needs that the platform does not expose over HTTP (docs/api-contracts.md).
 * Platform mode supplies none of them, so the UI shows the gap. Only the demo build implements
 * them, with fixtures. There is deliberately no HTTP implementation to guess an API shape.
 */
export interface InitiativeSummary {
  initiative_id: string;
  name: string;
  description: string;
}

export interface Extensions {
  initiatives?: { list(token: string): Promise<InitiativeSummary[]> };
}
