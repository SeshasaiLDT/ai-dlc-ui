/**
 * One agent result in the conversation: the summary as Markdown, the findings with their
 * citations, proposed changes, and the full structured result one click away. Every field is
 * optional, untrusted data from the platform.
 */
import { useId, useState } from 'react';
import { capabilityLabel } from '../../app/capabilities';
import { Markdown } from '../../components/Markdown';
import { DiffView, TextView } from '../../components/SafeContent';
import { OutputView } from '../tasks/OutputView';

type Row = Record<string, unknown>;
const rows = (value: unknown): Row[] =>
  Array.isArray(value)
    ? value.filter((item): item is Row => !!item && typeof item === 'object')
    : [];
const text = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';
const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

export function AgentMessage({
  label,
  output,
}: {
  /** The step's capability ID, shown as the name people know it by. */
  label: string;
  output: Row;
}) {
  const base = useId();
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const evidence = rows(output.evidence).filter((row) => text(row.evidence_id));
  const known = new Set(evidence.map((row) => text(row.evidence_id)));
  const findings = rows(output.findings);
  const diff = output.diff as Row | null | undefined;
  const verdict = text(output.verdict);
  const anchor = (id: string) => `${base}-${id}`;

  const openSource = (id: string) => {
    setSourcesOpen(true);
    // The list is rendered by the time the browser has handled the click.
    requestAnimationFrame(() => document.getElementById(anchor(id))?.focus());
  };
  const cite = (id: string) => (
    <button
      key={id}
      type="button"
      className="cite"
      aria-label={`Source ${id}`}
      onClick={() => openSource(id)}
    >
      {id}
    </button>
  );

  return (
    <article className="msg msg-agent" aria-label={`AI-DLC: ${capabilityLabel(label)}`}>
      <p className="msg-who">
        <span className="avatar" aria-hidden="true">
          AI
        </span>
        <strong>{capabilityLabel(label)}</strong>
        {text(output.outcome) && text(output.outcome) !== 'completed' ? (
          <span className="badge badge-warn">
            {text(output.outcome) === 'insufficient_evidence'
              ? 'Not enough evidence'
              : text(output.outcome).replaceAll('_', ' ')}
          </span>
        ) : null}
      </p>
      {verdict ? (
        <p className="verdict">
          Verification verdict: <strong>{verdict}</strong>. This is an automated, advisory opinion
          and is not an approval.
        </p>
      ) : null}
      {text(output.summary) ? (
        <Markdown text={text(output.summary)} cites={known} onCite={openSource} />
      ) : null}
      {findings.length ? (
        <>
          <p className="md-heading">
            <strong>Findings</strong>
          </p>
          <ul className="findings">
            {findings.map((row, index) => (
              <li key={index}>
                {text(row.statement)}
                {[text(row.severity), text(row.confidence)].filter(Boolean).length ? (
                  <span className="meta">
                    {' '}
                    ({[text(row.severity), text(row.confidence)].filter(Boolean).join(', ')})
                  </span>
                ) : null}{' '}
                {ids(row.evidence_ids)
                  .filter((id) => known.has(id))
                  .map(cite)}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {diff && text(diff.patch) ? (
        <>
          <p className="md-heading">
            <strong>Proposed changes</strong>
          </p>
          <DiffView patch={text(diff.patch)} />
          {diff.truncated ? <p className="meta">The platform truncated this diff.</p> : null}
        </>
      ) : null}
      {evidence.length ? (
        <details
          className="technical"
          open={sourcesOpen}
          onToggle={(event) => setSourcesOpen((event.target as HTMLDetailsElement).open)}
        >
          <summary>Sources ({evidence.length})</summary>
          <ul className="sources">
            {evidence.map((row) => (
              <li key={text(row.evidence_id)} id={anchor(text(row.evidence_id))} tabIndex={-1}>
                <strong>{text(row.evidence_id)}</strong>
                {' · '}
                {[`${text(row.source_type)} ${text(row.source_id)}`.trim(), text(row.locator)]
                  .filter(Boolean)
                  .join(' · ')}
                {row.excerpt ? (
                  <TextView text={text(row.excerpt)} label={`Excerpt ${text(row.evidence_id)}`} />
                ) : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <details className="technical">
        <summary>Full result</summary>
        <OutputView output={output} />
      </details>
    </article>
  );
}
