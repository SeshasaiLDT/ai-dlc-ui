import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CAPABILITIES, capabilityLabel } from './capabilities';
import { ContextBar } from './ContextBar';
import { adminNav, adminNavFor, everydayNav, initiativePath } from './nav';

describe('information architecture', () => {
  it('keeps everyday and administration destinations separate', () => {
    const everyday = everydayNav.map((item) => item.path);
    for (const item of adminNav) {
      expect(item.path.replace(/^\//, '').startsWith('admin')).toBe(true);
      expect(everyday).not.toContain(item.path);
    }
  });

  it('lists each administration destination only for the access the server granted', () => {
    const labels = (access: { admin: boolean; connections: boolean }) =>
      adminNavFor(access).map((item) => item.label);
    expect(labels({ admin: true, connections: true })).toEqual([
      'Configuration',
      'Connections',
      'Models',
      'Audit history',
    ]);
    // A platform that predates connections grants only the earlier destinations.
    expect(labels({ admin: true, connections: false })).toEqual(['Configuration', 'Audit history']);
    expect(labels({ admin: false, connections: true })).toEqual(['Connections', 'Models']);
    expect(labels({ admin: false, connections: false })).toEqual([]);
    expect(adminNavFor({ admin: true, connections: true, platformAdmin: true }).at(-1)?.label).toBe(
      'Manage initiatives',
    );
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
