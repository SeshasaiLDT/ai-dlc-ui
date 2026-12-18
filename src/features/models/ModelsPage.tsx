import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { usePlatform } from '../../app/PlatformContext';
import { Dialog } from '../../components/Dialog';
import { ErrorState, FixtureTag, Loading } from '../../components/states';
import { StatusBadge } from '../../components/StatusBadge';
import { AUDIT_UNRECORDED, describeError } from '../../platform/errors';
import type { ModelView } from '../../platform/types';
import { NoAccess } from '../admin/RequireAdmin';
import { AuditPanel, PlatformAuditRecords } from '../connections/AuditPanel';
import { hasCode, isForbidden, useScope } from '../connections/data';
import { useInitiative } from '../shell/InitiativeLayout';
import { InferencePolicy } from './InferencePolicy';
import { ModelDialog } from './ModelDialog';
import { AVAILABILITY, primaryRole, REASONING_LEVELS, roleLabel, TIERS } from './tiers';

export const modelsKey = (initiativeId: string) => [initiativeId, 'models'];

type Open = { kind: 'register' } | { kind: 'edit' | 'status'; model: ModelView } | null;

export function ModelsPage() {
  const { initiativeId, access } = useInitiative();
  const { call, runtime } = usePlatform();
  const client = useQueryClient();
  const scope = useScope();
  const models = useQuery({
    queryKey: modelsKey(initiativeId),
    queryFn: () => call('model.list', scope),
  });
  const [open, setOpen] = useState<Open>(null);
  const [saved, setSaved] = useState<{ text: string; audit_recorded?: boolean | null } | null>(
    null,
  );
  const done = (text: string, view: ModelView) => {
    setSaved({ text, audit_recorded: view.audit_recorded });
    setOpen(null);
    void client.invalidateQueries({ queryKey: modelsKey(initiativeId) });
  };
  const items = models.data?.items ?? [];
  const unplaced = items.filter((model) => !primaryRole(model));

  return (
    <>
      <div className="page-head">
        <h1>Models</h1>
        {access.platformAdmin && models.data ? (
          <button type="button" className="primary" onClick={() => setOpen({ kind: 'register' })}>
            Register deployment
          </button>
        ) : null}
      </div>
      {runtime.mode === 'demo' ? <FixtureTag /> : null}
      <p>
        A deployment is one model the platform may call. Each is registered for the roles it can
        serve; the platform picks an enabled deployment for the role a request needs.
      </p>
      {!access.platformAdmin ? (
        <p className="meta">
          Deployments are managed by a platform administrator. You can change this initiative&apos;s
          budgets and escalation rules below.
        </p>
      ) : null}
      <div role="status">
        {saved ? (
          <p className="notice">
            {saved.audit_recorded === false ? `${saved.text} ${AUDIT_UNRECORDED}` : saved.text}
          </p>
        ) : null}
      </div>

      <h2>Registered deployments</h2>
      {models.isPending ? <Loading label="Loading deployments…" /> : null}
      {isForbidden(models.error) ? (
        <NoAccess />
      ) : models.error ? (
        <ErrorState error={models.error} onRetry={() => void models.refetch()} />
      ) : null}
      {models.data
        ? [
            ...TIERS.map((tier) => ({
              ...tier,
              models: items.filter((model) => primaryRole(model) === tier.role),
            })),
            ...(unplaced.length
              ? [
                  {
                    role: 'none',
                    label: 'No role',
                    description: 'Registered, but not eligible for any role, so never chosen.',
                    models: unplaced,
                  },
                ]
              : []),
          ].map((tier) => (
            <section key={tier.role} aria-label={tier.label}>
              <h3>{tier.label}</h3>
              <p className="meta">{tier.description}</p>
              {tier.models.length ? (
                <ul className="cards models">
                  {tier.models.map((model) => (
                    <ModelCard
                      key={model.spec.deployment_id}
                      model={model}
                      onOpen={(kind) => {
                        setSaved(null);
                        setOpen({ kind, model });
                      }}
                    />
                  ))}
                </ul>
              ) : (
                <p>No deployment is registered for this role.</p>
              )}
            </section>
          ))
        : null}

      <h2>Budgets and escalation for this initiative</h2>
      <InferencePolicy />

      {models.data && (open?.kind === 'register' || open?.kind === 'edit') ? (
        <ModelDialog
          existing={open.kind === 'edit' ? open.model : null}
          options={models.data.options}
          onClose={() => setOpen(null)}
          onSaved={(view) =>
            done(
              open.kind === 'edit'
                ? 'Deployment saved.'
                : 'Deployment registered. It is disabled until you enable it.',
              view,
            )
          }
        />
      ) : null}
      {open?.kind === 'status' ? (
        <EnableDialog
          model={open.model}
          onClose={() => setOpen(null)}
          onSaved={(view) =>
            done(view.enabled ? 'Deployment enabled.' : 'Deployment disabled.', view)
          }
        />
      ) : null}
    </>
  );
}

const tokens = (value: number) => `${value.toLocaleString('en')} tokens`;

function ModelCard({
  model,
  onOpen,
}: {
  model: ModelView;
  onOpen: (kind: 'edit' | 'status') => void;
}) {
  const { access } = useInitiative();
  const { spec } = model;
  const id = spec.deployment_id;
  const [availability, tone] = AVAILABILITY[model.availability] ?? AVAILABILITY.unknown;
  const { pricing } = spec;
  const priced =
    pricing.input_cost_per_million_tokens !== null ||
    pricing.output_cost_per_million_tokens !== null;
  return (
    <li>
      <h4>{id}</h4>
      <p className="badges">
        <StatusBadge
          label={model.enabled ? 'Enabled' : 'Disabled'}
          tone={model.enabled ? 'good' : 'neutral'}
        />{' '}
        <StatusBadge label={availability} tone={tone} />
      </p>
      <dl className="facts compact">
        <dt>Model identifier</dt>
        <dd>
          <code>{spec.model_identifier}</code>
        </dd>
        <dt>Inference profile</dt>
        <dd>{spec.inference_profile_id ? <code>{spec.inference_profile_id}</code> : 'None'}</dd>
        <dt>Region</dt>
        <dd>
          {spec.region} · {spec.deployment_type.replaceAll('_', ' ')}
        </dd>
        <dt>Limits</dt>
        <dd>
          {tokens(spec.context.max_context_tokens)} of context,{' '}
          {tokens(spec.context.max_output_tokens)} of output
        </dd>
        <dt>Pricing per million tokens</dt>
        <dd>
          {priced
            ? `${pricing.input_cost_per_million_tokens ?? 'not set'} in, ${pricing.output_cost_per_million_tokens ?? 'not set'} out (${pricing.currency})`
            : 'Not set'}
        </dd>
        <dt>Capabilities</dt>
        <dd>
          {[
            `${REASONING_LEVELS[spec.capabilities.reasoning] ?? spec.capabilities.reasoning} reasoning`,
            spec.capabilities.tool_calling ? 'tool calling' : null,
            spec.capabilities.structured_output ? 'structured output' : null,
          ]
            .filter(Boolean)
            .join(', ')}
        </dd>
        <dt>Eligible roles</dt>
        <dd>{spec.governance.eligible_roles.map(roleLabel).join(', ') || 'None'}</dd>
        <dt>Data classifications</dt>
        <dd>{spec.governance.supported_classifications.join(', ') || 'None'}</dd>
      </dl>
      {access.platformAdmin ? (
        <>
          <div className="actions">
            <button type="button" onClick={() => onOpen('edit')}>
              Edit {id}
            </button>
            <button type="button" onClick={() => onOpen('status')}>
              {model.enabled ? 'Disable' : 'Enable'} {id}
            </button>
          </div>
          <AuditPanel label={`Audit history for ${id}`}>
            <PlatformAuditRecords targetType="model_deployment" targetId={id} />
          </AuditPanel>
        </>
      ) : null}
    </li>
  );
}

function EnableDialog({
  model,
  onClose,
  onSaved,
}: {
  model: ModelView;
  onClose: () => void;
  onSaved: (view: ModelView) => void;
}) {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const client = useQueryClient();
  const enable = !model.enabled;
  const id = model.spec.deployment_id;
  const change = useMutation({
    mutationFn: () =>
      call('model.set_enabled', {
        deployment_id: id,
        enabled: enable,
        expected_revision: model.revision,
      }),
    onSuccess: onSaved,
    onError: () => client.invalidateQueries({ queryKey: modelsKey(initiativeId) }),
  });
  const stale = hasCode(change.error, 'stale_model');
  return (
    <Dialog title={`${enable ? 'Enable' : 'Disable'} ${id}?`} onClose={onClose}>
      <p>
        {enable
          ? 'The platform may choose this deployment for the roles it is eligible for.'
          : 'The platform stops choosing this deployment. A role with no other enabled deployment cannot be served.'}
      </p>
      {change.error ? (
        <p className="state state-error" role="alert">
          {stale
            ? 'Someone else changed this deployment, so nothing was changed. The list has been reloaded: close this, check the deployment and try again.'
            : describeError(change.error)}
        </p>
      ) : null}
      <div className="actions">
        <button type="button" onClick={onClose}>
          {stale ? 'Close' : 'Cancel'}
        </button>
        <button
          type="button"
          className="primary"
          disabled={change.isPending || stale}
          onClick={() => change.mutate()}
        >
          {enable ? 'Enable deployment' : 'Disable deployment'}
        </button>
      </div>
    </Dialog>
  );
}
