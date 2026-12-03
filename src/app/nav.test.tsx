import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CAPABILITIES, capabilityLabel } from './capabilities';
import { ContextBar } from './ContextBar';
import { adminNav, everydayNav, initiativePath } from './nav';

describe('information architecture', () => {
  it('keeps everyday and administration destinations separate', () => {
    const everyday = everydayNav.map((item) => item.path);
    for (const item of adminNav) {
      expect(item.path.startsWith('admin')).toBe(true);
      expect(everyday).not.toContain(item.path);
    }
  });

  it('never exposes agent or protocol terms in navigation or capability names', () => {
    const labels = [
      ...everydayNav.map((item) => item.label),
      ...adminNav.map((item) => item.label),
      ...CAPABILITIES.map(capabilityLabel),
    ];
    expect(labels.join(' ')).not.toMatch(/agent|a2a|mcp|orchestrat|invocation/i);
  });

  it('scopes every destination to an initiative', () => {
    expect(initiativePath('atlas travel', 'workspaces')).toBe('/i/atlas%20travel/workspaces');
  });

  it('states the active initiative and workspace', () => {
    render(<ContextBar initiative="Atlas Travel" workspace="Release 4" />);
    expect(screen.getByTestId('active-initiative')).toHaveTextContent('Atlas Travel');
    expect(screen.getByTestId('active-workspace')).toHaveTextContent('Release 4');
  });
});
