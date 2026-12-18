import { useQuery } from '@tanstack/react-query';
import { usePlatform } from '../../app/PlatformContext';
import { describeError } from '../../platform/errors';
import type { PlatformStatus } from '../../platform/types';
import { useInitiative } from '../shell/InitiativeLayout';
import { isForbidden, statusKey, useScope } from './data';

/** What each capability means for the people using this deployment: [available, unavailable]. */
const CAPABILITIES: Record<string, [string, string]> = {
  connection_validation: [
    'Connections to repository hosts, Jira and ServiceNow can be tested.',
    'Connections to repository hosts, Jira and ServiceNow cannot be tested in this deployment, so a new or changed connection cannot be put to use.',
  ],
  knowledge_validation: [
    'Knowledge database connections can be tested.',
    'Knowledge database connections cannot be tested in this deployment, so a new or changed one cannot be put to use.',
  ],
  enterprise_gateway: [
    'Agents can call Jira, ServiceNow and Git tools.',
    'Agents cannot call Jira, ServiceNow or Git tools in this deployment yet.',
  ],
  workspace_git: [
    'Workspaces can work with the assigned Git repositories.',
    'Workspaces cannot work with Git repositories in this deployment yet.',
  ],
  durable_approvals: [
    'Approvals are kept durably.',
    'Approvals are not kept durably in this deployment: one that is waiting can be lost when the platform restarts.',
  ],
  model_inventory: [
    'The models available to this deployment can be listed when registering one.',
    'The models available to this deployment cannot be listed; a model identifier has to be entered by hand.',
  ],
};

const STORES: Record<string, string> = {
  dynamodb: 'Configuration is kept in the durable configuration store.',
  seed: 'Configuration is read from the files this deployment was started with, not from a durable store.',
};

/** A mark beside the words. The words carry the meaning; the mark and colour only reinforce it. */
function Mark({ good }: { good: boolean }) {
  return (
    <span className={`mark ${good ? 'mark-good' : 'mark-bad'}`} aria-hidden="true">
      {good ? '✓' : '!'}
    </span>
  );
}

function Counts({ counts }: { counts: PlatformStatus['connections'] }) {
  const facts: [string, number][] = [
    ['Connections', counts.total],
    ['Enabled', counts.enabled],
    ['Disabled', counts.disabled],
    ['Healthy', counts.healthy],
    ['Unhealthy', counts.unhealthy],
    ['Not tested', counts.unknown],
    ['Need a test before use', counts.validation_required],
  ];
  return (
    <dl className="status-counts">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What this deployment can do and how its connections are doing, as the platform reports it. */
export function DeploymentStatus() {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const scope = useScope();
  const status = useQuery({
    queryKey: statusKey(initiativeId),
    queryFn: () => call('platform.status', scope),
  });
  // Someone without access is told so once, by the list below.
  if (isForbidden(status.error)) return null;

  return (
    <section aria-labelledby="deployment-status" className="deployment-status">
      <h2 id="deployment-status">Deployment status</h2>
      {status.isPending ? (
        <p className="state state-loading" role="status">
          Loading deployment status…
        </p>
      ) : null}
      {status.error ? (
        <div className="state state-error" role="alert">
          <p>The deployment status could not be read. {describeError(status.error)}</p>
          <button type="button" onClick={() => void status.refetch()}>
            Try again
          </button>
        </div>
      ) : null}
      {status.data ? (
        <>
          <Counts counts={status.data.connections} />
          <ul className="status-list">
            {status.data.capabilities.map((capability) => {
              const sentences = CAPABILITIES[capability.id];
              return (
                <li key={capability.id}>
                  <Mark good={capability.available} />
                  <span>
                    <strong>{capability.available ? 'Available' : 'Not available'}:</strong>{' '}
                    {sentences
                      ? sentences[capability.available ? 0 : 1]
                      : `The capability "${capability.id}".`}
                    {!capability.available && capability.detail_code ? (
                      <span className="meta">
                        {' '}
                        Reason reported: <code>{capability.detail_code}</code>
                      </span>
                    ) : null}
                    {capability.id === 'enterprise_gateway' &&
                    status.data.gateway_targets.length ? (
                      <span className="meta">
                        {' '}
                        Gateway targets:{' '}
                        {status.data.gateway_targets
                          .map(
                            (target) =>
                              `${target.name} ${target.configured ? 'configured' : 'not configured'}`,
                          )
                          .join(', ')}
                        .
                      </span>
                    ) : null}
                  </span>
                </li>
              );
            })}
            <li>
              <Mark good={status.data.configuration_store === 'dynamodb'} />
              <span>
                {STORES[status.data.configuration_store] ??
                  `Configuration store: ${status.data.configuration_store}.`}
              </span>
            </li>
          </ul>
        </>
      ) : null}
    </section>
  );
}
