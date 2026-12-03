import { devTokenAuth, oidcAuth, unconfiguredAuth } from './auth/adapters';
import { httpTransport } from './platform/client';
import type { Runtime } from './runtime';

/** The production composition. It contains no fixtures and no way to simulate success. */
export function createPlatformRuntime(env: ImportMetaEnv): Runtime {
  const authority = env.VITE_OIDC_AUTHORITY as string | undefined;
  const clientId = env.VITE_OIDC_CLIENT_ID as string | undefined;
  const auth =
    env.DEV && env.VITE_AUTH_MODE === 'dev-token'
      ? devTokenAuth()
      : authority && clientId
        ? oidcAuth({ authority, clientId, scope: env.VITE_OIDC_SCOPE as string | undefined })
        : unconfiguredAuth();
  return {
    mode: 'platform',
    transport: httpTransport((env.VITE_PLATFORM_URL as string | undefined) ?? '/invocations'),
    auth,
    ext: {},
  };
}
