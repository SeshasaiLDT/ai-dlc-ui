import { useMutation } from '@tanstack/react-query';
import { useId, useRef, useState, type FormEvent } from 'react';
import { usePlatform } from '../../app/PlatformContext';
import { Dialog } from '../../components/Dialog';
import { ErrorState, Loading } from '../../components/states';
import { describeError } from '../../platform/errors';
import type { AccessMode, ConnectionView, ProviderSpec } from '../../platform/types';
import { NoAccess } from '../admin/RequireAdmin';
import { useInitiative } from '../shell/InitiativeLayout';
import { ACCESS_LABELS, hasCode, isForbidden, useCatalog, useInitiativeChoices } from './data';

const KEBAB = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** Which JSON fields the secret must hold. Field names only: no value is ever shown or asked. */
function SecretFields({ alternatives }: { alternatives: string[][] }) {
  if (!alternatives.length) return null;
  const fields = (names: string[]) =>
    names.map((name, index) => (
      <span key={name}>
        {index ? ' and ' : ''}
        <code>{name}</code>
      </span>
    ));
  if (alternatives.length === 1) {
    return <p>The secret must be a JSON object with the field {fields(alternatives[0])}.</p>;
  }
  return (
    <>
      <p>The secret must be a JSON object with one of these sets of fields:</p>
      <ul>
        {alternatives.map((names) => (
          <li key={names.join(',')}>{fields(names)}</li>
        ))}
      </ul>
    </>
  );
}

function SecretName({ value, ready }: { value: string; ready: boolean }) {
  const id = useId();
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  return (
    <>
      <label htmlFor={id}>Secret name in AWS Secrets Manager</label>
      <div className="copy-row">
        <input id={id} readOnly value={value} aria-describedby={`${id}-help`} />
        <button
          type="button"
          disabled={!ready}
          onClick={() =>
            // Refused, for example, where the page is not served securely.
            Promise.resolve()
              .then(() => navigator.clipboard.writeText(value))
              .then(
                () => setCopied('yes'),
                () => setCopied('failed'),
              )
          }
        >
          Copy secret name
        </button>
      </div>
      <p className="meta" id={`${id}-help`}>
        The name follows from the connection ID and cannot be typed here.
      </p>
      <p className="visually-hidden" role="status">
        {copied === 'yes' ? 'Secret name copied.' : ''}
        {copied === 'failed' ? 'Copying was not possible. Select the name and copy it.' : ''}
      </p>
    </>
  );
}

export function ConnectionDialog({
  existing,
  onClose,
  onSaved,
}: {
  /** The connection being changed, or `null` to add one. */
  existing: ConnectionView | null;
  onClose: () => void;
  onSaved: (view: ConnectionView) => void;
}) {
  const { initiativeId } = useInitiative();
  const { call } = usePlatform();
  const ids = useId();
  const catalog = useCatalog();
  const choices = useInitiativeChoices();
  // What the form was loaded from. Its revision goes with the change.
  const [base, setBase] = useState(existing);
  const [providerId, setProviderId] = useState(existing?.provider_id ?? '');
  const [connectionId, setConnectionId] = useState(existing?.connection_id ?? '');
  const [name, setName] = useState(existing?.display_name ?? '');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [access, setAccess] = useState<AccessMode>(existing?.access ?? 'read_only');
  const [initiatives, setInitiatives] = useState<string[]>(existing?.initiatives ?? [initiativeId]);
  const [reloadFailed, setReloadFailed] = useState(false);
  const locked = useRef(false);

  const providers = catalog.data ?? [];
  const spec: ProviderSpec | undefined =
    providers.find((item) => item.provider_id === providerId) ?? (base ? undefined : providers[0]);
  const settingNames = spec
    ? spec.settings.map((item) => item.name)
    : Object.keys(base?.settings ?? {});
  const value = (setting: string) =>
    edits[setting] ??
    base?.settings[setting] ??
    spec?.settings.find((item) => item.name === setting)?.default ??
    '';
  // Any provider setting is part of where the credential is sent.
  const moved =
    !!base && settingNames.some((key) => value(key).trim() !== (base.settings[key] ?? ''));
  const urlSetting = spec?.settings.find((item) => item.kind === 'url');
  let host: string | null = null;
  try {
    host = urlSetting ? new URL(value(urlSetting.name).trim()).hostname || null : null;
  } catch {
    host = null;
  }
  const modes = spec?.access_modes ?? [base?.access ?? 'read_only'];
  const chosenAccess = modes.includes(access) ? access : modes[0];
  const idValid = KEBAB.test(connectionId);
  const secretRef =
    base?.secret_ref ??
    spec?.secret_ref_template.replace('{connection_id}', connectionId || 'connection-id') ??
    '';

  const fields = () => ({
    display_name: name.trim(),
    settings: Object.fromEntries(
      settingNames.map((key) => [key, value(key).trim()]).filter(([, text]) => text),
    ),
    access: chosenAccess,
    initiatives,
  });
  const save = useMutation({
    mutationFn: () =>
      base
        ? call('connection.update', {
            connection_id: base.connection_id,
            ...fields(),
            expected_revision: base.revision,
          })
        : call('connection.create', {
            connection_id: connectionId,
            provider_id: spec!.provider_id,
            ...fields(),
            secret_ref: secretRef,
          }),
    onSuccess: onSaved,
    onSettled: () => {
      locked.current = false;
    },
  });
  const stale = hasCode(save.error, 'stale_connection');

  const loadLatest = async () => {
    try {
      const latest = await call('connection.get', { connection_id: base!.connection_id });
      setBase(latest);
      setName(latest.display_name);
      setEdits({});
      setAccess(latest.access);
      setInitiatives(latest.initiatives);
      setReloadFailed(false);
      save.reset();
    } catch {
      setReloadFailed(true);
    }
  };

  // An initiative the connection already lists stays listed even if this account cannot open it.
  const listed = [
    ...(choices.data ?? []).map((item) => ({ id: item.initiative_id, name: item.name })),
    ...[...(base?.initiatives ?? []), initiativeId]
      .filter((id, index, all) => all.indexOf(id) === index)
      .filter((id) => !choices.data?.some((item) => item.initiative_id === id))
      .map((id) => ({ id, name: id })),
  ];

  const title = base ? `Edit ${base.display_name}` : 'Add connection';
  if (catalog.isPending || catalog.error) {
    return (
      <Dialog title={title} onClose={onClose}>
        {catalog.isPending ? <Loading label="Loading providers…" /> : null}
        {isForbidden(catalog.error) ? (
          <NoAccess />
        ) : catalog.error ? (
          <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />
        ) : null}
        <div className="actions">
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (locked.current || stale || !name.trim() || (!base && (!spec || !idValid))) return;
          locked.current = true;
          save.mutate();
        }}
      >
        {base ? (
          <dl className="facts compact">
            <dt>Provider</dt>
            <dd>{base.provider_label}</dd>
            <dt>Connection ID</dt>
            <dd>
              <code>{base.connection_id}</code> (cannot be changed)
            </dd>
          </dl>
        ) : (
          <>
            <label htmlFor={`${ids}-provider`}>Provider</label>
            <select
              id={`${ids}-provider`}
              value={spec?.provider_id ?? ''}
              onChange={(event) => {
                setProviderId(event.target.value);
                setEdits({});
              }}
            >
              {providers.map((item) => (
                <option key={item.provider_id} value={item.provider_id}>
                  {item.label}
                </option>
              ))}
            </select>
            <label htmlFor={`${ids}-id`}>Connection ID</label>
            <input
              id={`${ids}-id`}
              value={connectionId}
              required
              maxLength={80}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={!!connectionId && !idValid}
              aria-describedby={`${ids}-id-help`}
              onChange={(event) => setConnectionId(event.target.value)}
            />
            <p
              className={connectionId && !idValid ? 'meta field-error' : 'meta'}
              id={`${ids}-id-help`}
            >
              Starts with a letter; lowercase letters, numbers and single hyphens, for example
              acme-github. It cannot be changed later.
            </p>
          </>
        )}

        <label htmlFor={`${ids}-name`}>Display name</label>
        <input
          id={`${ids}-name`}
          value={name}
          required
          maxLength={120}
          onChange={(event) => setName(event.target.value)}
        />

        {settingNames.map((key) => {
          const setting = spec?.settings.find((item) => item.name === key);
          return (
            <div key={`${spec?.provider_id}-${key}`}>
              <label htmlFor={`${ids}-s-${key}`}>{setting?.label ?? key}</label>
              <input
                id={`${ids}-s-${key}`}
                type={setting?.kind === 'url' ? 'url' : 'text'}
                value={value(key)}
                required={setting?.required}
                autoComplete="off"
                aria-describedby={setting?.help ? `${ids}-s-${key}-help` : undefined}
                onChange={(event) => setEdits({ ...edits, [key]: event.target.value })}
              />
              {setting?.help ? (
                <p className="meta" id={`${ids}-s-${key}-help`}>
                  {setting.help}
                </p>
              ) : null}
            </div>
          );
        })}

        <div role="status">
          {moved ? (
            <p className="notice">
              Changing these settings changes where the credential is sent. After saving, the
              platform stops using this connection until it is tested again and the test succeeds.
            </p>
          ) : null}
        </div>

        <label htmlFor={`${ids}-access`}>Access</label>
        <select
          id={`${ids}-access`}
          value={chosenAccess}
          onChange={(event) => setAccess(event.target.value as AccessMode)}
        >
          {modes.map((mode) => (
            <option key={mode} value={mode}>
              {ACCESS_LABELS[mode] ?? mode}
            </option>
          ))}
        </select>
        {modes.length === 1 ? (
          <p className="meta">This provider offers only {ACCESS_LABELS[modes[0]].toLowerCase()}.</p>
        ) : null}

        <fieldset>
          <legend>Initiatives that may use it</legend>
          {listed.map((item) => (
            <label className="check" key={item.id}>
              <input
                type="checkbox"
                checked={initiatives.includes(item.id)}
                onChange={(event) =>
                  setInitiatives((current) =>
                    event.target.checked
                      ? [...current, item.id]
                      : current.filter((id) => id !== item.id),
                  )
                }
              />
              {item.name}
            </label>
          ))}
        </fieldset>

        <fieldset>
          <legend>Credentials</legend>
          <p>
            Credentials are stored in AWS Secrets Manager under the name below and are never entered
            in this console. Create that secret first; the platform reads it when you test the
            connection, and does not use the connection until a test succeeds.
          </p>
          <SecretName value={secretRef} ready={!!base || idValid} />
          {spec ? (
            <>
              <p>{spec.credential_help}</p>
              <SecretFields alternatives={spec.secret_fields} />
              <p>
                The secret must also say where it may be used: <code>allowed_initiatives</code>, a
                list of the IDs of every initiative chosen above
                {host ? (
                  <>
                    , and <code>allowed_hosts</code>, a list holding the exact host of the URL above
                    (<code>{host}</code>)
                  </>
                ) : spec.settings.some((item) => item.kind === 'url') ? (
                  <>
                    , and <code>allowed_hosts</code>, a list holding the exact host of the URL above
                  </>
                ) : null}
                . The platform refuses to send the credential anywhere else.
              </p>
            </>
          ) : null}
        </fieldset>

        {save.error ? (
          <div className="state state-error" role="alert">
            <p>
              {stale
                ? 'Someone else changed this connection while you were editing. Your changes were not saved and are still shown here.'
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
            {save.isPending ? 'Saving…' : base ? 'Save connection' : 'Add connection'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
