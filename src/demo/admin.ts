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
import { auditPlatform, type PlatformHandler } from './connections';
import { fail, grantFor, load, now, personaFor, record, save, type DemoState } from './store';

function check(
  initiativeId: string,
  profile: InitiativeProfile,
  active?: InitiativeProfile,
): ValidationReport {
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
  const { reasoning, inference_controls: controls } = profile;
  if (reasoning?.always_deep && reasoning.deep_reasoning_allowed === false) {
    add(
      'error',
      'always_deep_not_allowed',
      'reasoning.always_deep',
      'Always starting on deep reasoning needs deep reasoning to be allowed.',
    );
  }
  const escalations = reasoning?.max_escalations_per_task ?? 1;
  if (!Number.isInteger(escalations) || escalations < 0 || escalations > 3) {
    add(
      'error',
      'max_escalations',
      'reasoning.max_escalations_per_task',
      'Escalations per task must be a whole number from 0 to 3.',
    );
  }
  const budget = controls?.budget;
  if (budget) {
    const amount = /^\d+(\.\d{1,6})?$/;
    const amounts: [string, string | null | undefined][] = [
      ['initiative_limit', budget.initiative_limit],
      ['request_limit', budget.request_limit],
      ...(budget.role_limits ?? []).map((item, index): [string, string] => [
        `role_limits[${index}].amount`,
        item.amount,
      ]),
    ];
    for (const [path, value] of amounts) {
      if (value != null && !amount.test(value)) {
        add(
          'error',
          'budget_amount',
          `inference_controls.budget.${path}`,
          'Amounts must be zero or more, for example 250.00.',
        );
      }
    }
    const threshold = budget.warning_threshold ?? 0.8;
    if (!(threshold >= 0 && threshold <= 1)) {
      add(
        'error',
        'warning_threshold',
        'inference_controls.budget.warning_threshold',
        'The warning threshold must be between 0 and 1.',
      );
    }
    const previous = active?.inference_controls?.budget;
    const strip = (value: object) => JSON.stringify({ ...value, revision: 0 });
    if (
      previous &&
      strip(previous) !== strip(budget) &&
      (budget.revision ?? 1) <= (previous.revision ?? 1)
    ) {
      add(
        'error',
        'budget_revision',
        'inference_controls.budget.revision',
        'A changed budget needs a higher budget revision.',
      );
    }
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
    const { current } = admin(token, initiative_id);
    return check(initiative_id, profile, current.profile);
  },
  async activate(token, { initiative_id, profile, expected_revision }) {
    const context = admin(token, initiative_id);
    // Validated again here: a client's earlier result is not trusted.
    if (
      check(initiative_id, profile, context.current.profile).findings.some(
        (f) => f.severity === 'error',
      )
    ) {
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

const IDENTIFIER = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** The parts of a profile this fixture reads must be present before its rules can run. */
function shape(profile: Partial<InitiativeProfile> | null): ValidationFinding[] {
  const missing = (path: string): ValidationFinding => ({
    severity: 'error',
    code: 'invalid_profile',
    path,
    message: 'Field required',
  });
  if (!profile || typeof profile !== 'object') return [missing('profile')];
  const { integrations, policies } = profile;
  return [
    ...(profile.schema_version === '1.0' ? [] : [missing('schema_version')]),
    ...(profile.initiative?.id ? [] : [missing('initiative.id')]),
    ...(typeof profile.initiative?.name === 'string' ? [] : [missing('initiative.name')]),
    ...(integrations?.git && integrations.jira && integrations.servicenow
      ? []
      : [missing('integrations')]),
    ...(policies?.git_write && policies.jira_write && policies.servicenow_write
      ? []
      : [missing('policies')]),
    ...(Array.isArray(integrations?.git?.repositories) || !integrations?.git
      ? []
      : [missing('integrations.git.repositories')]),
  ];
}

function managed(context: Parameters<PlatformHandler>[0], id: string) {
  if (!context.persona.platformAdmin) fail(403, 'authorization_failed');
  const revisions = context.state.revisions[id] ?? fail(404, 'initiative_not_found');
  const current = revisions[revisions.length - 1];
  return {
    revisions,
    current,
    view: {
      initiative_id: id,
      status: context.state.disabledInitiatives?.includes(id) ? 'disabled' : 'active',
      revision: current.revision,
      profile: current.profile,
    },
  };
}

export const onboardOperations: Record<string, PlatformHandler> = {
  'initiative.admin.list': (context) => {
    if (!context.persona.platformAdmin) fail(403, 'authorization_failed');
    return {
      items: Object.keys(context.state.revisions)
        .sort()
        .map((id) => {
          const { view, current } = managed(context, id);
          return {
            initiative_id: id,
            status: view.status,
            revision: view.revision,
            name: current.profile.initiative.name,
            description: current.profile.initiative.description ?? '',
          };
        }),
    };
  },
  'initiative.admin.get': (context, request) => managed(context, request.initiative_id).view,
  'initiative.admin.validate': (context, request) => {
    const { view, current } = managed(context, request.initiative_id);
    if (view.status === 'disabled') fail(409, 'initiative_disabled');
    const findings = shape(request.profile);
    if (!findings.length)
      findings.push(...check(request.initiative_id, request.profile, current.profile).findings);
    return {
      initiative_id: request.initiative_id,
      current_revision: view.revision,
      valid: !findings.some((f) => f.severity === 'error'),
      findings,
    };
  },
  'initiative.admin.activate': (context, request) => {
    const { view, current, revisions } = managed(context, request.initiative_id);
    if (view.status === 'disabled') fail(409, 'initiative_disabled');
    if (view.revision !== request.expected_revision) fail(409, 'stale_revision');
    if (
      shape(request.profile).length ||
      check(request.initiative_id, request.profile, current.profile).findings.some(
        (f) => f.severity === 'error',
      )
    )
      fail(409, 'validation_failed');
    const revision = {
      revision: view.revision + 1,
      reason: 'updated' as const,
      created_at: now(),
      source_revision: null,
      profile: request.profile,
    };
    revisions.push(revision);
    return {
      ...view,
      revision: revision.revision,
      profile: revision.profile,
      audit_recorded: auditPlatform(
        context,
        'initiative.configuration_activated',
        'initiative',
        request.initiative_id,
      ),
    };
  },
  'initiative.admin.delete': (context, request) => {
    const { view } = managed(context, request.initiative_id);
    if (request.confirmation !== request.initiative_id) fail(400, 'invalid_confirmation');
    if (view.revision !== request.expected_revision) fail(409, 'stale_revision');
    if (view.status === 'disabled') return view;
    (context.state.disabledInitiatives ??= []).push(request.initiative_id);
    return {
      ...view,
      status: 'disabled',
      audit_recorded: auditPlatform(
        context,
        'initiative.deleted',
        'initiative',
        request.initiative_id,
      ),
    };
  },
  'initiative.onboard': (context, request) => {
    const { state, persona } = context;
    if (!persona.platformAdmin) fail(403, 'authorization_failed');
    const id = String(request.initiative_id ?? '');
    const administrator = String(request.administrator_id ?? '');
    if (!IDENTIFIER.test(id) || !/^\S+$/.test(administrator)) fail(400, 'invalid_request');
    const profile = request.profile as InitiativeProfile;
    let findings = shape(profile);
    if (!findings.length && profile.initiative.id !== id) {
      findings = [
        {
          severity: 'error',
          code: 'initiative_mismatch',
          path: 'initiative.id',
          message: 'The profile belongs to a different initiative.',
        },
      ];
    }
    if (!findings.length) findings = check(id, profile).findings;
    const valid = !findings.some((finding) => finding.severity === 'error');
    const result = { initiative_id: id, valid, findings, created: false };
    if (request.dry_run || !valid) return result;
    if (state.revisions[id]) fail(409, 'initiative_exists');
    state.revisions[id] = [
      { revision: 1, reason: 'created', source_revision: null, created_at: now(), profile },
    ];
    state.onboarded.push({
      initiative_id: id,
      name: profile.initiative.name,
      administrator_id: administrator,
    });
    return {
      ...result,
      created: true,
      revision: 1,
      administrator_id: administrator,
      audit_recorded: auditPlatform(context, 'initiative.onboarded', 'initiative', id),
    };
  },
};
