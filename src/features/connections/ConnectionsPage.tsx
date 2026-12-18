import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { formatRelative, formatTime } from '../../app/format';
import { usePlatform } from '../../app/PlatformContext';
import { Dialog } from '../../components/Dialog';
import { EmptyState, ErrorState, FixtureTag, Loading } from '../../components/states';
import { StatusBadge } from '../../components/StatusBadge';
import { AUDIT_UNRECORDED, describeError, describeValidation } from '../../platform/errors';
import type { ConnectionView } from '../../platform/types';
import { NoAccess } from '../admin/RequireAdmin';
import { useInitiative } from '../shell/InitiativeLayout';
import { Assignments } from './Assignments';
import { AuditPanel, PlatformAuditRecords } from './AuditPanel';
import { ConnectionDialog } from './ConnectionDialog';
import { DeploymentStatus } from './DeploymentStatus';
import {
  ACCESS_LABELS,
  connectionsKey,
  HEALTH,
  hasCode,
  isForbidden,
  shortVersion,
  statusKey,
  useCatalog,
  useConnections,
  useInitiativeChoices,
  useScope,
} from './data';

type Open =
  { kind: 'create' } | { kind: 'edit' | 'status' | 'rotate'; connection: ConnectionView } | null;

export interface Saved {
  text: string;
  /** The platform's own answer about its audit record. */
  audit_recorded?: boolean | null;
}

export function ConnectionsPage() {
  const { initiativeId, access } = useInitiative();
  const { runtime } = usePlatform();
  const client = useQueryClient();
  const connections = useConnections();
  // Read ahead so the dialog opens on its form, with focus in the first field.
  useCatalog(access.platformAdmin);
  const [open, setOpen] = useState<Open>(null);
  const [saved, setSaved] = useState<Saved | null>(null);

  /** The platform's answer replaces what the list shows, then the list is read again. */
  const adopt = (view: ConnectionView) => {
    client.setQueryData<ConnectionView[]>(connectionsKey(initiativeId), (items) =>
      items?.some((item) => item.connection_id === view.connection_id)
        ? items.map((item) => (item.connection_id === view.connection_id ? view : item))
        : [...(items ?? []), view],
    );
    void client.invalidateQueries({ queryKey: connectionsKey(initiativeId) });
    void client.invalidateQueries({ queryKey: statusKey(initiativeId) });
  };
  const done = (text: string, view: ConnectionView) => {
    adopt(view);
    setSaved({ text, audit_recorded: view.audit_recorded });
    setOpen(null);
  };

  return (
    <>
      <div className="page-head">
        <h1>Connections</h1>
        {access.platformAdmin ? (
          <button type="button" className="primary" onClick={() => setOpen({ kind: 'create' })}>
            Add connection
          </button>
        ) : null}
      </div>
      {runtime.mode === 'demo' ? <FixtureTag /> : null}
      <p>
        A connection lets the platform reach a repository host, Jira, ServiceNow or a knowledge
        database. Credentials are stored in AWS Secrets Manager and are never entered in this
        console: a connection only names the secret to use.
      </p>
      {!access.platformAdmin ? (
        <p className="meta">
          You can test these connections and choose which of them this initiative uses. Adding and
          changing connections is done by a platform administrator.
        </p>
      ) : null}
      <div role="status">
        {saved ? (
          <p className="notice">
            {saved.audit_recorded === false ? `${saved.text} ${AUDIT_UNRECORDED}` : saved.text}
          </p>
        ) : null}
      </div>

      <DeploymentStatus />

      <h2>Available connections</h2>
      {connections.isPending ? <Loading label="Loading connections…" /> : null}
      {isForbidden(connections.error) ? (
        <NoAccess />
      ) : connections.error ? (
        <ErrorState error={connections.error} onRetry={() => void connections.refetch()} />
      ) : null}
      {connections.data && !connections.data.length ? (
        <EmptyState title="No connections yet">
          <p>
            {access.platformAdmin
              ? 'Add a connection, then assign it to this initiative below.'
              : 'A platform administrator has not made any connection available to this initiative.'}
          </p>
        </EmptyState>
      ) : null}
      {connections.data?.length ? (
        <ul className="cards connections">
          {connections.data.map((connection) => (
            <ConnectionCard
              key={connection.connection_id}
              connection={connection}
              adopt={adopt}
              onOpen={(kind) => {
                setSaved(null);
                setOpen({ kind, connection });
              }}
            />
          ))}
        </ul>
      ) : null}

      <Assignments connections={connections.data ?? []} onSaved={setSaved} />

      {open?.kind === 'create' || open?.kind === 'edit' ? (
        <ConnectionDialog
          existing={open.kind === 'edit' ? open.connection : null}
          onClose={() => setOpen(null)}
          onSaved={(view) =>
            done(open.kind === 'edit' ? 'Connection saved.' : 'Connection added.', view)
          }
        />
      ) : null}
      {open?.kind === 'status' ? (
        <StatusDialog
          connection={open.connection}
          onClose={() => setOpen(null)}
          onSaved={(view) =>
            done(view.status === 'enabled' ? 'Connection enabled.' : 'Connection disabled.', view)
          }
        />
      ) : null}
      {open?.kind === 'rotate' ? (
        <RotateDialog connection={open.connection} adopt={adopt} onClose={() => setOpen(null)} />
      ) : null}
    </>
  );
}

function ValidatedAt({ value }: { value: string | null }) {
  if (!value) return <>Never</>;
  return (
    <time dateTime={value} title={formatTime(value)}>
      {formatRelative(value)}
    </time>
  );
}

function ConnectionCard({
  connection,
  adopt,
  onOpen,
}: {
  connection: ConnectionView;
  adopt: (view: ConnectionView) => void;
  onOpen: (kind: 'edit' | 'status' | 'rotate') => void;
}) {
  const { initiativeId, access } = useInitiative();
  const { call } = usePlatform();
  const client = useQueryClient();
  const scope = useScope();
  const initiatives = useInitiativeChoices();
  const test = useMutation({
    mutationFn: () =>
      call('connection.test', { connection_id: connection.connection_id, ...scope }),
    onSuccess: adopt,
    // A refused test may mean what is shown is out of date.
    onError: () => client.invalidateQueries({ queryKey: connectionsKey(initiativeId) }),
  });
  const untested = connection.validation_required === true;
  const name = connection.display_name;
  const [health, tone] = HEALTH[connection.health] ?? HEALTH.unknown;
  const enabled = connection.status === 'enabled';
  const initiativeName = (id: string) =>
    initiatives.data?.find((item) => item.initiative_id === id)?.name ?? id;
  const problem = describeValidation(connection.last_error);

  return (
    <li>
      <h3>{name}</h3>
      <p className="badges">
        <StatusBadge label={health} tone={tone} />{' '}
        <StatusBadge label={enabled ? 'Enabled' : 'Disabled'} tone={enabled ? 'good' : 'neutral'} />
        {untested ? (
          <>
            {' '}
            <StatusBadge label="Test required" tone="warn" />
          </>
        ) : null}
      </p>
      {untested ? (
        <p className="notice" data-testid={`untested-${connection.connection_id}`}>
          This connection is new or its address was changed. The platform will not use it until a
          test succeeds.
        </p>
      ) : null}
      <dl className="facts compact">
        <dt>Provider</dt>
        <dd>{connection.provider_label}</dd>
        <dt>Connection ID</dt>
        <dd>
          <code>{connection.connection_id}</code>
        </dd>
        <dt>Access</dt>
        <dd>{ACCESS_LABELS[connection.access] ?? connection.access}</dd>
        <dt>Last validated</dt>
        <dd>
          <ValidatedAt value={connection.last_validated_at} />
        </dd>
        {access.platformAdmin ? (
          <>
            <dt>Available to</dt>
            <dd>
              {connection.initiatives.length
                ? connection.initiatives.map(initiativeName).join(', ')
                : 'No initiative'}
            </dd>
          </>
        ) : null}
      </dl>
      {/* The result of a test just run is announced below instead of being shown twice. */}
      {problem && !test.data && !test.isPending ? (
        <p className="state state-error">{problem}</p>
      ) : null}
      <div className="actions">
        <button
          type="button"
          className={untested ? 'primary' : undefined}
          disabled={test.isPending}
          onClick={() => test.mutate()}
        >
          Test {name}
        </button>
        {access.platformAdmin ? (
          <>
            <button type="button" onClick={() => onOpen('edit')}>
              Edit {name}
            </button>
            <button type="button" onClick={() => onOpen('status')}>
              {enabled ? 'Disable' : 'Enable'} {name}
            </button>
            <button type="button" onClick={() => onOpen('rotate')}>
              Rotate credentials for {name}
            </button>
          </>
        ) : null}
      </div>
      <div role="status" aria-live="polite" data-testid={`test-${connection.connection_id}`}>
        {test.isPending ? <p className="state state-loading">Testing {name}…</p> : null}
        {test.data && !test.isPending ? (
          test.data.health === 'healthy' ? (
            <p className="notice notice-good">Test passed. {name} is healthy.</p>
          ) : (
            <p className="state state-error">
              Test failed. {describeValidation(test.data.last_error) ?? 'No reason was given.'}
            </p>
          )
        ) : null}
      </div>
      {test.error ? (
        <p className="state state-error" role="alert">
          {hasCode(test.error, 'stale_connection')
            ? 'This connection was changed while it was being tested, so the result was discarded. The list has been reloaded: test it again.'
            : describeError(test.error)}
        </p>
      ) : null}
      {access.platformAdmin ? (
        <AuditPanel label={`Audit history for ${name}`}>
          <PlatformAuditRecords targetType="connection" targetId={connection.connection_id} />
        </AuditPanel>
      ) : null}
    </li>
  );
}

function StatusDialog({
  connection,
  onClose,
  onSaved,
}: {
  connection: ConnectionView;
  onClose: () => void;
  onSaved: (view: ConnectionView) => void;
}) {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const client = useQueryClient();
  const enable = connection.status !== 'enabled';
  const change = useMutation({
    mutationFn: () =>
      call('connection.set_status', {
        connection_id: connection.connection_id,
        enabled: enable,
        expected_revision: connection.revision,
      }),
    onSuccess: onSaved,
    // Whatever went wrong, what is on screen may be out of date.
    onError: () => client.invalidateQueries({ queryKey: connectionsKey(initiativeId) }),
  });
  const stale = hasCode(change.error, 'stale_connection');
  return (
    <Dialog
      title={`${enable ? 'Enable' : 'Disable'} ${connection.display_name}?`}
      onClose={onClose}
    >
      <p>
        {enable
          ? 'The platform will use this connection again wherever it is assigned.'
          : 'The platform stops using this connection at once, including wherever an initiative has it assigned. Work that needs it will fail until it is enabled again.'}
      </p>
      {change.error ? (
        <p className="state state-error" role="alert">
          {stale
            ? 'Someone else changed this connection, so nothing was changed. The list has been reloaded: close this, check the connection and try again.'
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
          {enable ? 'Enable connection' : 'Disable connection'}
        </button>
      </div>
    </Dialog>
  );
}

function RotateDialog({
  connection,
  adopt,
  onClose,
}: {
  connection: ConnectionView;
  adopt: (view: ConnectionView) => void;
  onClose: () => void;
}) {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const client = useQueryClient();
  const rotate = useMutation({
    mutationFn: () => call('connection.rotate', { connection_id: connection.connection_id }),
    onSuccess: adopt,
    onError: () => client.invalidateQueries({ queryKey: connectionsKey(initiativeId) }),
  });
  const current = rotate.data ?? connection;
  return (
    <Dialog title={`Rotate credentials for ${connection.display_name}`} onClose={onClose}>
      <p>
        Credentials are rotated in AWS Secrets Manager, not here. Store the new credential as a new
        version of the secret below, then press <strong>Re-read and validate</strong>: the platform
        reads the secret again and tests the connection with it.
      </p>
      <dl className="facts compact">
        <dt>Secret name</dt>
        <dd>
          <code>{current.secret_ref}</code>
        </dd>
        <dt>Secret version in use</dt>
        <dd>
          {current.secret_version ? (
            <code title={current.secret_version}>{shortVersion(current.secret_version)}</code>
          ) : (
            'Not read yet'
          )}
        </dd>
        <dt>Secret last read</dt>
        <dd>{current.secret_rotated_at ? formatTime(current.secret_rotated_at) : 'Never'}</dd>
      </dl>
      <div role="status" aria-live="polite">
        {rotate.isPending ? <p className="state state-loading">Reading the secret…</p> : null}
        {rotate.data && !rotate.isPending ? (
          <>
            {rotate.data.health === 'healthy' ? (
              <p className="notice notice-good">
                The platform read the secret again. The connection is healthy.
              </p>
            ) : (
              <p className="state state-error">
                The platform read the secret again, but the connection is not healthy.{' '}
                {describeValidation(rotate.data.last_error)}
              </p>
            )}
            {rotate.data.audit_recorded === false ? (
              <p className="notice">{AUDIT_UNRECORDED}</p>
            ) : null}
          </>
        ) : null}
      </div>
      {rotate.error ? (
        <p className="state state-error" role="alert">
          {hasCode(rotate.error, 'stale_connection')
            ? 'This connection was changed while the secret was being read, so the result was discarded. Close this, check the connection and try again.'
            : describeError(rotate.error)}
        </p>
      ) : null}
      <div className="actions">
        <button type="button" onClick={onClose}>
          Close
        </button>
        <button
          type="button"
          className="primary"
          disabled={rotate.isPending}
          onClick={() => rotate.mutate()}
        >
          Re-read and validate
        </button>
      </div>
    </Dialog>
  );
}
