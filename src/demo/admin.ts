/**
 * Fixture for initiative administration, shaped after the platform's InitiativeRegistry and
 * InitiativeValidationService. The rules below imitate a few of its checks for demonstration.
 */
import type {
  Extensions,
  InitiativeProfile,
  Revision,
  ValidationFinding,
  ValidationReport,
} from '../platform/extensions';
import { PERSONAS } from './data';
import { fail, grantFor, load, now, personaFor, record, save, type DemoState } from './store';

function check(initiativeId: string, profile: InitiativeProfile): ValidationReport {
  const findings: ValidationFinding[] = [];
  const add = (severity: 'error' | 'warning', code: string, path: string, message: string) =>
    findings.push({ severity, code, path, message });
  const { git, jira, servicenow } = profile.integrations;
  if (profile.initiative.id !== initiativeId) {
    add('error', 'identity', 'initiative.id', 'The initiative ID cannot change.');
  }
  if (!profile.initiative.name.trim()) {
    add('error', 'name', 'initiative.name', 'A name is required.');
  }
  for (const [name, integration] of Object.entries({ git, jira, servicenow })) {
    const policy = profile.policies[`${name}_write` as 'git_write'];
    if (policy.enabled && !integration.enabled) {
      add(
        'error',
        'write_policy_requires_integration',
        `policies.${name}_write.enabled`,
        `Enable the ${name} integration or disable ${name}_write writes.`,
      );
    }
  }
  if (git.enabled && !git.repositories.length) {
    add('error', 'git_repositories', 'integrations.git', 'Enabled Git needs a repository.');
  }
  git.repositories.forEach((repository, index) => {
    if (!repository.id || !repository.name || !repository.default_branch) {
      add(
        'error',
        'repository_incomplete',
        `integrations.git.repositories[${index}]`,
        'Each repository needs an ID, name and default branch.',
      );
    }
  });
  if (profile.policies.git_write.enabled && !profile.policies.git_write.human_approval_required) {
    add(
      'warning',
      'unapproved_git_write',
      'policies.git_write',
      'Git writes will not wait for a human approval.',
    );
  }
  return { findings, validated_at: now() };
}

function admin(token: string, initiativeId: string) {
  const persona = personaFor(token);
  if (!grantFor(persona, initiativeId).policyAdmin) fail(403, 'authorization_failed');
  const state = load();
  const revisions = state.revisions[initiativeId] ?? fail(404, 'initiative_not_found');
  return { persona, state, revisions, current: revisions[revisions.length - 1] };
}

function append(
  context: ReturnType<typeof admin>,
  initiativeId: string,
  expected: number,
  next: Pick<Revision, 'profile' | 'reason' | 'source_revision'>,
  state: DemoState = context.state,
): Revision {
  if (context.current.revision !== expected) fail(409, 'stale_revision');
  const revision = { ...next, revision: expected + 1, created_at: now() };
  context.revisions.push(revision);
  record(
    state,
    context.persona,
    initiativeId,
    `initiative.${next.reason}`,
    'initiative',
    initiativeId,
  );
  save(state);
  return revision;
}

export const demoAdmin: NonNullable<Extensions['admin']> = {
  async get(token, { initiative_id }) {
    const { current, revisions } = admin(token, initiative_id);
    return {
      current,
      revisions,
      memberships: PERSONAS.filter((p) => p.memberships[initiative_id]).map((p) => ({
        principal_id: p.id,
        roles: [p.memberships[initiative_id]],
        enabled: true,
      })),
    };
  },
  async validate(token, { initiative_id, profile }) {
    admin(token, initiative_id);
    return check(initiative_id, profile);
  },
  async activate(token, { initiative_id, profile, expected_revision }) {
    const context = admin(token, initiative_id);
    // Validated again here: a client's earlier result is not trusted.
    if (check(initiative_id, profile).findings.some((f) => f.severity === 'error')) {
      fail(400, 'invalid_configuration');
    }
    return append(context, initiative_id, expected_revision, {
      profile,
      reason: 'updated',
      source_revision: null,
    });
  },
  async rollback(token, { initiative_id, target_revision, expected_revision }) {
    const context = admin(token, initiative_id);
    const source =
      context.revisions.find((item) => item.revision === target_revision) ??
      fail(404, 'revision_not_found');
    return append(context, initiative_id, expected_revision, {
      profile: source.profile,
      reason: 'rollback',
      source_revision: target_revision,
    });
  },
};
