import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { FixtureTag } from '../../components/states';
import { AUDIT_UNRECORDED, describeError, PlatformError } from '../../platform/errors';
import type { OnboardingResult } from '../../platform/types';
import { useInitiative } from '../shell/InitiativeLayout';
import { NoAccess } from './RequireAdmin';

const IDENTIFIER = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** The smallest profile the platform's schema accepts. Everything is switched off. */
const TEMPLATE = {
  schema_version: '1.0',
  initiative: { id: '', name: '', description: '' },
  teams: [{ id: 'core-team', name: 'Core team' }],
  ownership: { primary_team_id: 'core-team' },
  integrations: {
    jira: { enabled: false, projects: [] },
    servicenow: { enabled: false },
    git: { enabled: false, provider: null, repositories: [] },
  },
  policies: Object.fromEntries(
    ['code_analysis', 'code_generation', 'git_write', 'jira_write', 'servicenow_write'].map(
      (policy) => [policy, { enabled: false, human_approval_required: true }],
    ),
  ),
};
const pretty = (value: unknown) => JSON.stringify(value, null, 2);

/**
 * Creates an initiative and names its first administrator, who manages it from then on. The
 * profile is validated by the platform; nothing is created until a validation of exactly what is
 * shown has passed.
 */
export function OnboardPage() {
  const { initiativeId } = useInitiative();
  const { call, runtime } = usePlatform();
  const { token } = useSession();
  const client = useQueryClient();
  const ids = useId();
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [administrator, setAdministrator] = useState('');
  const [text, setText] = useState(() => pretty(TEMPLATE));
  const [copyError, setCopyError] = useState<unknown>(null);
  const [checked, setChecked] = useState<{ key: string; result: OnboardingResult } | null>(null);

  let parsed: Record<string, unknown> | null = null;
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      parsed = value as Record<string, unknown>;
    }
  } catch {
    // Said below, beside the editor.
  }
  /** The ID and name typed above always win over what the pasted profile says. */
  const request = () => ({
    initiative_id: id,
    administrator_id: administrator.trim(),
    profile: {
      ...parsed,
      initiative: { ...(parsed?.initiative as object | undefined), id, name: name.trim() },
    },
  });
  const key = JSON.stringify([id, name, administrator, text]);
  const idValid = IDENTIFIER.test(id);
  const ready = idValid && !!name.trim() && /^\S+$/.test(administrator.trim()) && !!parsed;

  const validate = useMutation({
    mutationFn: async (at: string) => ({
      key: at,
      result: await call('initiative.onboard', { ...request(), dry_run: true }),
    }),
    onSuccess: setChecked,
  });
  const create = useMutation({
    mutationFn: () => call('initiative.onboard', request()),
    onSuccess: (result) => {
      setChecked({ key, result });
      return client.invalidateQueries({ queryKey: ['initiatives'] });
    },
  });
  const result = checked?.key === key ? checked.result : null;
  const copy = useMutation({
    mutationFn: () => runtime.ext.admin!.get(token, { initiative_id: initiativeId }),
    onSuccess: (configuration) => {
      setCopyError(null);
      setText(pretty(configuration.current.profile));
    },
    onError: setCopyError,
  });
  const error = validate.error ?? create.error;
  const forbidden = error instanceof PlatformError && error.status === 403;

  return (
    <>
      <h1>Onboard initiative</h1>
      {runtime.mode === 'demo' ? <FixtureTag /> : null}
      <p>
        Creates a new initiative and names its first administrator. From then on that person manages
        its configuration and members; you will not be a member of it.
      </p>
      <form onSubmit={(event: FormEvent) => event.preventDefault()}>
        <label htmlFor={`${ids}-id`}>Initiative ID</label>
        <input
          id={`${ids}-id`}
          value={id}
          maxLength={80}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!id && !idValid}
          aria-describedby={`${ids}-id-help`}
          onChange={(event) => setId(event.target.value)}
        />
        <p className={id && !idValid ? 'meta field-error' : 'meta'} id={`${ids}-id-help`}>
          Starts with a letter; lowercase letters, numbers and single hyphens. It cannot be changed
          later.
        </p>
        <label htmlFor={`${ids}-name`}>Name</label>
        <input id={`${ids}-name`} value={name} onChange={(event) => setName(event.target.value)} />
        <label htmlFor={`${ids}-admin`}>First administrator</label>
        <input
          id={`${ids}-admin`}
          value={administrator}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={`${ids}-admin-help`}
          onChange={(event) => setAdministrator(event.target.value)}
        />
        <p className="meta" id={`${ids}-admin-help`}>
          The person&apos;s subject from your identity provider, exactly as the platform sees it.
        </p>

        <label htmlFor={`${ids}-profile`}>Configuration (JSON)</label>
        <div className="actions">
          <button type="button" onClick={() => setText(pretty(TEMPLATE))}>
            Start from the template
          </button>
          {runtime.ext.admin ? (
            <button type="button" disabled={copy.isPending} onClick={() => copy.mutate()}>
              Copy this initiative&apos;s configuration
            </button>
          ) : null}
        </div>
        <textarea
          id={`${ids}-profile`}
          className="code-editor"
          rows={16}
          value={text}
          spellCheck={false}
          aria-invalid={!parsed}
          aria-describedby={`${ids}-profile-help`}
          onChange={(event) => setText(event.target.value)}
        />
        <p className={parsed ? 'meta' : 'meta field-error'} id={`${ids}-profile-help`}>
          {parsed
            ? 'The ID and name above replace the ones in this document.'
            : 'This is not a JSON object yet. Fix it before validating.'}
        </p>
        {copyError ? (
          <p className="state state-error" role="alert">
            {copyError instanceof PlatformError && copyError.status === 403
              ? 'You are not an administrator of this initiative, so its configuration cannot be copied.'
              : describeError(copyError)}
          </p>
        ) : null}

        <div role="status">
          {result ? (
            <>
              <p className="notice">
                {result.created
                  ? `Created. ${result.administrator_id ?? administrator} is its first administrator.${result.audit_recorded === false ? ` ${AUDIT_UNRECORDED}` : ''}`
                  : result.valid
                    ? 'Validation passed. Nothing has been created yet.'
                    : 'Validation failed. Nothing was created.'}
              </p>
              <ul>
                {result.findings.map((finding, index) => (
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
        </div>
        {forbidden ? (
          <NoAccess />
        ) : error ? (
          <p className="state state-error" role="alert">
            {describeError(error)}
          </p>
        ) : null}
        <div className="actions">
          <button
            type="button"
            disabled={!ready || validate.isPending}
            onClick={() => {
              create.reset();
              validate.mutate(key);
            }}
          >
            Validate
          </button>
          <button
            type="button"
            className="primary"
            disabled={!ready || !result?.valid || result.created || create.isPending}
            onClick={() => {
              validate.reset();
              create.mutate();
            }}
          >
            Create initiative
          </button>
        </div>
        <p className="meta">Creating needs a passing validation of exactly what is shown.</p>
      </form>
    </>
  );
}
