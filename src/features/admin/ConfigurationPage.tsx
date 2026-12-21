import { formatRole } from '../../app/format';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { formatTime } from '../../app/format';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { ConfirmDialog } from '../../components/Dialog';
import { TextView } from '../../components/SafeContent';
import { ErrorState, FixtureTag, Loading, Unavailable } from '../../components/states';
import { AUDIT_UNRECORDED, describeError, PlatformError } from '../../platform/errors';
import type { Configuration, Member } from '../../platform/extensions';
import { useInitiative } from '../shell/InitiativeLayout';
import { DraftConflict, DraftOutcome, useProfileDraft } from './profileDraft';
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
            title="Team configuration"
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
      <Memberships configuration={query.data} reload={() => query.refetch()} />
    </>
  );
}

const ASSIGNABLE_ROLES = ['viewer', 'analyst', 'developer', 'reviewer', 'initiative_admin'];
const NEW_MEMBER_ROLES = ['developer'];

const UNRECORDED = AUDIT_UNRECORDED;

/** The write may not have happened, or someone else's did: the member must be read again. */
const mustReload = (error: unknown) =>
  error instanceof PlatformError &&
  (error.code === 'stale_membership' ||
    error.code === 'membership_storage_failed' ||
    error.outcomeUnknown);

function Memberships({
  configuration,
  reload,
}: {
  configuration: Configuration;
  reload: () => Promise<{ data?: Configuration; isError: boolean }>;
}) {
  const { initiativeId } = useInitiative();
  const { runtime } = usePlatform();
  const { token } = useSession();
  const client = useQueryClient();
  const setMember = runtime.ext.admin?.setMember;
  const [principal, setPrincipal] = useState('');
  // The member exactly as loaded into the form. Its version goes with the change, even if the
  // list refreshes meanwhile: these form values were not based on any newer one.
  const [loaded, setLoaded] = useState<Member | null>(null);
  const [roles, setRoles] = useState<string[]>(NEW_MEMBER_ROLES);
  const [enabled, setEnabled] = useState(true);
  const [reloadFailed, setReloadFailed] = useState(false);
  const locked = useRef(false);
  const id = principal.trim();
  const editing = loaded?.principal_id === id ? loaded : null;
  // Saving now would replace roles the administrator has not seen.
  const unseen = !editing && configuration.memberships.some((item) => item.principal_id === id);

  const fill = (member: Member | null) => {
    setLoaded(member);
    setRoles(member ? [...member.roles] : NEW_MEMBER_ROLES);
    setEnabled(member ? member.enabled : true);
  };
  const save = useMutation({
    mutationFn: () =>
      setMember!(token, {
        initiative_id: initiativeId,
        principal_id: id,
        roles,
        enabled,
        expected_etag: editing?.etag,
      }),
    onSuccess: () => {
      setPrincipal('');
      fill(null);
      return client.invalidateQueries({ queryKey: [initiativeId, 'configuration'] });
    },
    onSettled: () => {
      locked.current = false;
    },
  });
  const conflict = mustReload(save.error);

  const edit = (member: Member) => {
    save.reset();
    setPrincipal(member.principal_id);
    fill(member);
  };
  const loadCurrent = async () => {
    const { data, isError } = await reload();
    setReloadFailed(isError || !data);
    if (isError || !data) return;
    fill(data.memberships.find((item) => item.principal_id === id) ?? null);
    save.reset();
  };

  if (configuration.managesMembers === false) {
    return (
      <>
        <h2>Memberships</h2>
        <p>Your role does not include membership management.</p>
      </>
    );
  }
  // A role the member holds but this screen cannot grant is still shown, never dropped.
  const choices = [
    ...ASSIGNABLE_ROLES,
    ...(editing?.roles ?? []).filter((role) => !ASSIGNABLE_ROLES.includes(role)),
  ];
  return (
    <>
      <h2>Memberships</h2>
      <ul className="rows">
        {configuration.memberships.map((member) => (
          <li key={member.principal_id}>
            <span>{member.principal_id}</span>
            <span>{member.roles.map(formatRole).join(', ')}</span>
            <span className="meta">{member.enabled ? 'Enabled' : 'Disabled'}</span>
            {setMember ? (
              <button type="button" disabled={conflict} onClick={() => edit(member)}>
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
            if (!id || unseen || conflict || locked.current) return;
            locked.current = true;
            save.mutate();
          }}
        >
          <h3>Add or change a member</h3>
          <label htmlFor="member-id">Member ID</label>
          <input
            id="member-id"
            value={principal}
            disabled={conflict || save.isPending}
            onChange={(event) => {
              setPrincipal(event.target.value);
              save.reset();
              if (loaded && loaded.principal_id !== event.target.value.trim()) fill(null);
            }}
          />
          {unseen ? (
            <p className="notice">
              {id} is already a member. Choose “Edit {id}” to see their roles before changing them.
            </p>
          ) : null}
          <fieldset disabled={conflict || save.isPending || unseen}>
            <legend>Roles</legend>
            {choices.map((role) => (
              <label className="check" key={role}>
                <input
                  type="checkbox"
                  checked={roles.includes(role)}
                  onChange={(event) =>
                    setRoles((current) =>
                      event.target.checked
                        ? [...current, role]
                        : current.filter((item) => item !== role),
                    )
                  }
                />
                {formatRole(role)}
              </label>
            ))}
          </fieldset>
          <label className="check">
            <input
              type="checkbox"
              checked={enabled}
              disabled={conflict || save.isPending || unseen}
              onChange={(event) => setEnabled(event.target.checked)}
            />
            Enabled
          </label>
          {save.error ? (
            <div className="state state-error" role="alert">
              <p>{describeError(save.error)}</p>
              {conflict ? (
                <button type="button" onClick={() => void loadCurrent()}>
                  Discard my changes and load the current member
                </button>
              ) : null}
              {conflict && reloadFailed ? <p>Reloading failed. Try again.</p> : null}
            </div>
          ) : null}
          <div role="status">
            {save.isSuccess ? (
              <p className="notice">
                {save.data?.audit_recorded === false ? UNRECORDED : 'Member saved.'}
              </p>
            ) : null}
          </div>
          <div className="actions">
            <button type="submit" disabled={!id || unseen || conflict || save.isPending}>
              Save member
            </button>
          </div>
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
  const draft = useProfileDraft(latest, reload);
  return (
    <form onSubmit={(event: FormEvent) => event.preventDefault()}>
      <h2>Revision {draft.base.revision}</h2>
      <DraftConflict draft={draft} />
      <ProfileFields key={draft.formKey} profile={draft.profile} onChange={draft.setProfile} />
      <DraftOutcome draft={draft} />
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
