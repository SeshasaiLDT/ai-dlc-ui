/**
 * When Auto routing cannot turn a request into a plan, the platform says why. This turns that
 * answer into something to act on: provide the missing detail, or choose an action by hand. The
 * outcome is read from `route.resolve`; the console adds wording, not decisions.
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { CAPABILITY_LABELS, capabilityLabel, type Capability } from '../../app/capabilities';
import { usePlatform, useSession } from '../../app/PlatformContext';
import { ErrorState, Loading } from '../../components/states';
import { StatusBadge } from '../../components/StatusBadge';
import { describeError } from '../../platform/errors';
import type { RouteOutcome, UnroutedOutcome } from '../../platform/extensions';
import { useInitiative } from '../shell/InitiativeLayout';
import type { TurnSender } from './useTurnSender';

/** Inputs that fit the one-line answers route.resolve accepts (it takes text values only). */
const TEXT_INPUTS: Record<string, string> = {
  repository_id: 'Repository',
  change_description: 'Change to assess',
  subject_artifact_id: 'Artifact to verify',
  symptom: 'Symptom',
};

const MESSAGE: Record<UnroutedOutcome, string> = {
  needs_input: 'I can take this on, but I need a little more first.',
  unresolved: 'I could not tell which action fits this request.',
  unavailable: 'No available service can handle this request right now.',
  denied: 'Your access in this initiative does not allow this request.',
  invalid: 'This request was not accepted as written.',
};

const BADGE: Record<UnroutedOutcome, [string, 'warn' | 'bad']> = {
  needs_input: ['Needs your input', 'warn'],
  unresolved: ['Needs clarification', 'warn'],
  unavailable: ['Unavailable', 'bad'],
  denied: ['Not permitted', 'bad'],
  invalid: ['Not accepted', 'bad'],
};

export function Clarification({
  text,
  sessionId,
  sender,
  capabilities,
  onChoose,
}: {
  text: string;
  sessionId: string;
  sender: TurnSender;
  capabilities: readonly Capability[];
  /** Hands the request to the composer with an action already chosen. */
  onChoose: (capability: Capability, text: string) => void;
}) {
  const { initiativeId } = useInitiative();
  const { runtime } = usePlatform();
  const { token } = useSession();
  const ids = useId();
  const routing = runtime.ext.routing;
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [latest, setLatest] = useState<RouteOutcome | null>(null);

  // The answer the platform gave when the message was sent is cached under this key. Reopening
  // the conversation asks again, so what is shown is always the platform's current answer.
  const query = useQuery({
    queryKey: [initiativeId, 'clarify', sessionId, text.slice(0, 2000)],
    enabled: !!routing,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: () => routing!.resolve(token, { initiative_id: initiativeId, content: text }),
  });
  const outcome = latest ?? query.data;
  const needsRepository =
    outcome?.outcome === 'needs_input' && outcome.missing_inputs.includes('repository_id');
  const options = useQuery({
    queryKey: [initiativeId, 'options'],
    enabled: needsRepository && !!runtime.ext.options,
    staleTime: 60_000,
    queryFn: () => runtime.ext.options!.get(token, { initiative_id: initiativeId }),
  });

  const answer = useMutation({
    mutationFn: async () => {
      const next = await routing!.resolve(token, {
        initiative_id: initiativeId,
        content: text,
        known_inputs: Object.fromEntries(
          Object.entries(answers)
            .map(([name, value]) => [name, value.trim()])
            .filter(([, value]) => value),
        ),
      });
      if (next.outcome !== 'routed') {
        setLatest(next);
        return;
      }
      const reply = Object.entries(answers)
        .filter(([, value]) => value.trim())
        .map(
          ([name, value]) => `${TEXT_INPUTS[name] ?? name.replaceAll('_', ' ')}: ${value.trim()}`,
        )
        .join('\n');
      await sender.run({ kind: 'resolved', routed: next, text, reply });
    },
  });

  if (!routing) return null;
  if (query.isPending && !latest) return <Loading label="Checking how to handle this request…" />;
  if (!outcome) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (outcome.outcome === 'routed') {
    return (
      <section className="msg msg-agent msg-clarify" aria-label="AI-DLC can route this request now">
        <p>This request can be routed now.</p>
        <button
          type="button"
          className="primary"
          disabled={sender.sending}
          onClick={() => void sender.run({ kind: 'resolved', routed: outcome, text })}
        >
          Run it
        </button>
      </section>
    );
  }

  const [badge, tone] = BADGE[outcome.outcome];
  const fields = outcome.outcome === 'needs_input' ? outcome.missing_inputs : [];
  const unsupported = fields.filter((name) => !(name in TEXT_INPUTS));
  const supported = fields.filter((name) => name in TEXT_INPUTS);
  const capability = capabilityLabel(outcome.capability ?? '');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (supported.every((name) => answers[name]?.trim())) answer.mutate();
  };

  return (
    <section className="msg msg-agent msg-clarify" aria-label="AI-DLC needs more information">
      <p className="msg-who">
        <span className="avatar" aria-hidden="true">
          AI
        </span>
        <strong>AI-DLC</strong> <StatusBadge label={badge} tone={tone} />
      </p>
      <p>
        {MESSAGE[outcome.outcome]}
        {outcome.outcome === 'needs_input' && outcome.capability ? (
          <>
            {' '}
            This looks like <strong>{capability}</strong>.
          </>
        ) : null}
      </p>

      {supported.length ? (
        <form onSubmit={submit} className="clarify-form">
          {supported.map((name) => {
            const id = `${ids}-${name}`;
            const choices = name === 'repository_id' ? (options.data?.repositories ?? []) : [];
            return (
              <div key={name}>
                <label htmlFor={id}>{TEXT_INPUTS[name]}</label>
                {choices.length ? (
                  <select
                    id={id}
                    value={answers[name] ?? ''}
                    onChange={(event) => setAnswers({ ...answers, [name]: event.target.value })}
                  >
                    <option value="">Choose…</option>
                    {choices.map((choice) => (
                      <option key={choice.id} value={choice.id}>
                        {choice.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={id}
                    value={answers[name] ?? ''}
                    onChange={(event) => setAnswers({ ...answers, [name]: event.target.value })}
                  />
                )}
              </div>
            );
          })}
          <div className="actions">
            <button
              type="submit"
              className="primary"
              disabled={
                answer.isPending || sender.sending || !supported.every((n) => answers[n]?.trim())
              }
            >
              {answer.isPending ? 'Checking…' : 'Continue'}
            </button>
          </div>
        </form>
      ) : null}
      {unsupported.length ? (
        <p>
          This also needs details that cannot be typed in one line:{' '}
          {unsupported.map((name) => name.replaceAll('_', ' ')).join(', ')}. Choose the action below
          and fill them in under Advanced.
        </p>
      ) : null}
      {answer.error ? (
        <p className="state state-error" role="alert">
          {describeError(answer.error)}
        </p>
      ) : null}

      {outcome.outcome !== 'denied' && capabilities.length ? (
        <>
          <p className="meta">Or choose an action yourself:</p>
          <ul className="chips" aria-label="Choose an action">
            {capabilities.map((item) => (
              <li key={item}>
                <button type="button" onClick={() => onChoose(item, text)}>
                  {CAPABILITY_LABELS[item]}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <details className="technical">
        <summary>Why</summary>
        <p>
          Routing outcome <code>{outcome.outcome}</code>, reason <code>{outcome.reason}</code>.
        </p>
      </details>
    </section>
  );
}
