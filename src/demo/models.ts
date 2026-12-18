/** Fixture for the model registry: seeded deployments, an inventory, and the platform's rules. */
import type {
  AvailableModel,
  ModelDeploymentSpec,
  ModelOptions,
  ModelRole,
  ModelView,
} from '../platform/types';
import { auditPlatform, type PlatformHandler } from './connections';
import { fail, grantFor, now } from './store';

export type StoredModel = Omit<ModelView, 'audit_recorded'>;

const OPTIONS: ModelOptions = {
  deployment_types: ['managed_service', 'private_endpoint', 'self_hosted'],
  classifications: ['public', 'internal', 'confidential', 'restricted'],
  roles: ['routing', 'standard_reasoning', 'deep_reasoning', 'independent_reviewer'],
  input_modalities: ['text', 'image', 'document', 'audio'],
  response_capabilities: ['streaming', 'citations'],
  performance_classes: ['lowest', 'balanced', 'relaxed'],
};

const seededAt = '2026-12-01T08:45:00.000Z';

function seedModel(
  id: string,
  model: string,
  family: string,
  roles: ModelRole[],
  reasoning: number,
  price: [string, string],
  limits: [number, number],
  performance: string,
): StoredModel {
  return {
    spec: {
      deployment_id: id,
      provider_id: 'bedrock',
      model_identifier: `anthropic.${model}-v1:0`,
      inference_profile_id: `us.anthropic.${model}-v1:0`,
      model_family: family,
      region: 'us-east-1',
      deployment_type: 'managed_service',
      capabilities: {
        structured_output: true,
        tool_calling: true,
        reasoning,
        input_modalities: ['text'],
        response_capabilities: [],
      },
      context: {
        max_context_tokens: limits[0],
        max_output_tokens: limits[1],
        reserved_tool_schema_tokens: 0,
        reserved_protocol_tokens: 0,
      },
      latency: { typical_latency_ms: null, performance_class: performance },
      pricing: {
        input_cost_per_million_tokens: price[0],
        output_cost_per_million_tokens: price[1],
        currency: 'USD',
        effective_date: null,
        cache_read_cost_per_million_tokens: null,
        cache_write_cost_per_million_tokens: null,
      },
      governance: { supported_classifications: ['public', 'internal'], eligible_roles: roles },
    },
    enabled: true,
    availability: 'available',
    revision: 1,
    updated_at: seededAt,
  };
}

/** Fictional identifiers and prices, for the demo only. */
export function seedModels(): StoredModel[] {
  return [
    seedModel(
      'haiku-primary',
      'claude-haiku-demo',
      'claude-haiku',
      ['routing'],
      0,
      ['1.00', '5.00'],
      [200_000, 8_192],
      'lowest',
    ),
    seedModel(
      'sonnet-primary',
      'claude-sonnet-demo',
      'claude-sonnet',
      ['standard_reasoning'],
      2,
      ['3.00', '15.00'],
      [200_000, 16_384],
      'balanced',
    ),
    seedModel(
      'opus-primary',
      'claude-opus-demo',
      'claude-opus',
      ['deep_reasoning'],
      3,
      ['15.00', '75.00'],
      [200_000, 32_000],
      'relaxed',
    ),
    seedModel(
      'reviewer-primary',
      'claude-sonnet-review-demo',
      'claude-sonnet',
      ['independent_reviewer'],
      2,
      ['3.00', '15.00'],
      [200_000, 16_384],
      'balanced',
    ),
  ];
}

const INVENTORY: AvailableModel[] = [
  ['claude-haiku-demo', 'Claude Haiku (demo)'],
  ['claude-sonnet-demo', 'Claude Sonnet (demo)'],
  ['claude-sonnet-review-demo', 'Claude Sonnet review (demo)'],
  ['claude-opus-demo', 'Claude Opus (demo)'],
].flatMap(([model, name]): AvailableModel[] => [
  {
    model_identifier: `anthropic.${model}-v1:0`,
    name,
    provider: 'Anthropic',
    kind: 'foundation_model',
    region: 'us-east-1',
    input_modalities: ['text', 'image'],
    active: true,
  },
  {
    model_identifier: `us.anthropic.${model}-v1:0`,
    name: `US ${name}`,
    provider: 'Anthropic',
    kind: 'inference_profile',
    region: 'us-east-1',
    input_modalities: ['text', 'image'],
    active: true,
  },
]);

const IDENTIFIER = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const money = (value: unknown) => value === null || /^\d+(\.\d{1,6})?$/.test(String(value));

function checked(spec: ModelDeploymentSpec): ModelDeploymentSpec {
  const ok =
    spec &&
    IDENTIFIER.test(spec.deployment_id ?? '') &&
    !!spec.provider_id?.trim() &&
    !!spec.model_identifier?.trim() &&
    !!spec.region?.trim() &&
    OPTIONS.deployment_types.includes(spec.deployment_type) &&
    spec.capabilities.reasoning >= 0 &&
    spec.capabilities.reasoning <= 3 &&
    spec.context.max_context_tokens > 0 &&
    spec.context.max_output_tokens > 0 &&
    spec.context.max_output_tokens < spec.context.max_context_tokens &&
    spec.capabilities.input_modalities.length > 0 &&
    spec.governance.eligible_roles.length > 0 &&
    spec.governance.supported_classifications.length > 0 &&
    money(spec.pricing.input_cost_per_million_tokens) &&
    money(spec.pricing.output_cost_per_million_tokens) &&
    spec.governance.eligible_roles.every((role) => OPTIONS.roles.includes(role)) &&
    spec.governance.supported_classifications.every((item) =>
      OPTIONS.classifications.includes(item),
    );
  return ok ? spec : fail(400, 'invalid_model');
}

export const modelOperations: Record<string, PlatformHandler> = {
  'model.list': ({ state, persona }, request) => {
    if (!persona.platformAdmin) {
      if (request.initiative_id === undefined) fail(403, 'authorization_failed');
      if (!grantFor(persona, request.initiative_id).policyAdmin) fail(403, 'authorization_failed');
    }
    return {
      items: state.models.map((item) => ({ ...item, audit_recorded: null })),
      options: OPTIONS,
    };
  },

  'model.available': ({ persona }) => {
    if (!persona.platformAdmin) fail(403, 'authorization_failed');
    return { available: true, items: INVENTORY };
  },

  'model.register': (context, request) => {
    const { state, persona } = context;
    if (!persona.platformAdmin) fail(403, 'authorization_failed');
    const spec = checked(request.spec);
    if (state.models.some((item) => item.spec.deployment_id === spec.deployment_id)) {
      fail(409, 'model_exists');
    }
    const model: StoredModel = {
      spec,
      enabled: false,
      availability: 'unknown',
      revision: 1,
      updated_at: now(),
    };
    state.models.push(model);
    return {
      ...model,
      audit_recorded: auditPlatform(
        context,
        'model.registered',
        'model_deployment',
        spec.deployment_id,
      ),
    };
  },

  'model.update': (context, request) => {
    const { state, persona } = context;
    if (!persona.platformAdmin) fail(403, 'authorization_failed');
    const model =
      state.models.find((item) => item.spec.deployment_id === request.spec?.deployment_id) ??
      fail(404, 'model_not_found');
    if (model.revision !== request.expected_revision) fail(409, 'stale_model');
    Object.assign(model, {
      spec: checked(request.spec),
      revision: model.revision + 1,
      updated_at: now(),
    });
    return {
      ...model,
      audit_recorded: auditPlatform(
        context,
        'model.updated',
        'model_deployment',
        model.spec.deployment_id,
      ),
    };
  },

  'model.set_enabled': (context, request) => {
    const { state, persona } = context;
    if (!persona.platformAdmin) fail(403, 'authorization_failed');
    const model =
      state.models.find((item) => item.spec.deployment_id === request.deployment_id) ??
      fail(404, 'model_not_found');
    if (model.revision !== request.expected_revision) fail(409, 'stale_model');
    Object.assign(model, {
      enabled: !!request.enabled,
      revision: model.revision + 1,
      updated_at: now(),
    });
    return {
      ...model,
      audit_recorded: auditPlatform(
        context,
        request.enabled ? 'model.enabled' : 'model.disabled',
        'model_deployment',
        model.spec.deployment_id,
      ),
    };
  },
};
