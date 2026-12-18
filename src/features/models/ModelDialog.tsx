import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useRef, useState, type FormEvent } from 'react';
import { usePlatform } from '../../app/PlatformContext';
import { Dialog } from '../../components/Dialog';
import { describeError } from '../../platform/errors';
import type {
  AvailableModel,
  ModelDeploymentSpec,
  ModelOptions,
  ModelRole,
  ModelView,
} from '../../platform/types';
import { hasCode } from '../connections/data';
import { PRESETS, REASONING_LEVELS, roleLabel } from './tiers';

const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** The form holds numbers and amounts as typed; they become a spec only when saved. */
interface Form {
  deployment_id: string;
  provider_id: string;
  model_identifier: string;
  inference_profile_id: string;
  model_family: string;
  region: string;
  deployment_type: string;
  structured_output: boolean;
  tool_calling: boolean;
  reasoning: number;
  input_modalities: string[];
  response_capabilities: string[];
  max_context_tokens: string;
  max_output_tokens: string;
  performance_class: string;
  input_cost: string;
  output_cost: string;
  currency: string;
  classifications: string[];
  roles: ModelRole[];
}

const blank = (options: ModelOptions): ModelDeploymentSpec => ({
  deployment_id: '',
  provider_id: 'bedrock',
  model_identifier: '',
  inference_profile_id: null,
  model_family: null,
  region: '',
  deployment_type: options.deployment_types[0] ?? 'managed_service',
  capabilities: {
    structured_output: false,
    tool_calling: false,
    reasoning: 0,
    input_modalities: options.input_modalities.includes('text') ? ['text'] : [],
    response_capabilities: [],
  },
  context: {
    max_context_tokens: 200_000,
    max_output_tokens: 8_192,
    reserved_tool_schema_tokens: 0,
    reserved_protocol_tokens: 0,
  },
  latency: {
    typical_latency_ms: null,
    performance_class: options.performance_classes.includes('balanced')
      ? 'balanced'
      : (options.performance_classes[0] ?? 'balanced'),
  },
  pricing: {
    input_cost_per_million_tokens: null,
    output_cost_per_million_tokens: null,
    currency: 'USD',
    effective_date: null,
    cache_read_cost_per_million_tokens: null,
    cache_write_cost_per_million_tokens: null,
  },
  governance: { supported_classifications: [], eligible_roles: [] },
});

const toForm = (spec: ModelDeploymentSpec): Form => ({
  deployment_id: spec.deployment_id,
  provider_id: spec.provider_id,
  model_identifier: spec.model_identifier,
  inference_profile_id: spec.inference_profile_id ?? '',
  model_family: spec.model_family ?? '',
  region: spec.region,
  deployment_type: spec.deployment_type,
  structured_output: spec.capabilities.structured_output,
  tool_calling: spec.capabilities.tool_calling,
  reasoning: spec.capabilities.reasoning,
  input_modalities: spec.capabilities.input_modalities,
  response_capabilities: spec.capabilities.response_capabilities,
  max_context_tokens: String(spec.context.max_context_tokens),
  max_output_tokens: String(spec.context.max_output_tokens),
  performance_class: spec.latency.performance_class,
  input_cost: spec.pricing.input_cost_per_million_tokens ?? '',
  output_cost: spec.pricing.output_cost_per_million_tokens ?? '',
  currency: spec.pricing.currency,
  classifications: spec.governance.supported_classifications,
  roles: spec.governance.eligible_roles,
});

/** Everything the form does not edit is carried over from the spec it started from. */
const toSpec = (form: Form, from: ModelDeploymentSpec): ModelDeploymentSpec => ({
  ...from,
  deployment_id: form.deployment_id.trim(),
  provider_id: form.provider_id.trim(),
  model_identifier: form.model_identifier.trim(),
  inference_profile_id: form.inference_profile_id.trim() || null,
  model_family: form.model_family.trim() || null,
  region: form.region.trim(),
  deployment_type: form.deployment_type,
  capabilities: {
    ...from.capabilities,
    structured_output: form.structured_output,
    tool_calling: form.tool_calling,
    reasoning: form.reasoning,
    input_modalities: form.input_modalities,
    response_capabilities: form.response_capabilities,
  },
  context: {
    ...from.context,
    max_context_tokens: Number(form.max_context_tokens),
    max_output_tokens: Number(form.max_output_tokens),
  },
  latency: { ...from.latency, performance_class: form.performance_class },
  pricing: {
    ...from.pricing,
    input_cost_per_million_tokens: form.input_cost.trim() || null,
    output_cost_per_million_tokens: form.output_cost.trim() || null,
    currency: form.currency.trim().toUpperCase(),
  },
  governance: { supported_classifications: form.classifications, eligible_roles: form.roles },
});

/** One box per option; an option the spec holds but the platform no longer lists is kept. */
function Checks<T extends string>({
  legend,
  options,
  value,
  label = (option) => option.replaceAll('_', ' '),
  onChange,
}: {
  legend: string;
  options: readonly T[];
  value: T[];
  label?: (option: T) => string;
  onChange: (next: T[]) => void;
}) {
  const all = [...options, ...value.filter((item) => !options.includes(item))];
  if (!all.length) return null;
  return (
    <fieldset>
      <legend>{legend}</legend>
      {all.map((option) => (
        <label className="check" key={option}>
          <input
            type="checkbox"
            checked={value.includes(option)}
            onChange={(event) =>
              onChange(
                event.target.checked ? [...value, option] : value.filter((item) => item !== option),
              )
            }
          />
          {label(option)}
        </label>
      ))}
    </fieldset>
  );
}

/** The models this deployment's account can call, to fill in identifiers without typing them. */
function Inventory({ onPick }: { onPick: (model: AvailableModel) => void }) {
  const { call } = usePlatform();
  const id = useId();
  const [search, setSearch] = useState('');
  const inventory = useQuery({
    queryKey: ['model-inventory'],
    queryFn: () => call('model.available', {}),
    staleTime: 300_000,
  });
  const needle = search.trim().toLowerCase();
  const shown = (inventory.data?.items ?? []).filter(
    (item) =>
      !needle ||
      item.name.toLowerCase().includes(needle) ||
      item.model_identifier.toLowerCase().includes(needle) ||
      item.provider.toLowerCase().includes(needle),
  );
  const unavailable =
    inventory.data?.available === false || hasCode(inventory.error, 'model_inventory_unavailable');
  return (
    <fieldset>
      <legend>Available models</legend>
      {inventory.isPending ? (
        <p className="meta" role="status">
          Loading available models…
        </p>
      ) : unavailable ? (
        <p className="notice">
          The platform cannot list the models available to this deployment, usually because it is
          not allowed to read the provider&apos;s inventory. Type the model identifier and inference
          profile below instead.
        </p>
      ) : inventory.error ? (
        <p className="state state-error" role="alert">
          {describeError(inventory.error)} You can still type the identifiers below.
        </p>
      ) : (
        <>
          <label htmlFor={id}>Search available models</label>
          <input
            id={id}
            type="search"
            value={search}
            autoComplete="off"
            onChange={(event) => setSearch(event.target.value)}
          />
          <p className="meta" role="status">
            {shown.length} of {inventory.data.items.length} shown. Choosing one fills in the fields
            below.
          </p>
          <ul className="rows choice-list">
            {shown.map((item) => (
              <li key={`${item.kind}:${item.model_identifier}`}>
                <span>
                  {item.name}
                  <br />
                  <code>{item.model_identifier}</code>
                  <span className="meta">
                    {' '}
                    · {item.kind === 'inference_profile' ? 'Inference profile' : 'Model'} ·{' '}
                    {item.region}
                    {item.active ? '' : ' · not active'}
                  </span>
                </span>
                <button type="button" onClick={() => onPick(item)}>
                  Use {item.name}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </fieldset>
  );
}

export function ModelDialog({
  existing,
  options,
  onClose,
  onSaved,
}: {
  /** The deployment being changed, or `null` to register one. */
  existing: ModelView | null;
  options: ModelOptions;
  onClose: () => void;
  onSaved: (view: ModelView) => void;
}) {
  const { call } = usePlatform();
  const ids = useId();
  const [base, setBase] = useState(existing);
  const [form, setForm] = useState<Form>(() => toForm(existing?.spec ?? blank(options)));
  const [preset, setPreset] = useState('');
  const [reloadFailed, setReloadFailed] = useState(false);
  const locked = useRef(false);
  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }));
  const idValid = KEBAB.test(form.deployment_id);

  const save = useMutation({
    mutationFn: () => {
      const spec = toSpec(form, base?.spec ?? blank(options));
      return base
        ? call('model.update', { spec, expected_revision: base.revision })
        : call('model.register', { spec });
    },
    onSuccess: onSaved,
    onSettled: () => {
      locked.current = false;
    },
  });
  const stale = hasCode(save.error, 'stale_model');
  // What the platform requires of every deployment, said before it has to refuse.
  const problem = !form.roles.length
    ? 'Choose at least one eligible role.'
    : !form.classifications.length
      ? 'Choose at least one data classification this deployment may handle.'
      : !form.input_modalities.length
        ? 'Choose at least one input type.'
        : !(Number(form.max_output_tokens) < Number(form.max_context_tokens))
          ? 'The output limit must be smaller than the context limit.'
          : null;
  const [attempted, setAttempted] = useState(false);
  const loadLatest = async () => {
    try {
      const latest = (await call('model.list', {})).items.find(
        (item) => item.spec.deployment_id === base!.spec.deployment_id,
      );
      if (!latest) throw new Error('gone');
      setBase(latest);
      setForm(toForm(latest.spec));
      setReloadFailed(false);
      save.reset();
    } catch {
      setReloadFailed(true);
    }
  };

  const text = (
    key: 'provider_id' | 'model_identifier' | 'inference_profile_id' | 'model_family' | 'region',
    label: string,
    required = false,
  ) => (
    <>
      <label htmlFor={`${ids}-${key}`}>{label}</label>
      <input
        id={`${ids}-${key}`}
        value={form[key]}
        required={required}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => set({ [key]: event.target.value })}
      />
    </>
  );
  const choose = (key: 'deployment_type' | 'performance_class', label: string, list: string[]) => {
    const all = list.includes(form[key]) ? list : [form[key], ...list];
    return (
      <>
        <label htmlFor={`${ids}-${key}`}>{label}</label>
        <select
          id={`${ids}-${key}`}
          value={form[key]}
          onChange={(event) => set({ [key]: event.target.value })}
        >
          {all.map((item) => (
            <option key={item} value={item}>
              {item.replaceAll('_', ' ')}
            </option>
          ))}
        </select>
      </>
    );
  };
  const amount = (key: 'input_cost' | 'output_cost', label: string) => (
    <>
      <label htmlFor={`${ids}-${key}`}>{label}</label>
      <input
        id={`${ids}-${key}`}
        value={form[key]}
        inputMode="decimal"
        pattern="\d+(\.\d{1,6})?"
        title="A number such as 3.00"
        autoComplete="off"
        onChange={(event) => set({ [key]: event.target.value })}
      />
    </>
  );
  const count = (key: 'max_context_tokens' | 'max_output_tokens', label: string) => (
    <>
      <label htmlFor={`${ids}-${key}`}>{label}</label>
      <input
        id={`${ids}-${key}`}
        type="number"
        min={1}
        step={1}
        required
        value={form[key]}
        onChange={(event) => set({ [key]: event.target.value })}
      />
    </>
  );

  return (
    <Dialog
      title={base ? `Edit ${base.spec.deployment_id}` : 'Register deployment'}
      onClose={onClose}
    >
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          setAttempted(true);
          if (locked.current || stale || problem || (!base && !idValid)) return;
          locked.current = true;
          save.mutate();
        }}
      >
        <label htmlFor={`${ids}-preset`}>Start from</label>
        <select
          id={`${ids}-preset`}
          value={preset}
          aria-describedby={`${ids}-preset-help`}
          onChange={(event) => {
            setPreset(event.target.value);
            const chosen = PRESETS.find((item) => item.id === event.target.value);
            if (!chosen) return;
            set({
              roles: chosen.roles,
              reasoning: chosen.reasoning,
              tool_calling: chosen.tool_calling,
              structured_output: chosen.structured_output,
              ...(chosen.family ? { model_family: chosen.family } : {}),
              ...(options.performance_classes.includes(chosen.performance)
                ? { performance_class: chosen.performance }
                : {}),
            });
          }}
        >
          <option value="">Custom</option>
          {PRESETS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
        <p className="meta" id={`${ids}-preset-help`}>
          A starting point sets the roles and capabilities. You still choose the model.
        </p>

        {base ? (
          <dl className="facts compact">
            <dt>Deployment ID</dt>
            <dd>
              <code>{base.spec.deployment_id}</code> (cannot be changed)
            </dd>
          </dl>
        ) : (
          <>
            <label htmlFor={`${ids}-id`}>Deployment ID</label>
            <input
              id={`${ids}-id`}
              value={form.deployment_id}
              required
              maxLength={80}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={!!form.deployment_id && !idValid}
              aria-describedby={`${ids}-id-help`}
              onChange={(event) => set({ deployment_id: event.target.value })}
            />
            <p
              className={form.deployment_id && !idValid ? 'meta field-error' : 'meta'}
              id={`${ids}-id-help`}
            >
              Starts with a letter; lowercase letters, numbers and single hyphens, for example
              sonnet-primary. It cannot be changed later.
            </p>
          </>
        )}

        <Inventory
          onPick={(item) =>
            set(
              item.kind === 'inference_profile'
                ? { inference_profile_id: item.model_identifier, region: item.region }
                : { model_identifier: item.model_identifier, region: item.region },
            )
          }
        />

        <fieldset>
          <legend>Model</legend>
          {text('model_identifier', 'Model identifier', true)}
          {text('inference_profile_id', 'Inference profile ID (optional)')}
          {text('provider_id', 'Provider', true)}
          {text('model_family', 'Model family (optional)')}
          {text('region', 'Region', true)}
          {choose('deployment_type', 'Deployment type', options.deployment_types)}
        </fieldset>

        <Checks
          legend="Eligible roles"
          options={options.roles as ModelRole[]}
          value={form.roles}
          label={roleLabel}
          onChange={(roles) => set({ roles })}
        />

        <fieldset>
          <legend>Capabilities</legend>
          <label className="check">
            <input
              type="checkbox"
              checked={form.structured_output}
              onChange={(event) => set({ structured_output: event.target.checked })}
            />
            Structured output
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={form.tool_calling}
              onChange={(event) => set({ tool_calling: event.target.checked })}
            />
            Tool calling
          </label>
          <label htmlFor={`${ids}-reasoning`}>Reasoning level</label>
          <select
            id={`${ids}-reasoning`}
            value={form.reasoning}
            onChange={(event) => set({ reasoning: Number(event.target.value) })}
          >
            {REASONING_LEVELS.map((label, level) => (
              <option key={label} value={level}>
                {level}: {label}
              </option>
            ))}
          </select>
        </fieldset>
        <Checks
          legend="Input types"
          options={options.input_modalities}
          value={form.input_modalities}
          onChange={(input_modalities) => set({ input_modalities })}
        />
        <Checks
          legend="Response features"
          options={options.response_capabilities}
          value={form.response_capabilities}
          onChange={(response_capabilities) => set({ response_capabilities })}
        />
        <Checks
          legend="Data classifications it may handle"
          options={options.classifications}
          value={form.classifications}
          onChange={(classifications) => set({ classifications })}
        />

        <fieldset>
          <legend>Limits</legend>
          {count('max_context_tokens', 'Context limit (tokens)')}
          {count('max_output_tokens', 'Output limit (tokens)')}
          {choose('performance_class', 'Latency preference', options.performance_classes)}
        </fieldset>

        <fieldset>
          <legend>Pricing per million tokens</legend>
          {amount('input_cost', 'Input cost (optional)')}
          {amount('output_cost', 'Output cost (optional)')}
          <label htmlFor={`${ids}-currency`}>Currency</label>
          <input
            id={`${ids}-currency`}
            value={form.currency}
            required
            maxLength={3}
            pattern="[A-Za-z]{3}"
            title="A three-letter currency code such as USD"
            onChange={(event) => set({ currency: event.target.value })}
          />
        </fieldset>

        {attempted && problem ? (
          <p className="state state-error" role="alert">
            {problem}
          </p>
        ) : null}
        {save.error ? (
          <div className="state state-error" role="alert">
            <p>
              {stale
                ? 'Someone else changed this deployment while you were editing. Your changes were not saved and are still shown here.'
                : describeError(save.error)}
            </p>
            {stale ? (
              <button type="button" onClick={() => void loadLatest()}>
                Discard my changes and load the latest
              </button>
            ) : null}
            {stale && reloadFailed ? <p>Reloading failed. Try again.</p> : null}
          </div>
        ) : null}
        <div className="actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={save.isPending || stale}>
            {save.isPending ? 'Saving…' : base ? 'Save deployment' : 'Register deployment'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
