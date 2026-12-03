/**
 * Artifact content comes from agents and users and is untrusted. It is only ever placed in the
 * page as text: HTML and SVG appear as source, and nothing is evaluated or fetched.
 */
export const MAX_PREVIEW_CHARS = 200_000;

export function decodeText(base64: string): string {
  const binary = atob(base64);
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

export function isTextual(mediaType: string): boolean {
  return /^text\/|\+json$|\+xml$|^application\/(json|xml|yaml|x-yaml|x-diff|x-patch)$|svg/.test(
    mediaType,
  );
}

export function DiffView({ patch, label = 'Proposed changes' }: { patch: string; label?: string }) {
  return (
    // Scrollable regions must be reachable by keyboard.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <pre className="content diff" tabIndex={0} role="region" aria-label={label}>
      {patch
        .slice(0, MAX_PREVIEW_CHARS)
        .split('\n')
        .map((line, index) => (
          <span
            key={index}
            className={
              line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : undefined
            }
          >
            {line}
            {'\n'}
          </span>
        ))}
    </pre>
  );
}

export function TextView({ text, label }: { text: string; label: string }) {
  return (
    <>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <pre className="content" tabIndex={0} role="region" aria-label={label}>
        {text.slice(0, MAX_PREVIEW_CHARS)}
      </pre>
      {text.length > MAX_PREVIEW_CHARS ? <p className="meta">Preview truncated.</p> : null}
    </>
  );
}
