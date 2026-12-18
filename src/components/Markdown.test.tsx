import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Markdown, parseBlocks, safeHref } from './Markdown';

describe('Markdown', () => {
  it('renders structure as elements', () => {
    render(
      <Markdown
        text={'## Plan\n\nFirst **bold** and `code`.\n\n- one\n- two\n\n1. a\n2. b\n\n> quoted'}
      />,
    );
    expect(screen.getByText('Plan')).toBeInTheDocument();
    expect(screen.getByText('bold').tagName).toBe('STRONG');
    expect(screen.getByText('code').tagName).toBe('CODE');
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('quoted').tagName).toBe('BLOCKQUOTE');
  });

  it('never turns content into HTML', () => {
    const { container } = render(
      <Markdown text={'<script>alert(1)</script> <img src=x onerror=alert(1)> <b>x</b>'} />,
    );
    expect(container.querySelector('script, img, b')).toBeNull();
    expect(container).toHaveTextContent('<script>alert(1)</script>');
  });

  it('links only to http, https and mailto destinations', () => {
    expect(safeHref('https://example.com/a')).toBe('https://example.com/a');
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('data:text/html,x')).toBeNull();
    render(<Markdown text={'[ok](https://example.com) [bad](javascript:alert(1))'} />);
    const link = screen.getByRole('link', { name: /ok/ });
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.queryByRole('link', { name: /bad/ })).not.toBeInTheDocument();
    expect(screen.getByText(/\[bad\]/)).toBeInTheDocument();
  });

  it('shows fenced code verbatim in a keyboard-reachable region and keeps unknown brackets', () => {
    render(<Markdown text={'```ts\nconst a = <b>1</b>;\n```\n\nsee [nothing]'} />);
    const region = screen.getByRole('region', { name: 'Code, ts' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toHaveTextContent('const a = <b>1</b>;');
    expect(screen.getByText(/see \[nothing\]/)).toBeInTheDocument();
  });

  it('turns only known evidence markers into citations', async () => {
    const onCite = vi.fn();
    render(
      <Markdown text="Seen in [ev-1] but not [ev-9]." cites={new Set(['ev-1'])} onCite={onCite} />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Source ev-1' }));
    expect(onCite).toHaveBeenCalledWith('ev-1');
    expect(screen.queryByRole('button', { name: 'Source ev-9' })).not.toBeInTheDocument();
  });

  it('parses an unterminated fence without losing text', () => {
    expect(parseBlocks('```\nabc')).toEqual([{ type: 'code', language: '', text: 'abc' }]);
  });
});
