/**
 * Editing an Initiative Profile: a draft tied to the revision it was started from, validated by
 * the platform, and activated only after a passing validation of exactly what is shown. Shared by
 * every screen that changes part of the profile.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { ErrorState } from '../../components/states';
import { AUDIT_UNRECORDED, describeError, PlatformError } from '../../platform/errors';
import type { Configuration, InitiativeProfile, ValidationReport } from '../../platform/extensions';
import { useInitiative } from '../shell/InitiativeLayout';

type Current = Configuration['current'];

export function useProfileDraft(latest: Current, reload: () => Promise<{ data?: Configuration }>) {
  const { initiativeId } = useInitiative();
  const { runtime } = usePlatform();
  const { token } = useSession();
  const client = useQueryClient();
  // The draft stays tied to the revision it was started from.
  const [base, setBase] = useState(latest);
  const [profile, setProfile] = useState(latest.profile);
  const [formKey, setFormKey] = useState(0);
  const [checked, setChecked] = useState<{ draft: string; report: ValidationReport } | null>(null);
  const snapshot = JSON.stringify(profile);
  const dirty = snapshot !== JSON.stringify(base.profile);
  const report = checked?.draft === snapshot ? checked.report : null;
  const valid = !!report && !report.findings.some((finding) => finding.severity === 'error');

  const restart = (next: Current) => {
    setBase(next);
    setProfile(next.profile);
    setChecked(null);
    setFormKey((value) => value + 1);
  };
  const validate = useMutation({
    mutationFn: async (value: string) => ({
      draft: value,
      report: await runtime.ext.admin!.validate(token, {
        initiative_id: initiativeId,
        profile: JSON.parse(value) as InitiativeProfile,
      }),
    }),
    onSuccess: setChecked,
  });
  const activate = useMutation({
    mutationFn: () =>
      runtime.ext.admin!.activate(token, {
        initiative_id: initiativeId,
        profile,
        expected_revision: base.revision,
      }),
    onSuccess: async (revision) => {
      restart(revision);
      await client.invalidateQueries({ queryKey: [initiativeId] });
    },
  });
  const conflict = activate.error instanceof PlatformError && activate.error.status === 409;
  // Older than the draft's base only while the list catches up with this screen's own activation.
  const stale = latest.revision > base.revision;

  return {
    base,
    profile,
    setProfile,
    /** Changes when the form must be rebuilt from the profile (after a reload or activation). */
    formKey,
    dirty,
    report,
    valid,
    stale,
    conflict,
    validating: validate.isPending,
    validationError: validate.error,
    validate: () => validate.mutate(snapshot),
    activating: activate.isPending,
    activationError: activate.error,
    activated: activate.isSuccess ? activate.data : null,
    activate: () => activate.mutate(),
    async discard() {
      const { data } = await reload();
      if (data) restart(data.current);
      activate.reset();
    },
  };
}

export type ProfileDraft = ReturnType<typeof useProfileDraft>;

export function DraftConflict({ draft }: { draft: ProfileDraft }) {
  if (!draft.stale && !draft.conflict) return null;
  return (
    <div className="state state-error" role="alert">
      <p>A newer revision was activated by someone else. Your draft was not activated.</p>
      <button type="button" onClick={() => void draft.discard()}>
        Discard my draft and load the latest
      </button>
    </div>
  );
}

/** The platform's findings for the draft as shown, and the two steps that act on it. */
export function DraftOutcome({ draft }: { draft: ProfileDraft }) {
  const { report } = draft;
  return (
    <>
      <div role="status">
        {report ? (
          <>
            <p className="notice">
              {draft.valid ? 'Validation passed.' : 'Validation failed. Nothing was changed.'}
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
        {draft.activated ? (
          <p className="notice">
            {draft.activated.audit_recorded === false ? AUDIT_UNRECORDED : 'Activated.'}
          </p>
        ) : null}
      </div>
      {draft.validationError ? <ErrorState error={draft.validationError} /> : null}
      {draft.activationError && !draft.conflict ? (
        <p className="state state-error" role="alert">
          {describeError(draft.activationError)}
        </p>
      ) : null}
      <div className="actions">
        <button
          type="button"
          disabled={!draft.dirty || draft.validating}
          onClick={() => draft.validate()}
        >
          Validate
        </button>
        <button
          type="button"
          className="primary"
          disabled={!draft.dirty || !draft.valid || draft.stale || draft.activating}
          onClick={() => draft.activate()}
        >
          Activate
        </button>
      </div>
      <p className="meta">Activation needs a passing validation of exactly what is shown.</p>
    </>
  );
}
