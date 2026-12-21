import { formatRole } from '../../app/format';
/** Edits the parts of an Initiative Profile administrators change. Other fields pass through. */
import { CAPABILITY_LABELS } from '../../app/capabilities';
import type { InitiativeProfile, Repository } from '../../platform/extensions';

const MODEL_ROLES = ['routing', 'standard_reasoning', 'deep_reasoning', 'independent_reviewer'];
const POLICIES: [keyof InitiativeProfile['policies'], string][] = [
  ['code_analysis', CAPABILITY_LABELS.code_analysis],
  ['code_generation', 'Code generation'],
  ['git_write', 'Git writes'],
  ['jira_write', 'Jira writes'],
  ['servicenow_write', 'ServiceNow writes'],
];
const USES: [keyof InitiativeProfile['defaults']['model_roles'], string][] = [
  ['routing', 'Routing'],
  ['reasoning', 'Reasoning'],
  ['complex_reasoning', 'Complex reasoning'],
  ['reviewer', 'Independent review'],
];

export function ProfileFields({
  profile,
  onChange,
}: {
  profile: InitiativeProfile;
  onChange: (next: InitiativeProfile) => void;
}) {
  const edit = (apply: (draft: InitiativeProfile) => void) => {
    const next = structuredClone(profile);
    apply(next);
    onChange(next);
  };
  const { integrations } = profile;
  const repositories = integrations.git.repositories;
  const editRepository = (index: number, patch: Partial<Repository>) =>
    edit((draft) => Object.assign(draft.integrations.git.repositories[index], patch));
  const list = (value: string) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);

  return (
    <>
      <fieldset>
        <legend>General</legend>
        <label htmlFor="p-name">Name</label>
        <input
          id="p-name"
          value={profile.initiative.name}
          onChange={(e) => edit((d) => void (d.initiative.name = e.target.value))}
        />
        <label htmlFor="p-description">Description</label>
        <textarea
          id="p-description"
          value={profile.initiative.description ?? ''}
          onChange={(e) => edit((d) => void (d.initiative.description = e.target.value))}
        />
      </fieldset>

      <fieldset>
        <legend>Tools and integrations</legend>
        {(['jira', 'git', 'servicenow'] as const).map((name) => (
          <label key={name} className="check">
            <input
              type="checkbox"
              checked={integrations[name].enabled}
              onChange={(e) => edit((d) => void (d.integrations[name].enabled = e.target.checked))}
            />
            {name === 'jira' ? 'Jira' : name === 'git' ? 'Git' : 'ServiceNow'}
          </label>
        ))}
        <label htmlFor="p-jira">Jira project keys (comma separated)</label>
        <input
          id="p-jira"
          defaultValue={integrations.jira.projects.join(', ')}
          onChange={(e) => edit((d) => void (d.integrations.jira.projects = list(e.target.value)))}
        />
      </fieldset>

      <fieldset>
        <legend>Repositories</legend>
        {repositories.map((repository, index) => (
          <div key={index} className="repo">
            <label htmlFor={`r-id-${index}`}>Repository {index + 1} ID</label>
            <input
              id={`r-id-${index}`}
              value={repository.id}
              onChange={(e) => editRepository(index, { id: e.target.value })}
            />
            <label htmlFor={`r-owner-${index}`}>Owner</label>
            <input
              id={`r-owner-${index}`}
              value={repository.owner ?? ''}
              onChange={(e) => editRepository(index, { owner: e.target.value || null })}
            />
            <label htmlFor={`r-name-${index}`}>Repository name</label>
            <input
              id={`r-name-${index}`}
              value={repository.name}
              onChange={(e) => editRepository(index, { name: e.target.value })}
            />
            <label htmlFor={`r-branch-${index}`}>Default branch</label>
            <input
              id={`r-branch-${index}`}
              value={repository.default_branch}
              onChange={(e) => editRepository(index, { default_branch: e.target.value })}
            />
            <label htmlFor={`r-access-${index}`}>Access</label>
            <select
              id={`r-access-${index}`}
              value={repository.access}
              onChange={(e) =>
                editRepository(index, { access: e.target.value as Repository['access'] })
              }
            >
              <option value="read_only">Read only</option>
              <option value="read_write">Read and write</option>
            </select>
            <button
              type="button"
              onClick={() => edit((d) => void d.integrations.git.repositories.splice(index, 1))}
            >
              Remove repository {index + 1}
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            edit(
              (d) =>
                void d.integrations.git.repositories.push({
                  id: '',
                  owner: null,
                  name: '',
                  default_branch: 'main',
                  access: 'read_only',
                }),
            )
          }
        >
          Add repository
        </button>
      </fieldset>

      <fieldset>
        <legend>Policies</legend>
        {POLICIES.map(([key, label]) => (
          <div key={key} className="policy">
            <label className="check">
              <input
                type="checkbox"
                checked={profile.policies[key].enabled}
                onChange={(e) => edit((d) => void (d.policies[key].enabled = e.target.checked))}
              />
              {label} enabled
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={profile.policies[key].human_approval_required}
                onChange={(e) =>
                  edit((d) => void (d.policies[key].human_approval_required = e.target.checked))
                }
              />
              {label} requires approval
            </label>
          </div>
        ))}
      </fieldset>

      <fieldset>
        <legend>Model defaults</legend>
        {USES.map(([key, label]) => (
          <div key={key}>
            <label htmlFor={`m-${key}`}>{label}</label>
            <select
              id={`m-${key}`}
              value={profile.defaults.model_roles[key]}
              onChange={(e) => edit((d) => void (d.defaults.model_roles[key] = e.target.value))}
            >
              {MODEL_ROLES.map((role) => (
                <option key={role} value={role}>
                  {formatRole(role)}
                </option>
              ))}
            </select>
          </div>
        ))}
      </fieldset>
    </>
  );
}
