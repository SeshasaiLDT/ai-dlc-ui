import { CAPABILITIES, capabilityLabel, type Capability } from '../../app/capabilities';
import { formatTime } from '../../app/format';
import { TechnicalDetails } from '../../app/TechnicalDetails';
import { StatusBadge } from '../../components/StatusBadge';
import type { DurableStep, StepState } from '../../platform/types';
import { OutputView } from './OutputView';
import type { Tone } from './status';

export const STEP: Record<StepState, [string, Tone]> = {
  queued: ['Queued', 'neutral'],
  active: ['Running', 'busy'],
  succeeded: ['Succeeded', 'good'],
  failed: ['Failed', 'bad'],
  blocked: ['Blocked', 'warn'],
  uncertain: ['Outcome unknown', 'warn'],
  cancelled: ['Cancelled', 'neutral'],
};

export function stepName(step: DurableStep): string {
  const capability =
    step.result?.capability ??
    ((CAPABILITIES as readonly string[]).includes(step.step_id)
      ? (step.step_id as Capability)
      : null);
  return capability ? capabilityLabel(capability) : step.step_id;
}

export function StepList({ steps }: { steps: DurableStep[] }) {
  return (
    <ol className="steps">
      {steps.map((step) => {
        const [label, tone] = STEP[step.state] ?? [step.state, 'neutral' as Tone];
        const last = step.attempts.at(-1);
        const result = step.result;
        return (
          <li key={step.step_id}>
            <h3>
              {stepName(step)} <StatusBadge label={label} tone={tone} />
            </h3>
            {result?.error ? (
              <p className="state state-error">Reported error: {result.error.code}</p>
            ) : null}
            {result?.blocked_dependencies?.length ? (
              <p>Blocked by: {result.blocked_dependencies.join(', ')}</p>
            ) : null}
            {last?.retry_eligible && last.retry_at ? (
              <p>A retry is permitted after {formatTime(last.retry_at)}.</p>
            ) : null}
            {result?.output ? <OutputView output={result.output} /> : null}
            <TechnicalDetails>
              <p>
                Step <code>{step.step_id}</code>
                {result?.agent_id ? (
                  <>
                    {' '}
                    · run by <code>{result.agent_id}</code>
                  </>
                ) : null}
              </p>
              <ul>
                {step.attempts.map((attempt) => (
                  <li key={attempt.number}>
                    Attempt {attempt.number}: {attempt.outcome}
                    {attempt.agent_id ? ` (${attempt.agent_id})` : ''},{' '}
                    {formatTime(attempt.started_at)}
                  </li>
                ))}
              </ul>
            </TechnicalDetails>
          </li>
        );
      })}
    </ol>
  );
}
