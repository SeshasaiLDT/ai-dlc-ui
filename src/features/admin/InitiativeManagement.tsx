import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Link, Outlet, useParams } from 'react-router';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { usePlatformAccess } from '../../app/useAccess';
import { Dialog } from '../../components/Dialog';
import { EmptyState, ErrorState, Loading } from '../../components/states';
import { AUDIT_UNRECORDED, describeError, PlatformError } from '../../platform/errors';
import type {
  ManagedInitiative,
  ManagedInitiativeConfiguration,
  OnboardingResult,
} from '../../platform/types';
import { AppHeader } from '../shell/AppHeader';

const ROOT = '/admin/initiatives';

export function PlatformAdminLayout() {
  const access = usePlatformAccess();
  return (
    <div className="app">
      <AppHeader>
        <Link to="/initiatives">My initiatives</Link>
      </AppHeader>
      <main id="main" tabIndex={-1}>
        {access.isPending ? <Loading label="Checking platform administration access…" /> : null}
        {access.error ? (
          <ErrorState error={access.error} onRetry={() => void access.refetch()} />
        ) : null}
        {access.data && !access.data.platform_admin ? (
          <p className="state state-error" role="alert">
            You do not have platform administration access.
          </p>
        ) : null}
        {access.data?.platform_admin && !access.error ? <Outlet /> : null}
      </main>
    </div>
  );
}

function useInitiativeInvalidation() {
  const client = useQueryClient();
  return async (id: string) => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['platform-initiatives'] }),
      client.invalidateQueries({ queryKey: ['platform-initiative'] }),
      client.invalidateQueries({ queryKey: ['initiatives'] }),
      client.invalidateQueries({ queryKey: [id, 'access'] }),
      client.invalidateQueries({ queryKey: [id, 'configuration'] }),
    ]);
  };
}

export function InitiativeManagementPage() {
  const { call } = usePlatform();
  const { subject } = useSession();
  const query = useQuery({
    queryKey: ['platform-initiatives', subject],
    queryFn: () => call('initiative.admin.list', {}),
  });
  const invalidate = useInitiativeInvalidation();
  const [selected, setSelected] = useState<ManagedInitiative | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const id = useId();
  const deletion = useMutation({
    mutationFn: (initiative: ManagedInitiative) =>
      call('initiative.admin.delete', {
        initiative_id: initiative.initiative_id,
        expected_revision: initiative.revision,
        confirmation,
      }),
    onSuccess: async (result) => {
      setSelected(null);
      setNotice(
        `Initiative deleted from active use.${result.audit_recorded === false ? ` ${AUDIT_UNRECORDED}` : ''}`,
      );
      await invalidate(result.initiative_id);
    },
  });
  const close = () => {
    if (deletion.isPending) return;
    setSelected(null);
    deletion.reset();
    void query.refetch();
  };
  return (
    <>
      <div className="page-head">
        <h1>Manage initiatives</h1>
        <Link className="button primary" to={`${ROOT}/new`}>
          Create initiative
        </Link>
      </div>
      <p>Manage initiative profiles and lifecycle across the platform.</p>
      {notice ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}
      {query.isPending ? <Loading label="Loading initiatives…" /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {query.data && !query.data.items.length ? <EmptyState title="No initiatives yet." /> : null}
      {query.data?.items.length ? (
        <ul className="cards">
          {query.data.items.map((initiative) => (
            <li key={initiative.initiative_id}>
              <h2>{initiative.name}</h2>
              <p className="meta">
                {initiative.initiative_id} · Revision {initiative.revision} ·{' '}
                {initiative.status === 'active' ? 'Active' : 'Deleted'}
              </p>
              {initiative.description ? <p>{initiative.description}</p> : null}
              <div className="actions">
                <Link to={`${ROOT}/${encodeURIComponent(initiative.initiative_id)}`}>
                  {initiative.status === 'active' ? 'Edit' : 'View'} {initiative.name}
                </Link>
                {initiative.status === 'active' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        deletion.reset();
                        setConfirmation('');
                        setSelected(initiative);
                      }}
                    >
                      Delete {initiative.name}
                    </button>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {selected ? (
        <Dialog title={`Delete ${selected.name}?`} onClose={close}>
          <p>
            Members will lose access to this initiative. Its ID, workspaces, configuration revisions
            and audit history are retained. Existing active remote work may still finish.
          </p>
          <label htmlFor={id}>Type {selected.initiative_id} to confirm</label>
          <input
            id={id}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            autoComplete="off"
            disabled={deletion.isPending}
          />
          {deletion.error ? (
            <p role="alert" className="state state-error">
              {describeError(deletion.error)} Close and reload before trying again.
            </p>
          ) : null}
          <div className="actions">
            <button type="button" onClick={close} disabled={deletion.isPending}>
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              disabled={
                deletion.isPending || !!deletion.error || confirmation !== selected.initiative_id
              }
              onClick={() => deletion.mutate(selected)}
            >
              {deletion.isPending ? 'Deleting…' : 'Delete initiative'}
            </button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}

export function InitiativeEditPage() {
  const { initiativeId = '' } = useParams();
  const { call } = usePlatform();
  const { subject } = useSession();
  const query = useQuery({
    queryKey: ['platform-initiative', subject, initiativeId],
    queryFn: () => call('initiative.admin.get', { initiative_id: initiativeId }),
  });
  return (
    <>
      <Link to={ROOT}>All initiatives</Link>
      {query.isPending ? <Loading label="Loading initiative configuration…" /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {query.data ? (
        <InitiativeEditor
          key={initiativeId}
          initial={query.data}
          reload={async () => {
            const result = await query.refetch();
            return result.isError ? undefined : result.data;
          }}
        />
      ) : null}
    </>
  );
}

function identity(profile: Record<string, unknown>) {
  const item = profile.initiative;
  return item && typeof item === 'object' && !Array.isArray(item)
    ? (item as Record<string, unknown>)
    : {};
}

function InitiativeEditor({
  initial,
  reload,
}: {
  initial: ManagedInitiativeConfiguration;
  reload: () => Promise<ManagedInitiativeConfiguration | undefined>;
}) {
  const { call } = usePlatform();
  const invalidate = useInitiativeInvalidation();
  const [current, setCurrent] = useState(initial);
  const [text, setText] = useState(() => JSON.stringify(initial.profile, null, 2));
  const [name, setName] = useState(String(identity(initial.profile).name ?? ''));
  const [description, setDescription] = useState(
    String(identity(initial.profile).description ?? ''),
  );
  const [checked, setChecked] = useState<{
    key: string;
    valid: boolean;
    findings: OnboardingResult['findings'];
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadError, setReloadError] = useState(false);
  const ids = useId();
  const id = current.initiative_id;
  let profile: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const doc = parsed as Record<string, unknown>;
      profile = {
        ...doc,
        initiative: { ...identity(doc), id, name: name.trim(), description: description.trim() },
      };
    }
  } catch {
    /* The error is shown next to the editor. */
  }
  const key = JSON.stringify(profile);
  const validated = checked?.key === key && checked.valid;
  const fill = (result: ManagedInitiativeConfiguration) => {
    setCurrent(result);
    setText(JSON.stringify(result.profile, null, 2));
    setName(String(identity(result.profile).name ?? ''));
    setDescription(String(identity(result.profile).description ?? ''));
    setChecked(null);
  };
  const validate = useMutation({
    mutationFn: async (document: Record<string, unknown>) => ({
      key: JSON.stringify(document),
      ...(await call('initiative.admin.validate', { initiative_id: id, profile: document })),
    }),
    onSuccess: setChecked,
  });
  const save = useMutation({
    mutationFn: (document: Record<string, unknown>) =>
      call('initiative.admin.activate', {
        initiative_id: id,
        profile: document,
        expected_revision: current.revision,
      }),
    onSuccess: async (result) => {
      fill(result);
      setNotice(
        `Saved revision ${result.revision}.${result.audit_recorded === false ? ` ${AUDIT_UNRECORDED}` : ''}`,
      );
      await invalidate(id);
    },
  });
  const conflict =
    save.error instanceof PlatformError &&
    (save.error.code === 'stale_revision' ||
      save.error.code === 'configuration_storage_failed' ||
      save.error.outcomeUnknown);
  const busy = validate.isPending || save.isPending;
  const deleted = current.status === 'disabled';
  const disabled = busy || deleted || conflict;
  const reloadCurrent = async () => {
    const result = await reload();
    setReloadError(!result);
    if (result) {
      fill(result);
      save.reset();
      validate.reset();
      setNotice(null);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (profile && validated && !disabled) save.mutate(profile);
  };
  return (
    <>
      <h1>{deleted ? 'Deleted initiative' : 'Edit initiative'}</h1>
      <p className="meta">
        {id} · Revision {current.revision}
      </p>
      {deleted ? (
        <p className="notice">
          This initiative is disabled. Its retained configuration is read-only.
        </p>
      ) : null}
      {notice ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}
      <form onSubmit={submit}>
        <label htmlFor={`${ids}-name`}>Name</label>
        <input
          id={`${ids}-name`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={disabled}
          required
        />
        <label htmlFor={`${ids}-description`}>Description</label>
        <textarea
          id={`${ids}-description`}
          rows={3}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          disabled={disabled}
        />
        <details>
          <summary>Advanced configuration</summary>
          <label htmlFor={`${ids}-profile`}>Configuration (JSON)</label>
          <textarea
            id={`${ids}-profile`}
            className="code-editor"
            rows={16}
            value={text}
            onChange={(event) => setText(event.target.value)}
            disabled={disabled}
            aria-invalid={!profile}
          />
          {!profile ? <p role="alert">Enter a valid JSON object.</p> : null}
        </details>
        {checked?.key === key ? (
          <div role="status">
            <p>{checked.valid ? 'Validation passed.' : 'Validation failed.'}</p>
            <ul>
              {checked.findings.map((finding, index) => (
                <li key={index}>
                  {finding.severity}: {finding.message}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {validate.error || save.error ? (
          <p className="state state-error" role="alert">
            {describeError(save.error ?? validate.error)}
          </p>
        ) : null}
        {reloadError ? <p role="alert">Could not reload the current initiative.</p> : null}
        {!deleted ? (
          <div className="actions">
            <button
              type="button"
              disabled={disabled || !profile || !name.trim()}
              onClick={() => {
                if (profile) validate.mutate(profile);
              }}
            >
              Validate
            </button>
            <button type="submit" className="primary" disabled={disabled || !validated}>
              Save changes
            </button>
            <button type="button" disabled={busy} onClick={() => void reloadCurrent()}>
              Reload
            </button>
          </div>
        ) : null}
      </form>
    </>
  );
}
