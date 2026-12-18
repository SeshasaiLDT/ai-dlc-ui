/**
 * Budgets, escalation and review rules are sections of the Initiative Profile. They are changed
 * the same way as the rest of the configuration: validate the draft, then activate it.
 */
import { useQuery } from '@tanstack/react-query';
import { useId, type FormEvent } from 'react';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { ErrorState, Loading, Unavailable } from '../../components/states';
import type {
  BudgetPolicy,
  Configuration,
  InitiativeProfile,
  ReasoningPolicy,
  ReviewPolicy,
} from '../../platform/extensions';
import { DraftConflict, DraftOutcome, useProfileDraft } from '../admin/profileDraft';
import { isForbidden } from '../connections/data';
import { useInitiative } from '../shell/InitiativeLayout';
import { TIERS } from './tiers';

/** What the platform applies where the profile says nothing. */
const BUDGET: BudgetPolicy = {
  currency: 'USD',
  period: 'monthly',
  initiative_limit: null,
  role_limits: [],
  request_limit: null,
  warning_threshold: 0.8,
  on_exhausted: 'block',
  revision: 1,
};
const REASONING: ReasoningPolicy = {
  escalation_enabled: true,
  deep_reasoning_allowed: true,
  always_deep: false,
  max_escalations_per_task: 1,
  context_size_threshold_tokens: 64_000,
  complexity_score_threshold: 0.7,
  affected_components_threshold: 10,
  repositories_threshold: 3,
  dependency_relationships_threshold: 25,
  failed_attempt_threshold: 2,
  deep_reasoning_level: 3,
  deep_capabilities: [],
};
const REVIEW: ReviewPolicy = {
  enabled: true,
  require_different_deployment: true,
  require_different_model: false,
  require_different_family: false,
  require_different_provider: false,
};

const THRESHOLDS: [keyof ReasoningPolicy, string, { step?: number; max?: number }][] = [
  ['context_size_threshold_tokens', 'Context size (tokens)', {}],
  ['complexity_score_threshold', 'Complexity score (0 to 1)', { step: 0.05, max: 1 }],
  ['affected_components_threshold', 'Affected components', {}],
  ['repositories_threshold', 'Repositories involved', {}],
  ['dependency_relationships_threshold', 'Dependency relationships', {}],
  ['failed_attempt_threshold', 'Attempts that fell short', { max: 10 }],
];
const SEPARATION: [keyof ReviewPolicy, string][] = [
  ['require_different_deployment', 'A different deployment'],
  ['require_different_model', 'A different model'],
  ['require_different_family', 'A different model family'],
  ['require_different_provider', 'A different provider'],
];
const EXHAUSTED: [BudgetPolicy['on_exhausted'], string][] = [
  ['block', 'Block further requests'],
  ['require_approval', 'Ask for approval before each request'],
  ['allow', 'Allow and record the overspend'],
];

export function InferencePolicy() {
  const { initiativeId } = useInitiative();
  const { runtime } = usePlatform();
  const { token } = useSession();
  const admin = runtime.ext.admin;
  const query = useQuery({
    queryKey: [initiativeId, 'configuration'],
    enabled: !!admin,
    queryFn: () => admin!.get(token, { initiative_id: initiativeId }),
  });
  if (!admin) {
    return (
      <Unavailable
        title="Budgets and escalation"
        dependency="initiative.get, initiative.validate and initiative.activate operations"
      />
    );
  }
  if (query.isPending) return <Loading label="Loading budgets and escalation…" />;
  if (isForbidden(query.error)) {
    return (
      <p className="state">
        Budgets and escalation are part of this initiative&apos;s configuration, which your role
        cannot change. Ask one of its administrators.
      </p>
    );
  }
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <PolicyForm latest={query.data.current} reload={() => query.refetch()} />;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const withoutRevision = (budget: BudgetPolicy) => ({ ...budget, revision: 0 });

function PolicyForm({
  latest,
  reload,
}: {
  latest: Configuration['current'];
  reload: () => Promise<{ data?: Configuration }>;
}) {
  const ids = useId();
  const draft = useProfileDraft(latest, reload);
  const active = draft.base.profile;
  const { profile } = draft;
  const budget: BudgetPolicy = { ...BUDGET, ...profile.inference_controls?.budget };
  const reasoning: ReasoningPolicy = { ...REASONING, ...profile.reasoning };
  const review = { ...REVIEW, ...profile.review };
  const activeBudget: BudgetPolicy = { ...BUDGET, ...active.inference_controls?.budget };

  /**
   * A section that ends up as it was is put back exactly as loaded, so untouched parts of the
   * profile are never rewritten. A changed budget gets the next budget revision, as the platform
   * requires; an unchanged one keeps its revision.
   */
  const edit = (apply: (next: InitiativeProfile) => void) => {
    const next = structuredClone(profile);
    apply(next);
    if (same({ ...REASONING, ...next.reasoning }, { ...REASONING, ...active.reasoning })) {
      if (active.reasoning) next.reasoning = active.reasoning;
      else delete next.reasoning;
    }
    if (same({ ...REVIEW, ...next.review }, { ...REVIEW, ...active.review })) {
      if (active.review) next.review = active.review;
      else delete next.review;
    }
    const changed: BudgetPolicy = { ...BUDGET, ...next.inference_controls?.budget };
    if (same(withoutRevision(changed), withoutRevision(activeBudget))) {
      if (active.inference_controls) next.inference_controls = active.inference_controls;
      else delete next.inference_controls;
    } else {
      next.inference_controls = {
        ...next.inference_controls,
        budget: { ...changed, revision: activeBudget.revision + 1 },
      };
    }
    draft.setProfile(next);
  };
  const setBudget = (patch: Partial<BudgetPolicy>) =>
    edit((next) => {
      next.inference_controls = { ...next.inference_controls, budget: { ...budget, ...patch } };
    });
  const setReasoning = (patch: Partial<ReasoningPolicy>) =>
    edit((next) => void (next.reasoning = { ...reasoning, ...patch }));
  const setReview = (patch: Partial<ReviewPolicy>) =>
    edit((next) => void (next.review = { ...review, ...patch }));

  const money = (value: string) => value.trim() || null;
  const roleLimit = (role: string) =>
    budget.role_limits.find((item) => item.role === role)?.amount ?? '';
  const setRoleLimit = (role: string, value: string) =>
    setBudget({
      role_limits: [
        ...budget.role_limits.filter((item) => item.role !== role),
        ...(value.trim() ? [{ role, amount: value.trim() }] : []),
      ],
    });
  const number = (value: string) => (value === '' ? null : Number(value));
  const amountProps = { inputMode: 'decimal' as const, autoComplete: 'off' };

  return (
    <form onSubmit={(event: FormEvent) => event.preventDefault()}>
      <p className="meta">
        Based on configuration revision {draft.base.revision}. Changes take effect when activated.
      </p>
      <DraftConflict draft={draft} />

      <h3>How a request moves between models</h3>
      <ol>
        <li>
          <strong>Routing.</strong> The routing model classifies the request and chooses what should
          handle it. It does not do the work.
        </li>
        <li>
          <strong>Standard reasoning.</strong> Work starts here, unless this initiative always
          starts on deep reasoning or a trigger below is already met.
        </li>
        <li>
          <strong>Deep reasoning.</strong> Work moves here when a trigger below is met. It moves up
          at most the number of times allowed and never moves back down.
        </li>
        <li>
          <strong>Independent review.</strong> Finished work is checked by a deployment that differs
          from the one that produced it in the ways required below.
        </li>
      </ol>

      <fieldset>
        <legend>Budget</legend>
        <p className="meta">Leave a limit empty for no limit. Budget revision {budget.revision}.</p>
        <label htmlFor={`${ids}-period`}>Period</label>
        <select
          id={`${ids}-period`}
          value={budget.period}
          onChange={(event) => setBudget({ period: event.target.value as BudgetPolicy['period'] })}
        >
          <option value="daily">Daily</option>
          <option value="monthly">Monthly</option>
        </select>
        <label htmlFor={`${ids}-currency`}>Currency</label>
        <input
          id={`${ids}-currency`}
          value={budget.currency}
          maxLength={3}
          onChange={(event) => setBudget({ currency: event.target.value.toUpperCase() })}
        />
        <label htmlFor={`${ids}-initiative`}>Initiative limit</label>
        <input
          id={`${ids}-initiative`}
          value={budget.initiative_limit ?? ''}
          {...amountProps}
          onChange={(event) => setBudget({ initiative_limit: money(event.target.value) })}
        />
        {TIERS.map((tier) => (
          <div key={tier.role}>
            <label htmlFor={`${ids}-role-${tier.role}`}>{tier.label} limit</label>
            <input
              id={`${ids}-role-${tier.role}`}
              value={roleLimit(tier.role)}
              {...amountProps}
              onChange={(event) => setRoleLimit(tier.role, event.target.value)}
            />
          </div>
        ))}
        <label htmlFor={`${ids}-request`}>Limit for a single request</label>
        <input
          id={`${ids}-request`}
          value={budget.request_limit ?? ''}
          {...amountProps}
          onChange={(event) => setBudget({ request_limit: money(event.target.value) })}
        />
        <label htmlFor={`${ids}-warning`}>Warn at this share of a limit (0 to 1)</label>
        <input
          id={`${ids}-warning`}
          type="number"
          min={0}
          max={1}
          step={0.05}
          value={budget.warning_threshold}
          onChange={(event) =>
            setBudget({ warning_threshold: number(event.target.value) ?? BUDGET.warning_threshold })
          }
        />
        <label htmlFor={`${ids}-exhausted`}>When a limit is reached</label>
        <select
          id={`${ids}-exhausted`}
          value={budget.on_exhausted}
          onChange={(event) =>
            setBudget({ on_exhausted: event.target.value as BudgetPolicy['on_exhausted'] })
          }
        >
          {EXHAUSTED.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </fieldset>

      <fieldset>
        <legend>Escalation to deep reasoning</legend>
        <label className="check">
          <input
            type="checkbox"
            checked={reasoning.escalation_enabled}
            onChange={(event) => setReasoning({ escalation_enabled: event.target.checked })}
          />
          Escalate when a trigger is met
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={reasoning.deep_reasoning_allowed}
            onChange={(event) => setReasoning({ deep_reasoning_allowed: event.target.checked })}
          />
          Deep reasoning allowed
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={reasoning.always_deep}
            onChange={(event) => setReasoning({ always_deep: event.target.checked })}
          />
          Always start on deep reasoning
        </label>
        <label htmlFor={`${ids}-escalations`}>Escalations allowed per task (0 to 3)</label>
        <input
          id={`${ids}-escalations`}
          type="number"
          min={0}
          max={3}
          step={1}
          value={reasoning.max_escalations_per_task}
          onChange={(event) =>
            setReasoning({ max_escalations_per_task: number(event.target.value) ?? 0 })
          }
        />
        <h4>Triggers</h4>
        <p className="meta">
          Work moves to deep reasoning when any of these is reached. Leave one empty to switch that
          trigger off.
        </p>
        {THRESHOLDS.map(([key, label, limits]) => (
          <div key={key}>
            <label htmlFor={`${ids}-${key}`}>{label}</label>
            <input
              id={`${ids}-${key}`}
              type="number"
              min={limits.step ? 0 : 1}
              max={limits.max}
              step={limits.step ?? 1}
              value={(reasoning[key] as number | null) ?? ''}
              onChange={(event) => setReasoning({ [key]: number(event.target.value) })}
            />
          </div>
        ))}
      </fieldset>

      <fieldset>
        <legend>Independent review</legend>
        <label className="check">
          <input
            type="checkbox"
            checked={review.enabled}
            onChange={(event) => setReview({ enabled: event.target.checked })}
          />
          Independent review enabled
        </label>
        <h4>The reviewer must use</h4>
        {SEPARATION.map(([key, label]) => (
          <label className="check" key={key}>
            <input
              type="checkbox"
              checked={review[key]}
              onChange={(event) => setReview({ [key]: event.target.checked })}
            />
            {label}
          </label>
        ))}
      </fieldset>

      <DraftOutcome draft={draft} />
    </form>
  );
}
