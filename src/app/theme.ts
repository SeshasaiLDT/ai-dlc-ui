/**
 * Light and dark appearance. The choice is a browser preference, not account data, so it lives in
 * local storage and is shared by everyone who uses this browser. "system" follows the device.
 */
import { useSyncExternalStore } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
export const THEME_KEY = 'aidlc.theme';

const listeners = new Set<() => void>();

export function readPreference(): ThemePreference {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

const prefersDark = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

export function resolveTheme(preference: ThemePreference): 'light' | 'dark' {
  return preference === 'system' ? (prefersDark() ? 'dark' : 'light') : preference;
}

export function applyTheme(preference: ThemePreference): void {
  const resolved = resolveTheme(preference);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
}

export function setPreference(preference: ThemePreference): void {
  try {
    if (preference === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, preference);
  } catch {
    // Storage may be unavailable; the choice then lasts until the page is closed.
  }
  applyTheme(preference);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const query =
    typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
  const onSystem = () => {
    if (readPreference() === 'system') applyTheme('system');
  };
  query?.addEventListener?.('change', onSystem);
  return () => {
    listeners.delete(listener);
    query?.removeEventListener?.('change', onSystem);
  };
}

export function useTheme() {
  const preference = useSyncExternalStore(subscribe, readPreference);
  return [preference, setPreference] as const;
}
