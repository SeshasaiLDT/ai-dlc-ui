import { afterEach, describe, expect, it } from 'vitest';
import { applyTheme, readPreference, resolveTheme, setPreference, THEME_KEY } from './theme';

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe('theme', () => {
  it('follows the device until the person chooses', () => {
    expect(readPreference()).toBe('system');
    expect(resolveTheme('system')).toBe('light');
  });

  it('applies and remembers an explicit choice', () => {
    setPreference('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
    expect(readPreference()).toBe('dark');
    setPreference('system');
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });

  it('ignores a stored value it does not know', () => {
    localStorage.setItem(THEME_KEY, 'neon');
    expect(readPreference()).toBe('system');
    applyTheme('system');
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});
