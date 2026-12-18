/**
 * A small, safe Markdown renderer for agent and user text. Nothing is ever parsed as HTML: every
 * piece of text reaches the page as a React text node, links are limited to http, https and
 * mailto, and no image, script or style source can be introduced by content.
 *
 * Supported: paragraphs, headings, bullet and numbered lists, block quotes, fenced code, inline
 * code, bold, italic, links, and citation markers such as [ev-1] that name known evidence.
 */
import { Fragment, useState, type ReactNode } from 'react';

type Block =
  | { type: 'p'; text: string }
  | { type: 'heading'; level: number; text: string }
  | { type: 'ul' | 'ol'; items: string[] }
  | { type: 'quote'; text: string }
  | { type: 'code'; language: string; text: string }
  | { type: 'hr' };

const FENCE = /^```\s*([\w+#.-]*)\s*$/;

export function parseBlocks(source: string): Block[] {
  const lines = source.replaceAll('\r\n', '\n').split('\n');
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'p', text: paragraph.join(' ') });
    paragraph = [];
  };
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const fence = FENCE.exec(line.trim());
    if (fence) {
      flush();
      const body: string[] = [];
      index++;
      while (index < lines.length && !FENCE.test(lines[index].trim())) body.push(lines[index++]);
      blocks.push({ type: 'code', language: fence[1], text: body.join('\n') });
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2].trim() });
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      blocks.push({ type: 'hr' });
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      flush();
      const type = bullet ? 'ul' : 'ol';
      const last = blocks.at(-1);
      const item = (bullet ?? numbered)![1];
      if (last?.type === type) last.items.push(item);
      else blocks.push({ type, items: [item] });
      continue;
    }
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      flush();
      const last = blocks.at(-1);
      if (last?.type === 'quote') last.text += ` ${quote[1]}`;
      else blocks.push({ type: 'quote', text: quote[1] });
      continue;
    }
    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}

const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

export function safeHref(value: string): string | null {
  try {
    const url = new URL(value);
    return SAFE_PROTOCOLS.has(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

interface Options {
  /** Evidence IDs a [marker] may cite. Anything else in brackets stays plain text. */
  cites?: ReadonlySet<string>;
  onCite?: (id: string) => void;
}

const INLINE =
  /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*)|(\[[^\]\n]+\]\([^)\s]+\))|(\[[A-Za-z0-9._-]+\])/g;

export function renderInline(text: string, options: Options = {}): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(INLINE)) {
    const [token] = match;
    if (match.index > last) out.push(text.slice(last, match.index));
    last = match.index + token.length;
    if (match[1]) {
      out.push(<code key={key++}>{token.slice(1, -1)}</code>);
    } else if (match[2]) {
      out.push(<strong key={key++}>{renderInline(token.slice(2, -2), options)}</strong>);
    } else if (match[3]) {
      out.push(<em key={key++}>{renderInline(token.slice(1, -1), options)}</em>);
    } else if (match[4]) {
      const parts = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)!;
      const href = safeHref(parts[2]);
      out.push(
        href ? (
          <a key={key++} href={href} rel="noopener noreferrer" target="_blank">
            {parts[1]}
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        ) : (
          // An unsafe or malformed destination is shown as the text it was written as.
          token
        ),
      );
    } else {
      const id = token.slice(1, -1);
      if (options.cites?.has(id)) {
        out.push(
          <button
            key={key++}
            type="button"
            className="cite"
            aria-label={`Source ${id}`}
            onClick={() => options.onCite?.(id)}
          >
            {id}
          </button>,
        );
      } else out.push(token);
    }
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function CodeBlock({ language, text }: { language: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const label = language ? `Code, ${language}` : 'Code';
  return (
    <div className="code-block">
      <div className="code-head">
        <span>{language || 'text'}</span>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            void navigator.clipboard?.writeText(text).then(() => setCopied(true));
          }}
        >
          {copied ? 'Copied' : 'Copy'}
          <span className="visually-hidden"> code</span>
        </button>
      </div>
      {/* Scrollable regions must be reachable by keyboard. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <pre tabIndex={0} role="region" aria-label={label}>
        <code>{text}</code>
      </pre>
    </div>
  );
}

export function Markdown({ text, cites, onCite }: { text: string } & Options) {
  const options = { cites, onCite };
  return (
    <div className="markdown">
      {parseBlocks(text).map((block, index) => {
        switch (block.type) {
          case 'p':
            return <p key={index}>{renderInline(block.text, options)}</p>;
          case 'heading':
            // Headings inside a message are emphasis, so they never disturb the page outline.
            return (
              <p key={index} className={`md-heading md-h${Math.min(block.level, 3)}`}>
                <strong>{renderInline(block.text, options)}</strong>
              </p>
            );
          case 'ul':
            return (
              <ul key={index}>
                {block.items.map((item, at) => (
                  <li key={at}>{renderInline(item, options)}</li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={index}>
                {block.items.map((item, at) => (
                  <li key={at}>{renderInline(item, options)}</li>
                ))}
              </ol>
            );
          case 'quote':
            return <blockquote key={index}>{renderInline(block.text, options)}</blockquote>;
          case 'code':
            return <CodeBlock key={index} language={block.language} text={block.text} />;
          case 'hr':
            return <hr key={index} />;
          default:
            return <Fragment key={index} />;
        }
      })}
    </div>
  );
}
