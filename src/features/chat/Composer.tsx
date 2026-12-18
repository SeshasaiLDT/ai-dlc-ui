import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { CAPABILITY_LABELS, type Capability } from '../../app/capabilities';
import { usePlatform } from '../../app/PlatformContext';
import { FixtureTag } from '../../components/states';
import { describeError } from '../../platform/errors';
import { emptyForm, problems, type ActionForm } from './actions';
import type { TurnSender } from './useTurnSender';

type Mode = Capability | 'auto';

export interface Preset {
  capability: Capability;
  text: string;
}

/**
 * The prompt box. Free text is the primary way in, and Auto routing is the default. Choosing an
 * action by hand is an advanced option for people who want a deterministic route.
 */
export function Composer({
  sender,
  capabilities,
  preset,
  disabledReason,
}: {
  sender: TurnSender;
  /** Capabilities the platform granted, in display order. */
  capabilities: readonly Capability[];
  preset?: Preset | null;
  disabledReason?: string | null;
}) {
  const { runtime } = usePlatform();
  const ids = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<Mode>(
    preset ? preset.capability : sender.routing ? 'auto' : (capabilities[0] ?? 'investigation'),
  );
  const [advanced, setAdvanced] = useState(!!preset || !sender.routing);
  const [form, setForm] = useState<ActionForm>({ ...emptyForm, objective: preset?.text ?? '' });
  const [errors, setErrors] = useState<string[]>([]);
  const busy = sender.sending;

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const text = form.objective.trim();
    const found =
      mode === 'auto' ? (text ? [] : ['Describe what you want done.']) : problems(mode, form);
    setErrors(found);
    if (found.length) return;
    sender.reset();
    await sender.run(
      mode === 'auto' ? { kind: 'auto', text } : { kind: 'explicit', capability: mode, form },
      () => setForm(emptyForm),
    );
    input.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  };

  const field = (name: keyof ActionForm) => ({
    id: `${ids}-${name}`,
    value: form[name],
    onChange: (event: { target: { value: string } }) =>
      setForm((previous) => ({ ...previous, [name]: event.target.value })),
  });

  return (
    <form className="composer" onSubmit={(event) => void submit(event)} noValidate>
      <label htmlFor={`${ids}-objective`} className="visually-hidden">
        Message AI-DLC
      </label>
      <div className="composer-box">
        <textarea
          {...field('objective')}
          ref={input}
          rows={2}
          maxLength={4000}
          disabled={!!disabledReason}
          placeholder={disabledReason ?? 'Ask AI-DLC to investigate, assess, implement or verify…'}
          aria-describedby={`${ids}-hint`}
          onKeyDown={onKeyDown}
        />
        <div className="composer-bar">
          <button
            type="button"
            className="quiet"
            aria-expanded={advanced}
            aria-controls={`${ids}-advanced`}
            onClick={() => setAdvanced((value) => !value)}
          >
            Advanced
          </button>
          <span className="chip" role="status">
            {mode === 'auto' ? 'Auto routing' : `Action: ${CAPABILITY_LABELS[mode]}`}
            {mode === 'auto' && runtime.mode === 'demo' ? <FixtureTag /> : null}
          </span>
          <span id={`${ids}-hint`} className="meta hint">
            Enter to send, Shift+Enter for a new line
          </span>
          <button type="submit" className="primary send" disabled={busy || !!disabledReason}>
            {busy ? 'Sending…' : 'Send'}
          </button>
        </div>
      </div>

      <div id={`${ids}-advanced`} hidden={!advanced} className="advanced">
        <fieldset className="modes" disabled={busy}>
          <legend>Action</legend>
          <label>
            <input
              type="radio"
              name={`${ids}-mode`}
              checked={mode === 'auto'}
              disabled={!sender.routing}
              onChange={() => setMode('auto')}
            />
            Auto
          </label>
          {capabilities.map((capability) => (
            <label key={capability}>
              <input
                type="radio"
                name={`${ids}-mode`}
                checked={mode === capability}
                onChange={() => setMode(capability)}
              />
              {CAPABILITY_LABELS[capability]}
            </label>
          ))}
        </fieldset>
        {!sender.routing ? (
          <p className="meta" data-testid="auto-unavailable">
            Auto is not available: the platform has no supported routing operation yet. Choose an
            action.
          </p>
        ) : mode === 'auto' ? (
          <p className="meta">The platform’s routing service chooses the capability.</p>
        ) : (
          <p className="meta">
            Runs <strong>{CAPABILITY_LABELS[mode]}</strong> only. Nothing is routed.
          </p>
        )}
        {mode === 'investigation' ? (
          <>
            <label htmlFor={`${ids}-symptom`}>Symptom (optional)</label>
            <textarea {...field('symptom')} maxLength={4000} disabled={busy} />
          </>
        ) : null}
        {mode === 'change_impact' ? (
          <>
            <label htmlFor={`${ids}-changeDescription`}>Change to assess</label>
            <textarea {...field('changeDescription')} maxLength={4000} disabled={busy} />
          </>
        ) : null}
        {mode === 'investigation' || mode === 'change_impact' || mode === 'code_analysis' ? (
          <>
            <label htmlFor={`${ids}-repositories`}>
              Repository IDs (optional, comma separated)
            </label>
            <input {...field('repositories')} disabled={busy} />
          </>
        ) : null}
        {mode === 'implementation' ? (
          <>
            <label htmlFor={`${ids}-repositoryId`}>Repository ID</label>
            <input {...field('repositoryId')} disabled={busy} />
          </>
        ) : null}
        {mode === 'verification' ? (
          <>
            <label htmlFor={`${ids}-subjectArtifactId`}>Artifact ID to verify</label>
            <input {...field('subjectArtifactId')} disabled={busy} />
            <label htmlFor={`${ids}-criteria`}>Acceptance criteria (one per line)</label>
            <textarea {...field('criteria')} disabled={busy} />
          </>
        ) : null}
      </div>

      {errors.length ? (
        <ul className="state state-error" role="alert">
          {errors.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : null}
      {sender.error ? (
        <p className="state state-error" role="alert">
          {describeError(sender.error)}
        </p>
      ) : null}
      {busy ? <p role="status">Waiting for the platform. Sending again is not needed.</p> : null}
    </form>
  );
}
