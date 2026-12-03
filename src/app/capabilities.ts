/** The platform's five capability IDs and the names people see for them. */
export const CAPABILITIES = [
  'investigation',
  'change_impact',
  'code_analysis',
  'implementation',
  'verification',
] as const;

export type Capability = (typeof CAPABILITIES)[number];

export const CAPABILITY_LABELS: Record<Capability, string> = {
  investigation: 'Investigate',
  change_impact: 'Analyze Impact',
  code_analysis: 'Analyze Code',
  implementation: 'Implement',
  verification: 'Verify',
};

export function capabilityLabel(value: string): string {
  return CAPABILITY_LABELS[value as Capability] ?? value;
}
