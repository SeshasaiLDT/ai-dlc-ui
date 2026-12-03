import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { formatTime } from '../../app/format';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { ConfirmDialog } from '../../components/Dialog';
import { TextView } from '../../components/SafeContent';
import { ErrorState, FixtureTag, Loading, Unavailable } from '../../components/states';
import { describeError, PlatformError } from '../../platform/errors';
import type { Configuration, ValidationReport } from '../../platform/extensions';
import { useInitiative } from '../shell/InitiativeLayout';
import { ProfileFields } from './ProfileFields';

export function ConfigurationPage() {
  const { runtime } = usePlatform();
  return (
    <>
      <h1>Configuration</h1>
      {runtime.ext.admin ? (
        <Administration />
      ) : (
        <>
          <Unavailable
            title="Initiative configuration"
            dependency="initiative.get, initiative.validate, initiative.activate and initiative.revisions operations"
          />
          <Unavailable
            title="Membership management"
            dependency="the membership.list and membership.set operations"
          />
          <p>Audit history is available from the platform.</p>
        </>
      )}
    </>
  );
}

function Administration() {
  const { initiativeId } = useInitiative();
  const { runtime } = usePlatform();
  const { token } = useSession();
  const query = useQuery({
    queryKey: [initiativeId, 'configuration'],
    queryFn: () => runtime.ext.admin!.get(token, { initiative_id: initiativeId }),
  });
  if (query.isPending) return <Loading label="Loading configuration…" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return (
    <>
      {runtime.mode === 'demo' ? <FixtureTag /> : null}
      <Editor latest={query.data.current} reload={() => query.refetch()} />
      <History configuration={query.data} />
      <Memberships configuration={query.data} />
    </>
  );
}

const ASSIGNABLE_ROLES = ['viewer', 'analyst', 'developer', 'reviewer', 'initiative_admin'];

function Memberships({ configuration }: { configuration: Configuration }) {
  const { initiativeId } = useInitiative();
  const { runtime } = usePlatform();
  const { token } = useSession();
  const client = useQueryClient();
  const setMember = runtime.ext.admin?.setMember;
  const [principal, setPrincipal] = useState('');
  const [role, setRole] = useState('developer');
  const [enabled, setEnabled] = useState(true);
  const existing = configuration.memberships.find((item) => item.principal_id === principal.trim());
  const save = useMutation({
    mutationFn: () =>
      setMember!(token, {
        initiative_id: initiativeId,
        principal_id: principal.trim(),
        roles: [role],
        enabled,
        expected_etag: existing?.etag,
      }),
    onSuccess: () => {
      setPrincipal('');
      return client.invalidateQueries({ queryKey: [initiativeId, 'configuration'] });
    },
  });
  if (configuration.managesMembers === false) {
    return (
      <>
        <h2>Memberships</h2>
        <p>Your role does not include membership management.</p>
      </>
    );
  }
  return (
    <>
      <h2>Memberships</h2>
      <ul className="rows">
        {configuration.memberships.map((member) => (
          <li key={member.principal_id}>
            <span>{member.principal_id}</span>
            <span>{member.roles.join(', ').replaceAll('_', ' ')}</span>
            <span className="meta">{member.enabled ? 'Enabled' : 'Disabled'}</span>
            {setMember ? (
              <button
                type="button"
                onClick={() => {
                  setPrincipal(member.principal_id);
                  setRole(member.roles[0] ?? 'viewer');
                  setEnabled(member.enabled);
                }}
              >
                Edit {member.principal_id}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {setMember ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (principal.trim() && !save.isPending) save.mutate();
          }}
        >
          <h3>Add or change a member</h3>
          <label htmlFor="member-id">Member ID</label>
          <input
            id="member-id"
            value={principal}
            onChange={(event) => setPrincipal(event.target.value)}
          />
          <label htmlFor="member-role">Role</label>
          <select id="member-role" value={role} onChange={(event) => setRole(event.target.value)}>
            {ASSIGNABLE_ROLES.map((item) => (
              <option key={item} value={item}>
                {item.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
            />{' '}
            Enabled
          </label>
          <button type="submit" disabled={!principal.trim() || save.isPending}>
            Save member
          </button>
          {save.error ? (
            <p className="state state-error" role="alert">
              {describeError(save.error)}
            </p>
          ) : null}
        </form>
      ) : (
        <p>Read-only: this deployment offers no membership changes.</p>
      )}
    </>
  );
}

function Editor({
  latest,
  reload,
}: {
  latest: Configuration['current'];
  reload: () => Promise<{ data?: Configuration }>;
}) {
  const { initiativeId } = useInitiative();
  const { runtime } = usePlatform();
  const { token } = useSession();
  const client = useQueryClient();
  // The draft stays tied to the revision it was started from.
  const [base, setBase] = useState(latest);
  const [draft, setDraft] = useState(latest.profile);
  const [formKey, setFormKey] = useState(0);
  const [checked, setChecked] = useState<{ draft: string; report: ValidationReport } | null>(null);
  const snapshot = JSON.stringify(draft);
  const dirty = snapshot !== JSON.stringify(base.profile);
  const report = checked?.draft === snapshot ? checked.report : null;
  const valid = !!report && !report.findings.some((finding) => finding.severity === 'error');

  const restart = (next: Configuration['current']) => {
    setBase(next);
    setDraft(next.profile);
    setChecked(null);
    setFormKey((value) => value + 1);
  };
  const validate = useMutation({
    mutationFn: async (value: string) => ({
      draft: value,
      report: await runtime.ext.admin!.validate(token, {
        initiative_id: initiativeId,
        profile: JSON.parse(value),
      }),
    }),
    onSuccess: setChecked,
  });
  const activate = useMutation({
    mutationFn: () =>
      runtime.ext.admin!.activate(token, {
        initiative_id: initiativeId,
        profile: draft,
        expected_revision: base.revision,
      }),
    onSuccess: async (revision) => {
      restart(revision);
      await client.invalidateQueries({ queryKey: [initiativeId] });
    },
  });
  const conflict = activate.error instanceof PlatformError && activate.error.status === 409;
  const stale = latest.revision !== base.revision;

  return (
    <form onSubmit={(event: FormEvent) => event.preventDefault()}>
      <h2>Revision {base.revision}</h2>
      {stale || conflict ? (
        <div className="state state-error" role="alert">
          <p>A newer revision was activated by someone else. Your draft was not activated.</p>
          <button
            type="button"
            onClick={async () => {
              const { data } = await reload();
              if (data) restart(data.current);
              activate.reset();
            }}
          >
            Discard my draft and load the latest
          </button>
        </div>
      ) : null}
      <ProfileFields key={formKey} profile={draft} onChange={setDraft} />
      <div role="status">
        {report ? (
          <>
            <p className="notice">
              {valid ? 'Validation passed.' : 'Validation failed. Nothing was changed.'}
            </p>
            <ul>
              {report.findings.map((finding, index) => (
                <li key={index}>
                  <strong>{finding.severity}</strong>: {finding.message}
                  {finding.path ? (
                    <>
                      {' '}
                      (<code>{finding.path}</code>)
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {activate.isSuccess ? <p className="notice">Activated.</p> : null}
      </div>
      {validate.error ? <ErrorState error={validate.error} /> : null}
      {activate.error && !conflict ? (
        <p className="state state-error" role="alert">
          {describeError(activate.error)}
        </p>
      ) : null}
      <div className="actions">
        <button
          type="button"
          disabled={!dirty || validate.isPending}
          onClick={() => validate.mutate(snapshot)}
        >
          Validate
        </button>
        <button
          type="button"
          className="primary"
          disabled={!dirty || !valid || stale || activate.isPending}
          onClick={() => activate.mutate()}
        >
          Activate
        </button>
      </div>
      <p className="meta">Activation needs a passing validation of exactly what is shown.</p>
    </form>
  );
}

function History({ configuration }: { configuration: Configuration }) {
  const { initiativeId } = useInitiative();
  const { runtime } = usePlatform();
  const { token } = useSession();
  const client = useQueryClient();
  const [target, setTarget] = useState<number | null>(null);
  const rollback = useMutation({
    mutationFn: (revision: number) =>
      runtime.ext.admin!.rollback!(token, {
        initiative_id: initiativeId,
        target_revision: revision,
        expected_revision: configuration.current.revision,
      }),
    onSettled: () => client.invalidateQueries({ queryKey: [initiativeId] }),
  });
  return (
    <>
      <h2>Version history</h2>
      <ul className="rows">
        {[...configuration.revisions].reverse().map((item) => (
          <li key={item.revision}>
            <span>
              Revision {item.revision} · {item.reason}
              {item.source_revision ? ` of ${item.source_revision}` : ''}
            </span>
            <span className="meta">{formatTime(item.created_at)}</span>
            {item.profile ? (
              <details>
                <summary>View revision {item.revision}</summary>
                <TextView
                  text={JSON.stringify(item.profile, null, 2)}
                  label={`Revision ${item.revision} configuration`}
                />
              </details>
            ) : null}
            {item.revision === configuration.current.revision ? (
              <span className="tag">Current</span>
            ) : runtime.ext.admin?.rollback ? (
              <button
                type="button"
                onClick={() => {
                  rollback.reset();
                  setTarget(item.revision);
                }}
              >
                Roll back to revision {item.revision}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {target !== null ? (
        <ConfirmDialog
          title={`Roll back to revision ${target}?`}
          confirmLabel="Roll back"
          busy={rollback.isPending}
          error={rollback.error ? describeError(rollback.error) : null}
          onClose={() => setTarget(null)}
          onConfirm={() => rollback.mutate(target, { onSuccess: () => setTarget(null) })}
        >
          <p>This activates a new revision with that configuration. History is kept.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
