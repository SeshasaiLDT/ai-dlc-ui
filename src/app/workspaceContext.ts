import { useCallback, useSyncExternalStore } from 'react';
import { useSession } from './PlatformContext';

export interface CurrentWorkspace {
  id: string;
  name: string;
}

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/**
 * The workspace last opened in an initiative, per signed-in subject and browser tab. It is a
 * navigation preference only; the platform re-checks access whenever it is used.
 */
export function useCurrentWorkspace(initiativeId: string) {
  const { subject } = useSession();
  const key = `aidlc.workspace.${JSON.stringify([subject, initiativeId])}`;
  const raw = useSyncExternalStore(subscribe, () => sessionStorage.getItem(key));
  const current = raw ? (JSON.parse(raw) as CurrentWorkspace) : null;
  const setCurrent = useCallback(
    (next: CurrentWorkspace | null) => {
      if (next) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
      listeners.forEach((listener) => listener());
    },
    [key],
  );
  return [current, setCurrent] as const;
}
