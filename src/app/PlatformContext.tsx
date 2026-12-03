import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AuthSession } from '../auth/types';
import { createCall, type Call, type SessionBinding } from '../platform/client';
import { PlatformError } from '../platform/errors';
import type { Runtime } from '../runtime';

export type SessionState =
  | { status: 'loading' }
  | { status: 'anonymous'; reason?: 'expired' | 'signed_out' | 'failed' }
  | { status: 'authenticated'; session: AuthSession };

interface PlatformValue {
  runtime: Runtime;
  state: SessionState;
  call: Call;
  signIn(options: { returnTo: string; credential?: string }): Promise<void>;
  completeSignIn(): Promise<string>;
  signOut(): Promise<void>;
}

const Context = createContext<PlatformValue | null>(null);

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Only a read that may not have reached the platform is retried, once.
        retry: (count, error) => error instanceof PlatformError && error.status === 0 && count < 1,
        refetchOnWindowFocus: false,
        staleTime: 5_000,
      },
      mutations: { retry: false },
    },
  });
}

export function PlatformProvider({ runtime, children }: { runtime: Runtime; children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  const current = useRef<SessionBinding | null>(null);
  const [binding, setBinding] = useState<SessionBinding | null>(null);

  const adopt = useCallback(
    (next: SessionState) => {
      let nextBinding: SessionBinding | null = null;
      if (next.status === 'authenticated') {
        const created: SessionBinding = {
          token: next.session.token,
          isCurrent: () => current.current === created,
        };
        nextBinding = created;
      }
      // Nothing fetched for one sign-in may be shown to another.
      if (current.current || nextBinding) queryClient.clear();
      current.current = nextBinding;
      setBinding(nextBinding);
      setState(next);
    },
    [queryClient],
  );

  const expire = useCallback(() => {
    if (!current.current) return;
    void runtime.auth.signOut();
    adopt({ status: 'anonymous', reason: 'expired' });
  }, [adopt, runtime]);

  useEffect(() => {
    let live = true;
    runtime.auth.restore().then(
      (session) => {
        // A sign-in that completed meanwhile (the redirect callback) takes precedence.
        if (live && !current.current) {
          adopt(session ? { status: 'authenticated', session } : { status: 'anonymous' });
        }
      },
      () => live && adopt({ status: 'anonymous', reason: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [adopt, runtime]);

  const expiresAt = state.status === 'authenticated' ? state.session.expiresAt : undefined;
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(expire, Math.max(0, Math.min(expiresAt - Date.now(), 2 ** 31 - 1)));
    return () => clearTimeout(timer);
  }, [expiresAt, expire]);

  const call = useMemo(
    () => createCall(runtime.transport, binding, expire),
    [runtime, binding, expire],
  );

  const value = useMemo<PlatformValue>(
    () => ({
      runtime,
      state,
      call,
      async signIn(options) {
        const session = await runtime.auth.signIn(options);
        if (session) adopt({ status: 'authenticated', session });
      },
      async completeSignIn() {
        if (!runtime.auth.completeSignIn) throw new Error('unsupported');
        const { session, returnTo } = await runtime.auth.completeSignIn();
        adopt({ status: 'authenticated', session });
        return returnTo;
      },
      async signOut() {
        await runtime.auth.signOut();
        adopt({ status: 'anonymous', reason: 'signed_out' });
      },
    }),
    [runtime, state, call, adopt],
  );

  return (
    <QueryClientProvider client={queryClient}>
      <Context.Provider value={value}>{children}</Context.Provider>
    </QueryClientProvider>
  );
}

export function usePlatform(): PlatformValue {
  const value = useContext(Context);
  if (!value) throw new Error('PlatformProvider is missing');
  return value;
}

export function useSession(): AuthSession {
  const { state } = usePlatform();
  if (state.status !== 'authenticated') throw new Error('Not inside a protected route');
  return state.session;
}
