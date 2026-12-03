/** Renders a capability result. Every field is treated as optional, untrusted data. */
import { TechnicalDetails } from '../../app/TechnicalDetails';
import { DiffView, TextView } from '../../components/SafeContent';

type Row = Record<string, unknown>;
const rows = (value: unknown): Row[] =>
  Array.isArray(value)
    ? value.filter((item): item is Row => !!item && typeof item === 'object')
    : [];
const text = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';

const OUTCOMES: Record<string, string> = {
  completed: 'Completed',
  partial: 'Partial result',
  insufficient_evidence: 'Not enough evidence for a conclusion',
};

function Section({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <>
      <h4>{title}</h4>
      <ul>
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </>
  );
}

const join = (...parts: string[]) => parts.filter(Boolean).join(' · ');
const cites = (row: Row) =>
  Array.isArray(row.evidence_ids) && row.evidence_ids.length
    ? `cites ${row.evidence_ids.join(', ')}`
    : '';

export function OutputView({ output }: { output: Row }) {
  const diff = output.diff as Row | null | undefined;
  const verdict = text(output.verdict);
  return (
    <div className="output">
      {text(output.outcome) ? (
        <p>
          <strong>{OUTCOMES[text(output.outcome)] ?? text(output.outcome)}</strong>
          {output.partial_reason ? `: ${text(output.partial_reason)}` : ''}
        </p>
      ) : null}
      {verdict ? (
        <p className="verdict" data-testid="verdict">
          Verification verdict: <strong>{verdict}</strong>. This is an automated, advisory opinion
          and is not an approval.
        </p>
      ) : null}
      <p>{text(output.summary)}</p>
      <Section
        title="Findings"
        items={rows(output.findings).map((row) =>
          join(text(row.statement), text(row.severity), text(row.confidence), cites(row)),
        )}
      />
      <Section
        title="Impacts"
        items={rows(output.impacts).map((row) =>
          join(text(row.subject), text(row.assessment), text(row.severity), cites(row)),
        )}
      />
      <Section
        title="Affected files"
        items={rows(output.affected_files).map((row) => join(text(row.path), text(row.reason)))}
      />
      <Section
        title="Risks"
        items={rows(output.risks).map((row) => join(text(row.statement), text(row.severity)))}
      />
      <Section
        title="Acceptance criteria"
        items={rows(output.criteria).map((row) =>
          join(text(row.criterion_id), text(row.result), text(row.reason), cites(row)),
        )}
      />
      {diff && text(diff.patch) ? (
        <>
          <h4>Changes</h4>
          <DiffView patch={text(diff.patch)} />
          {diff.truncated ? <p className="meta">The platform truncated this diff.</p> : null}
        </>
      ) : null}
      <Section
        title="Build and test runs"
        items={rows(output.validation).map((row) =>
          join(
            text(row.kind),
            text(row.status),
            row.verified ? 'recorded by the platform' : 'not verified',
          ),
        )}
      />
      <Section
        title="Checks"
        items={rows(output.checks).map((row) =>
          join(text(row.kind), text(row.status), text(row.detail)),
        )}
      />
      <Section
        title="Open questions"
        items={rows(output.uncertainties).map((row) => join(text(row.statement), text(row.reason)))}
      />
      {rows(output.evidence).length ? (
        <>
          <h4>Evidence</h4>
          <ul>
            {rows(output.evidence).map((row, index) => (
              <li key={index}>
                {join(
                  text(row.evidence_id),
                  `${text(row.source_type)} ${text(row.source_id)}`,
                  text(row.locator),
                )}
                {row.excerpt ? (
                  <TextView
                    text={text(row.excerpt)}
                    label={`Excerpt ${text(row.evidence_id) || index + 1}`}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <Section
        title="Sources consulted"
        items={rows(output.sources).map((row) =>
          join(text(row.source_type), text(row.source_id), text(row.status)),
        )}
      />
      <TechnicalDetails label="Raw result">
        <TextView text={JSON.stringify(output, null, 2)} label="Raw result" />
      </TechnicalDetails>
    </div>
  );
}
