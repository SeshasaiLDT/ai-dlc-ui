/** Sample capability outputs following the platform's output contracts. Entirely invented. */
import type { Capability } from '../app/capabilities';

const evidence = [
  {
    evidence_id: 'ev-1',
    source_type: 'repository',
    source_id: 'atlas-travel-api',
    locator: 'app/sharing.py:42',
    content_sha256: 'a'.repeat(64),
    excerpt: 'def share(itinerary, recipient):  # sample excerpt',
  },
];

export const SAMPLE_PATCH = `--- a/app/sharing.py
+++ b/app/sharing.py
@@ -40,3 +40,4 @@
 def share(itinerary, recipient):
-    send(recipient, itinerary)
+    require_consent(recipient)
+    send(recipient, itinerary)
`;

export function sampleOutput(capability: Capability): Record<string, unknown> {
  const common = {
    capability,
    outcome: 'completed',
    summary: `Sample ${capability.replace('_', ' ')} result produced by a demo fixture.`,
    evidence,
    sources: [{ source_type: 'repository', source_id: 'atlas-travel-api', status: 'consulted' }],
    uncertainties: [],
  };
  if (capability === 'investigation') {
    return {
      ...common,
      findings: [
        {
          finding_id: 'f-1',
          statement: 'Sharing sends before consent is checked.',
          confidence: 'medium',
          evidence_ids: ['ev-1'],
        },
      ],
    };
  }
  if (capability === 'implementation') {
    return {
      ...common,
      diff: { patch: SAMPLE_PATCH, changed_files: ['app/sharing.py'], truncated: false },
      validation: [
        {
          kind: 'test',
          build_profile_id: 'api-python',
          status: 'passed',
          verified: true,
          applies_to_final: true,
        },
      ],
      write_status: 'applied_local',
      remote_push: 'not_performed',
    };
  }
  if (capability === 'verification') {
    return {
      ...common,
      verdict: 'pass',
      authority: 'advisory',
      criteria: [{ criterion_id: 'c1', result: 'met', evidence_ids: ['ev-1'] }],
    };
  }
  return common;
}
