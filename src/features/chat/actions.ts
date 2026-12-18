/**
 * Explicit actions map to exactly one platform capability and its published input contract.
 * Nothing here interprets the user's words to choose a capability.
 */
import type { Capability } from '../../app/capabilities';
import type { PlanStep } from '../../platform/types';

export interface ActionForm {
  objective: string;
  symptom: string;
  changeDescription: string;
  repositories: string;
  repositoryId: string;
  subjectArtifactId: string;
  criteria: string;
}

export const emptyForm: ActionForm = {
  objective: '',
  symptom: '',
  changeDescription: '',
  repositories: '',
  repositoryId: '',
  subjectArtifactId: '',
  criteria: '',
};

const LOGICAL_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const list = (value: string, separator: RegExp) =>
  value
    .split(separator)
    .map((item) => item.trim())
    .filter(Boolean);

/** Client-side checks that mirror the contract, for early feedback. The platform validates. */
export function problems(capability: Capability, form: ActionForm): string[] {
  const found: string[] = [];
  if (!form.objective.trim()) found.push('Describe what you want done.');
  if (capability === 'change_impact' && !form.changeDescription.trim()) {
    found.push('Describe the change to assess.');
  }
  if (capability === 'implementation' && !LOGICAL_ID.test(form.repositoryId.trim())) {
    found.push('Enter a repository ID (letters, digits, dot, dash, underscore).');
  }
  if (capability === 'verification') {
    if (!LOGICAL_ID.test(form.subjectArtifactId.trim()))
      found.push('Enter the artifact ID to verify.');
    const criteria = list(form.criteria, /\n/);
    if (!criteria.length) found.push('Add at least one acceptance criterion.');
    if (criteria.length > 50) found.push('Use at most 50 acceptance criteria.');
  }
  const repositories = list(form.repositories, /,/);
  if (repositories.some((id) => !LOGICAL_ID.test(id)) || repositories.length > 10) {
    found.push('Repositories must be up to 10 comma-separated IDs.');
  }
  return found;
}

export function stepFor(capability: Capability, form: ActionForm): PlanStep {
  const input: Record<string, unknown> = { objective: form.objective.trim() };
  const repositories = [...new Set(list(form.repositories, /,/))];
  if (repositories.length && capability !== 'implementation' && capability !== 'verification') {
    input.references = { repositories };
  }
  if (capability === 'investigation' && form.symptom.trim()) input.symptom = form.symptom.trim();
  if (capability === 'change_impact') input.change_description = form.changeDescription.trim();
  if (capability === 'implementation') input.repository_id = form.repositoryId.trim();
  if (capability === 'verification') {
    input.subject_artifact_id = form.subjectArtifactId.trim();
    input.acceptance_criteria = list(form.criteria, /\n/).map((statement, index) => ({
      criterion_id: `c${index + 1}`,
      statement,
    }));
  }
  return {
    // The platform returns step IDs in progress reports, so name the step after its capability.
    step_id: capability,
    capability,
    dependencies: [],
    invocation: { input },
    expected_output: { type: 'object' },
  };
}
