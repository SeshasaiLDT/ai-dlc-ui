/**
 * Fixture for connections and their assignments, following the platform's rules: who may do what,
 * revision checks, write policy, and a connection in use. "AWS Secrets Manager" and the providers
 * are simulated in fixture state; no credential exists anywhere in the demo.
 */
import type {
  AssignmentSlot,
  AssignmentView,
  AuditEvent,
  CapabilityId,
  ConnectionTarget,
  ConnectionView,
  PlatformStatus,
  ProviderSpec,
  ResourceType,
  ValidationCode,
} from '../platform/types';
import type { InitiativeProfile } from '../platform/extensions';
import type { Persona } from './data';
import { fail, grantFor, load, nextId, now, record, save, type DemoState } from './store';

export type StoredConnection = Omit<ConnectionView, 'audit_recorded'> & {
  /** What the simulated provider answers until the credential is rotated. Never returned. */
  fault: ValidationCode | null;
};

export interface StoredSecret {
  version: number;
  rotated_at: string;
  problem: ValidationCode | null;
  /**
   * The hosts and initiatives the secret document allows. Left out, the demo behaves as if the
   * administrator wrote them correctly.
   */
  allowed_hosts?: string[] | null;
  allowed_initiatives?: string[];
}

export interface ConnectionState {
  connections: StoredConnection[];
  assignments: AssignmentView[];
  secrets: Record<string, StoredSecret>;
  providerFailures: Record<string, ValidationCode>;
  platformAudit: AuditEvent[];
  /** Simulates an audit trail that cannot record: changes are saved and say so. */
  auditUnrecorded: boolean;
  /** Capabilities this simulated deployment lacks, each with the reason code it reports. */
  unavailable: Partial<Record<CapabilityId, string>>;
  /** Initiatives created in this tab, with the administrator each was given. */
  onboarded: { initiative_id: string; name: string; administrator_id: string }[];
}

export interface PlatformContext {
  state: DemoState;
  persona: Persona;
}
// Requests arrive as untyped JSON, as they would at the platform boundary.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PlatformHandler = (context: PlatformContext, request: any) => unknown;

const SECRET_ROOT = 'aidlc/demo/connections';
const git = (
  id: string,
  label: string,
  url: string,
  owner: [string, string],
  secret: string[][],
): ProviderSpec => ({
  provider_id: id,
  label,
  kind: 'source_control',
  resource_type: 'git_repository',
  target_kind: 'repository',
  access_modes: ['read_only', 'read_write'],
  settings: [
    {
      name: 'base_url',
      label: 'API URL',
      kind: 'url',
      required: true,
      default: url,
      help: `Change this only for a self-hosted ${label}.`,
    },
    { name: owner[0], label: owner[1], kind: 'string', required: true, default: null, help: null },
  ],
  secret_fields: secret,
  credential_help: `Create an access token in ${label} that can read the repositories (and write to them for read-write access).`,
  secret_ref_template: `${SECRET_ROOT}/git-repository/{connection_id}`,
  testable: true,
});

export const CATALOG: ProviderSpec[] = [
  git('github', 'GitHub', 'https://api.github.com', ['owner', 'Organization or user'], [['token']]),
  git('gitlab', 'GitLab', 'https://gitlab.com/api/v4', ['group', 'Group'], [['token']]),
  git(
    'bitbucket',
    'Bitbucket',
    'https://api.bitbucket.org/2.0',
    ['workspace', 'Workspace'],
    [['username', 'app_password'], ['token']],
  ),
  {
    provider_id: 'jira',
    label: 'Jira',
    kind: 'work_tracking',
    resource_type: 'jira',
    target_kind: 'project',
    access_modes: ['read_only', 'read_write'],
    settings: [
      {
        name: 'base_url',
        label: 'Site URL',
        kind: 'url',
        required: true,
        default: null,
        help: 'Your Jira site, for example https://example.atlassian.net.',
      },
    ],
    secret_fields: [['email', 'api_token'], ['token']],
    credential_help: 'Create an API token for a service account that can see the projects.',
    secret_ref_template: `${SECRET_ROOT}/jira/{connection_id}`,
    testable: true,
  },
  {
    provider_id: 'servicenow',
    label: 'ServiceNow',
    kind: 'service_management',
    resource_type: 'servicenow',
    target_kind: 'scope',
    access_modes: ['read_only', 'read_write'],
    settings: [
      {
        name: 'instance_url',
        label: 'Instance URL',
        kind: 'url',
        required: true,
        default: null,
        help: 'For example https://example.service-now.com.',
      },
    ],
    secret_fields: [
      ['username', 'password'],
      ['client_id', 'client_secret'],
    ],
    credential_help: 'Use an integration user with the roles this initiative needs.',
    secret_ref_template: `${SECRET_ROOT}/servicenow/{connection_id}`,
    testable: true,
  },
  {
    provider_id: 'pgvector',
    label: 'PostgreSQL (pgvector)',
    kind: 'knowledge',
    resource_type: 'knowledge',
    target_kind: 'table',
    access_modes: ['read_only'],
    settings: [
      { name: 'host', label: 'Host', kind: 'string', required: true, default: null, help: null },
      { name: 'port', label: 'Port', kind: 'string', required: true, default: '5432', help: null },
      {
        name: 'database',
        label: 'Database',
        kind: 'string',
        required: true,
        default: null,
        help: null,
      },
    ],
    secret_fields: [['username', 'password']],
    credential_help: 'Use a database role that can only read the knowledge tables.',
    secret_ref_template: `${SECRET_ROOT}/knowledge/{connection_id}`,
    testable: true,
  },
];

const TARGETS: Record<ResourceType, ConnectionTarget[]> = {
  git_repository: ['atlas-travel-api', 'atlas-travel-web', 'itinerary-service', 'shared-infra'].map(
    (repository, index) => ({
      id: `example-org/${repository}`,
      name: `example-org/${repository}`,
      attributes: { owner: 'example-org', repository },
      writable: index < 3,
    }),
  ),
  jira: [
    { id: 'DEMO', name: 'Demo project', attributes: { key: 'DEMO' }, writable: true },
    { id: 'OPS', name: 'Operations', attributes: { key: 'OPS' }, writable: false },
  ],
  servicenow: [],
  knowledge: ['knowledge_chunks', 'incident_chunks', 'runbook_chunks'].map((table) => ({
    id: `public.${table}`,
    name: `public.${table}`,
    attributes: { table, namespace: 'public' },
    writable: null,
  })),
};

const seededAt = '2026-12-01T08:30:00.000Z';
type BindableSpec = ProviderSpec;
const secretName = (spec: BindableSpec, id: string) =>
  spec.secret_ref_template.replace('{connection_id}', id);

function seedConnection(
  id: string,
  providerId: string,
  name: string,
  settings: Record<string, string>,
  fields: Partial<StoredConnection> = {},
): StoredConnection {
  const spec = CATALOG.find((item) => item.provider_id === providerId)!;
  return {
    connection_id: id,
    provider_id: providerId,
    provider_label: spec.label,
    kind: spec.kind,
    resource_type: spec.resource_type,
    display_name: name,
    settings,
    secret_ref: secretName(spec, id),
    access: 'read_only',
    initiatives: ['atlas-travel'],
    status: 'enabled',
    health: 'healthy',
    validation_required: false,
    last_validated_at: seededAt,
    last_error: null,
    secret_version: `demo-version-0001-${id}`,
    secret_rotated_at: seededAt,
    revision: 1,
    created_at: seededAt,
    updated_at: seededAt,
    fault: null,
    ...fields,
  };
}

export function seedConnections(): ConnectionState {
  const connections = [
    seedConnection(
      'acme-github',
      'github',
      'Acme GitHub',
      { base_url: 'https://api.github.com', owner: 'example-org' },
      { access: 'read_write', initiatives: ['atlas-travel', 'field-operations'] },
    ),
    seedConnection(
      'acme-jira',
      'jira',
      'Acme Jira',
      { base_url: 'https://example.atlassian.net' },
      { health: 'unhealthy', last_error: 'credential_rejected', fault: 'credential_rejected' },
    ),
    seedConnection('atlas-knowledge', 'pgvector', 'Atlas knowledge base', {
      host: 'knowledge.example.internal',
      port: '5432',
      database: 'knowledge',
    }),
  ];
  const assignment = (
    connection: StoredConnection,
    resourceId: string,
    target: AssignmentView['target'],
  ): AssignmentView => ({
    initiative_id: 'atlas-travel',
    resource_type: connection.resource_type!,
    logical_resource_id: resourceId,
    connection_id: connection.connection_id,
    provider_id: connection.provider_id,
    access: 'read_only',
    status: 'active',
    target,
    revision: 1,
    updated_at: seededAt,
  });
  return {
    connections,
    assignments: [
      assignment(connections[0], 'atlas-travel-api', {
        owner: 'example-org',
        repository: 'atlas-travel-api',
      }),
      assignment(connections[2], 'product-docs', {
        table: 'knowledge_chunks',
        namespace: 'public',
        isolation: 'filtered_shared_location',
      }),
    ],
    secrets: Object.fromEntries(
      connections.map((item) => [
        item.secret_ref,
        { version: 1, rotated_at: seededAt, problem: null },
      ]),
    ),
    providerFailures: {},
    platformAudit: [],
    auditUnrecorded: false,
    unavailable: {},
    onboarded: [],
  };
}

/** A platform administrator, or the administrator of the initiative the request names. */
function authorize(persona: Persona, request: { initiative_id?: unknown }) {
  if (request.initiative_id !== undefined) {
    const initiativeId = String(request.initiative_id);
    if (persona.platformAdmin) return { all: true, initiativeId };
    if (!grantFor(persona, initiativeId).policyAdmin) fail(403, 'authorization_failed');
    return { all: false, initiativeId };
  }
  if (!persona.platformAdmin) fail(403, 'authorization_failed');
  return { all: true, initiativeId: null };
}

function platformAdmin(persona: Persona) {
  if (!persona.platformAdmin) fail(403, 'authorization_failed');
}

type Scope = ReturnType<typeof authorize>;

const view = (connection: StoredConnection, scope: Scope, audited?: boolean): ConnectionView => {
  // The simulated provider's behaviour is fixture state, not part of the platform's answer.
  const { fault: _fault, ...rest } = connection;
  void _fault;
  return {
    ...rest,
    initiatives: scope.all
      ? rest.initiatives
      : rest.initiatives.filter((id) => id === scope.initiativeId),
    audit_recorded: audited ?? null,
  };
};

function find(state: DemoState, scope: Scope, id: unknown): StoredConnection {
  const connection = state.connections.find((item) => item.connection_id === id);
  if (!connection || (!scope.all && !connection.initiatives.includes(scope.initiativeId!))) {
    return fail(404, 'connection_not_found');
  }
  return connection;
}

function auditPlatform(
  { state, persona }: PlatformContext,
  action: string,
  targetType: string,
  targetId: string,
): boolean {
  if (state.auditUnrecorded) return false;
  state.platformAudit.unshift({
    event_id: nextId(state, 'ev'),
    occurred_at: now(),
    actor: { type: 'user', id: persona.id },
    action,
    target_type: targetType,
    target_id: targetId,
    result: 'success',
    reason_code: null,
    details: {},
  });
  return true;
}
export { auditPlatform };

function secretFor(state: DemoState, name: string): StoredSecret {
  // The demo behaves as if the administrator stored the secret before pressing anything.
  state.secrets[name] ??= { version: 1, rotated_at: now(), problem: null };
  return state.secrets[name];
}

/** The host a credential would be sent to. A database connection has none to approve. */
function boundHost(connection: StoredConnection): string | null {
  const spec = CATALOG.find((item) => item.provider_id === connection.provider_id);
  const setting = spec?.settings.find((item) => item.kind === 'url');
  if (!setting) return null;
  try {
    return new URL(connection.settings[setting.name]).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Whether the secret itself allows this use: its initiatives and the host it is sent to. */
function secretScope(secret: StoredSecret, connection: StoredConnection): ValidationCode | null {
  const allowed = secret.allowed_initiatives;
  if (allowed && connection.initiatives.some((id) => !allowed.includes(id))) {
    return 'secret_initiatives_not_allowed';
  }
  const host = boundHost(connection);
  if (host === null || secret.allowed_hosts === undefined) return null;
  if (secret.allowed_hosts === null) return 'secret_endpoint_unbound';
  return secret.allowed_hosts.includes(host) ? null : 'endpoint_not_approved';
}

/** What validating this connection finds right now. */
function probe(state: DemoState, connection: StoredConnection): ValidationCode | null {
  const secret = secretFor(state, connection.secret_ref);
  return (
    secret.problem ??
    secretScope(secret, connection) ??
    state.providerFailures[connection.provider_id] ??
    connection.fault
  );
}

function validate(state: DemoState, connection: StoredConnection) {
  const error = probe(state, connection);
  Object.assign(connection, {
    health: error ? 'unhealthy' : 'healthy',
    last_error: error,
    last_validated_at: now(),
    // Only a test that succeeds lets the platform use a new or changed endpoint.
    validation_required: error ? !!connection.validation_required : false,
  });
}

/** Testing needs the deployment's validator; knowledge databases have their own. */
function requireValidator(state: DemoState, connection: StoredConnection) {
  const capability: CapabilityId =
    connection.resource_type === 'knowledge' ? 'knowledge_validation' : 'connection_validation';
  if (state.unavailable?.[capability]) fail(503, 'validation_unavailable');
}

const CAPABILITIES: CapabilityId[] = [
  'connection_validation',
  'knowledge_validation',
  'enterprise_gateway',
  'workspace_git',
  'durable_approvals',
  'model_inventory',
];

const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

function checkedFields(
  state: DemoState,
  spec: ProviderSpec,
  request: { display_name?: unknown; settings?: unknown; access?: unknown; initiatives?: unknown },
) {
  const settings = (request.settings ?? {}) as Record<string, string>;
  if (typeof request.display_name !== 'string' || !request.display_name.trim()) {
    fail(400, 'invalid_settings');
  }
  for (const setting of spec.settings) {
    const value = settings[setting.name];
    if (setting.required && !String(value ?? '').trim()) fail(400, 'invalid_settings');
    if (value && setting.kind === 'url' && !/^https:\/\/\S+$/.test(value)) {
      fail(400, 'invalid_settings');
    }
  }
  if (Object.keys(settings).some((name) => !spec.settings.some((item) => item.name === name))) {
    fail(400, 'invalid_settings');
  }
  if (!spec.access_modes.includes(request.access as never)) fail(400, 'invalid_access');
  const initiatives = request.initiatives;
  if (
    !Array.isArray(initiatives) ||
    initiatives.some((id) => !state.revisions[String(id)]) ||
    new Set(initiatives).size !== initiatives.length
  ) {
    fail(400, 'invalid_initiative');
  }
  return {
    display_name: (request.display_name as string).trim(),
    settings: { ...settings },
    access: request.access as ConnectionView['access'],
    initiatives: [...(initiatives as string[])],
  };
}

const currentProfile = (state: DemoState, initiativeId: string): InitiativeProfile => {
  const revisions = state.revisions[initiativeId] ?? fail(404, 'initiative_not_found');
  return revisions[revisions.length - 1].profile;
};

function slotsFor(profile: InitiativeProfile): AssignmentSlot[] {
  const { git: repositories, jira, servicenow } = profile.integrations;
  const slots: AssignmentSlot[] = [];
  if (repositories.enabled) {
    for (const repository of repositories.repositories) {
      slots.push({
        resource_type: 'git_repository',
        logical_resource_id: repository.id,
        label: `${repository.id} (${[repository.owner, repository.name].filter(Boolean).join('/')})`,
        write_allowed: profile.policies.git_write.enabled,
      });
    }
  }
  if (jira.enabled) {
    slots.push({
      resource_type: 'jira',
      logical_resource_id: 'jira',
      label: `Jira (${jira.projects.join(', ') || 'no projects'})`,
      write_allowed: profile.policies.jira_write.enabled,
    });
  }
  if (servicenow.enabled) {
    slots.push({
      resource_type: 'servicenow',
      logical_resource_id: 'servicenow',
      label: 'ServiceNow',
      write_allowed: profile.policies.servicenow_write.enabled,
    });
  }
  for (const source of profile.knowledge?.sources ?? []) {
    if (source.enabled === false) continue;
    slots.push({
      resource_type: 'knowledge',
      logical_resource_id: source.id,
      label: source.description ? `${source.id} (${source.description})` : source.id,
      write_allowed: false,
    });
  }
  return slots;
}

/** What the simulated provider lists for this connection: repositories belong to its owner. */
function targetsOf(connection: StoredConnection): ConnectionTarget[] {
  const items = TARGETS[connection.resource_type ?? 'servicenow'];
  if (connection.resource_type !== 'git_repository') return items;
  const { owner, group, workspace } = connection.settings;
  const account = owner ?? group ?? workspace ?? 'example-org';
  return items.map((item) => ({
    ...item,
    id: `${account}/${item.attributes.repository}`,
    name: `${account}/${item.attributes.repository}`,
    attributes: { ...item.attributes, owner: account },
  }));
}

/** The target must be one this connection lists: another connection's target is refused. */
function targetFor(connection: StoredConnection, target: unknown): AssignmentView['target'] {
  const value = (target ?? {}) as Record<string, unknown>;
  const resourceType = connection.resource_type;
  if (resourceType === 'git_repository') {
    const known = targetsOf(connection).some(
      (item) =>
        item.attributes.owner === value.owner && item.attributes.repository === value.repository,
    );
    if (!known) fail(400, 'invalid_target');
    return { owner: String(value.owner), repository: String(value.repository) };
  }
  if (resourceType === 'knowledge') {
    const known = targetsOf(connection).some((item) => item.attributes.table === value.table);
    const isolation = String(value.isolation);
    if (
      !known ||
      !['dedicated_instance', 'separate_location', 'filtered_shared_location'].includes(isolation)
    ) {
      fail(400, 'invalid_target');
    }
    return {
      table: String(value.table),
      namespace: value.namespace ? String(value.namespace) : null,
      isolation: isolation as NonNullable<AssignmentView['target']['isolation']>,
    };
  }
  return {};
}

export const connectionOperations: Record<string, PlatformHandler> = {
  'platform.access': ({ persona }) => ({ platform_admin: !!persona.platformAdmin }),

  'platform.status': ({ state, persona }, request): PlatformStatus => {
    const scope = authorize(persona, request);
    const items = state.connections.filter(
      (item) => scope.all || item.initiatives.includes(scope.initiativeId!),
    );
    const count = (test: (item: StoredConnection) => boolean) => items.filter(test).length;
    const unavailable = state.unavailable ?? {};
    return {
      configuration_store: 'seed',
      capabilities: CAPABILITIES.map((id) => ({
        id,
        available: !unavailable[id],
        detail_code: unavailable[id] ?? null,
      })),
      gateway_targets: ['Jira', 'ServiceNow', 'RemoteGit'].map((name) => ({
        name,
        configured: !unavailable.enterprise_gateway,
      })),
      connections: {
        total: items.length,
        enabled: count((item) => item.status === 'enabled'),
        disabled: count((item) => item.status !== 'enabled'),
        healthy: count((item) => item.health === 'healthy'),
        unhealthy: count((item) => item.health === 'unhealthy'),
        unknown: count((item) => item.health === 'unknown'),
        validation_required: count((item) => !!item.validation_required),
      },
    };
  },

  'connection.catalog': ({ persona }, request) => {
    authorize(persona, request);
    return { providers: CATALOG };
  },

  'connection.list': ({ state, persona }, request) => {
    const scope = authorize(persona, request);
    return {
      items: state.connections
        .filter((item) => scope.all || item.initiatives.includes(scope.initiativeId!))
        .map((item) => view(item, scope)),
    };
  },

  'connection.get': ({ state, persona }, request) => {
    const scope = authorize(persona, request);
    return view(find(state, scope, request.connection_id), scope);
  },

  'connection.create': (context, request) => {
    const { state, persona } = context;
    platformAdmin(persona);
    const scope = authorize(persona, {});
    const spec =
      CATALOG.find((item) => item.provider_id === request.provider_id) ??
      fail(400, 'invalid_provider');
    const id = String(request.connection_id ?? '');
    if (!KEBAB.test(id) || id.length > 80) fail(400, 'invalid_settings');
    if (state.connections.some((item) => item.connection_id === id)) {
      fail(409, 'connection_exists');
    }
    if (request.secret_ref !== secretName(spec, id)) fail(400, 'invalid_secret_ref');
    const connection: StoredConnection = {
      connection_id: id,
      provider_id: spec.provider_id,
      provider_label: spec.label,
      kind: spec.kind,
      resource_type: spec.resource_type,
      ...checkedFields(state, spec, request),
      secret_ref: request.secret_ref,
      status: 'enabled',
      // Creating reads no secret and contacts nobody: the first test does.
      health: 'unknown',
      validation_required: true,
      last_validated_at: null,
      last_error: null,
      secret_version: null,
      secret_rotated_at: null,
      revision: 1,
      created_at: now(),
      updated_at: now(),
      fault: null,
    };
    state.connections.push(connection);
    return view(connection, scope, auditPlatform(context, 'connection.created', 'connection', id));
  },

  'connection.update': (context, request) => {
    const { state, persona } = context;
    platformAdmin(persona);
    const scope = authorize(persona, {});
    const connection = find(state, scope, request.connection_id);
    if (connection.revision !== request.expected_revision) fail(409, 'stale_connection');
    const spec = CATALOG.find((item) => item.provider_id === connection.provider_id)!;
    const fields = checkedFields(state, spec, request);
    const uses = state.assignments.filter(
      (item) => item.connection_id === connection.connection_id && item.status === 'active',
    );
    if (
      uses.some((item) => !fields.initiatives.includes(item.initiative_id)) ||
      (fields.access === 'read_only' && uses.some((item) => item.access === 'read_write'))
    ) {
      fail(409, 'connection_in_use');
    }
    // Pointing the connection somewhere else means it has to prove itself again.
    const moved = JSON.stringify(fields.settings) !== JSON.stringify(connection.settings);
    Object.assign(connection, fields, { revision: connection.revision + 1, updated_at: now() });
    if (moved) Object.assign(connection, { validation_required: true, health: 'unknown' });
    return view(
      connection,
      scope,
      auditPlatform(context, 'connection.updated', 'connection', connection.connection_id),
    );
  },

  'connection.set_status': (context, request) => {
    const { state, persona } = context;
    platformAdmin(persona);
    const scope = authorize(persona, {});
    const connection = find(state, scope, request.connection_id);
    if (connection.revision !== request.expected_revision) fail(409, 'stale_connection');
    // Disabling is the stop switch: it is never refused because the connection is in use.
    Object.assign(connection, {
      status: request.enabled ? 'enabled' : 'disabled',
      revision: connection.revision + 1,
      updated_at: now(),
    });
    const action = request.enabled ? 'connection.enabled' : 'connection.disabled';
    return view(
      connection,
      scope,
      auditPlatform(context, action, 'connection', connection.connection_id),
    );
  },

  'connection.test': (context, request) => {
    const { state, persona } = context;
    const scope = authorize(persona, request);
    const connection = find(state, scope, request.connection_id);
    requireValidator(state, connection);
    validate(state, connection);
    auditPlatform(context, 'connection.validated', 'connection', connection.connection_id);
    return view(connection, scope);
  },

  'connection.rotate': (context, request) => {
    const { state, persona } = context;
    platformAdmin(persona);
    const scope = authorize(persona, {});
    const connection = find(state, scope, request.connection_id);
    requireValidator(state, connection);
    const secret = secretFor(state, connection.secret_ref);
    // The demo stands in for the administrator having stored a new, working credential.
    if (!secret.problem) {
      secret.version += 1;
      secret.rotated_at = now();
      connection.fault = null;
      Object.assign(connection, {
        secret_version: `demo-version-${String(secret.version).padStart(4, '0')}-${connection.connection_id}`,
        secret_rotated_at: secret.rotated_at,
      });
    }
    validate(state, connection);
    return view(
      connection,
      scope,
      auditPlatform(context, 'connection.rotated', 'connection', connection.connection_id),
    );
  },

  'connection.targets': ({ state, persona }, request) => {
    const scope = authorize(persona, request);
    const connection = find(state, scope, request.connection_id);
    if (connection.status !== 'enabled') fail(409, 'connection_disabled');
    requireValidator(state, connection);
    if (probe(state, connection)) fail(409, 'connection_test_failed');
    const query = String(request.query ?? '')
      .trim()
      .toLowerCase();
    return {
      items: targetsOf(connection).filter(
        (item) => !query || item.name.toLowerCase().includes(query),
      ),
      connection_id: connection.connection_id,
      connection_revision: connection.revision,
    };
  },

  'connection.assignments': ({ state, persona }, request) => {
    const { initiativeId } = authorize(persona, { initiative_id: request.initiative_id ?? '' });
    const profile = currentProfile(state, initiativeId!);
    const slots = slotsFor(profile);
    return {
      items: state.assignments
        .filter((item) => item.initiative_id === initiativeId)
        .map((item) => ({ ...item, audit_recorded: null })),
      slots,
      retrieval: slots.some((slot) => slot.resource_type === 'knowledge')
        ? {
            mode: 'hybrid',
            reranking: true,
            embedding_profile: 'titan-v2-1024',
            embedding_dimensions: 1024,
            candidates_per_leg: 50,
            rerank_candidates: 20,
          }
        : null,
    };
  },

  'connection.assign': ({ state, persona }, request) => {
    const scope = authorize(persona, { initiative_id: request.initiative_id ?? '' });
    const initiativeId = scope.initiativeId!;
    const profile = currentProfile(state, initiativeId);
    const connection =
      state.connections.find((item) => item.connection_id === request.connection_id) ??
      fail(404, 'connection_not_found');
    if (!connection.initiatives.includes(initiativeId)) fail(409, 'connection_not_assigned');
    const slot =
      slotsFor(profile).find(
        (item) =>
          item.resource_type === connection.resource_type &&
          item.logical_resource_id === request.logical_resource_id,
      ) ?? fail(409, 'unknown_resource');
    if (connection.status !== 'enabled') fail(409, 'connection_disabled');
    // The target was listed with one revision of the connection; it may point elsewhere now.
    if (
      request.connection_revision !== undefined &&
      request.connection_revision !== connection.revision
    ) {
      fail(409, 'stale_connection');
    }
    const expected = profile.integrations.git.provider;
    if (
      slot.resource_type === 'git_repository' &&
      expected &&
      expected !== connection.provider_id
    ) {
      fail(409, 'provider_mismatch');
    }
    if (request.access !== 'read_only' && request.access !== 'read_write') {
      fail(400, 'invalid_access');
    }
    if (request.access === 'read_write') {
      if (connection.access !== 'read_write') fail(409, 'connection_read_only');
      if (!slot.write_allowed) fail(409, 'write_policy_disabled');
    }
    const target = targetFor(connection, request.target);
    const sameSlot = (item: AssignmentView) =>
      item.initiative_id === initiativeId &&
      item.resource_type === slot.resource_type &&
      item.logical_resource_id === slot.logical_resource_id;
    if (slot.resource_type === 'knowledge') {
      const clash = state.assignments.some(
        (item) =>
          item.status === 'active' &&
          !sameSlot(item) &&
          item.resource_type === 'knowledge' &&
          item.connection_id === connection.connection_id &&
          item.target.table === target.table &&
          item.target.isolation !== target.isolation,
      );
      if (clash) fail(409, 'binding_isolation_conflict');
    }
    const existing = state.assignments.find(sameSlot);
    if ((existing?.revision ?? null) !== (request.expected_revision ?? null)) {
      fail(409, 'stale_assignment');
    }
    const next: AssignmentView = {
      initiative_id: initiativeId,
      resource_type: slot.resource_type,
      logical_resource_id: slot.logical_resource_id,
      connection_id: connection.connection_id,
      provider_id: connection.provider_id,
      access: request.access,
      status: 'active',
      target,
      revision: (existing?.revision ?? 0) + 1,
      updated_at: now(),
    };
    if (existing) Object.assign(existing, next);
    else state.assignments.push(next);
    const audited = !state.auditUnrecorded;
    if (audited) {
      record(
        state,
        persona,
        initiativeId,
        'connection.assigned',
        'resource_binding',
        `${slot.resource_type}:${slot.logical_resource_id}`,
      );
    }
    return { ...next, audit_recorded: audited };
  },

  'connection.unassign': ({ state, persona }, request) => {
    const { initiativeId } = authorize(persona, { initiative_id: request.initiative_id ?? '' });
    const existing =
      state.assignments.find(
        (item) =>
          item.initiative_id === initiativeId &&
          item.resource_type === request.resource_type &&
          item.logical_resource_id === request.logical_resource_id,
      ) ?? fail(409, 'unknown_resource');
    if (existing.revision !== request.expected_revision) fail(409, 'stale_assignment');
    Object.assign(existing, {
      status: 'disabled',
      revision: existing.revision + 1,
      updated_at: now(),
    });
    const audited = !state.auditUnrecorded;
    if (audited) {
      record(
        state,
        persona,
        initiativeId!,
        'connection.unassigned',
        'resource_binding',
        `${existing.resource_type}:${existing.logical_resource_id}`,
      );
    }
    return { ...existing, audit_recorded: audited };
  },

  'audit.platform': ({ state, persona }, request) => {
    platformAdmin(persona);
    const items = state.platformAudit.filter((event) =>
      request.day
        ? event.occurred_at.startsWith(request.day)
        : event.target_type === request.target_type && event.target_id === request.target_id,
    );
    return { items: items.slice(0, request.limit ?? 25), next_cursor: null };
  },
};

function change(apply: (state: DemoState) => void) {
  const state = load();
  apply(state);
  save(state);
}

/**
 * Scenario controls for tests, mirroring the full-stack server's `/__control` endpoints: what the
 * simulated Secrets Manager holds and how a provider answers.
 */
export const demoControl = {
  /**
   * `null` stores a new working version; a code makes reading the secret fail that way. `scope`
   * is what the stored document allows: `allowed_hosts: null` is a document without that field.
   */
  secret(
    name: string,
    problem: ValidationCode | null,
    scope: Pick<StoredSecret, 'allowed_hosts' | 'allowed_initiatives'> = {},
  ) {
    change((state) => {
      const secret = secretFor(state, name);
      Object.assign(secret, { problem, rotated_at: now() }, scope);
      if (!problem) secret.version += 1;
    });
  },
  /** A reason code makes the deployment report that capability as unavailable. */
  capability(id: CapabilityId, unavailable: string | null) {
    change((state) => {
      state.unavailable ??= {};
      if (unavailable) state.unavailable[id] = unavailable;
      else delete state.unavailable[id];
    });
  },
  provider(providerId: string, failure: ValidationCode | null) {
    change((state) => {
      if (failure) state.providerFailures[providerId] = failure;
      else delete state.providerFailures[providerId];
    });
  },
  auditRecording(recording: boolean) {
    change((state) => void (state.auditUnrecorded = !recording));
  },
};
