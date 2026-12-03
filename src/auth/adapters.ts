import { UserManager, WebStorageStateStore, type User } from 'oidc-client-ts';
import { safeReturnTo, type AuthAdapter, type AuthSession } from './types';

export interface OidcSettings {
  authority: string;
  clientId: string;
  scope?: string;
}

function fromUser(user: User): AuthSession {
  return {
    token: user.access_token,
    subject: user.profile.sub,
    displayName: user.profile.name ?? user.profile.email ?? user.profile.sub,
    expiresAt: user.expires_at ? user.expires_at * 1000 : undefined,
  };
}

/** OpenID Connect authorization code flow with PKCE. A public client: there is no secret. */
export function oidcAuth(settings: OidcSettings): AuthAdapter {
  const manager = new UserManager({
    authority: settings.authority,
    client_id: settings.clientId,
    redirect_uri: `${window.location.origin}/signin/callback`,
    post_logout_redirect_uri: `${window.location.origin}/signin`,
    response_type: 'code',
    scope: settings.scope ?? 'openid profile email',
    userStore: new WebStorageStateStore({ store: window.sessionStorage }),
    automaticSilentRenew: false,
  });
  return {
    kind: 'oidc',
    async restore() {
      const user = await manager.getUser();
      return user && !user.expired ? fromUser(user) : null;
    },
    async signIn({ returnTo }) {
      await manager.signinRedirect({ state: { returnTo } });
      return null;
    },
    async completeSignIn() {
      const user = await manager.signinRedirectCallback();
      const state = user.state as { returnTo?: string } | undefined;
      return { session: fromUser(user), returnTo: safeReturnTo(state?.returnTo) };
    },
    async signOut() {
      await manager.removeUser();
    },
  };
}

const DEV_KEY = 'aidlc.dev-token';

/**
 * For `npm run dev` against a locally run platform only: the developer pastes their own
 * credential. The platform still validates it. Not reachable from a production build.
 */
export function devTokenAuth(): AuthAdapter {
  // Different tokens may be different accounts, which must not share local recovery state.
  const session = async (token: string): Promise<AuthSession> => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    const id = [...new Uint8Array(digest, 0, 8)].map((b) => b.toString(16).padStart(2, '0'));
    return { token, subject: `dev-token:${id.join('')}`, displayName: 'Developer token' };
  };
  return {
    kind: 'dev-token',
    async restore() {
      const token = sessionStorage.getItem(DEV_KEY);
      return token ? session(token) : null;
    },
    async signIn({ credential }) {
      if (!credential?.trim()) return null;
      sessionStorage.setItem(DEV_KEY, credential.trim());
      return session(credential.trim());
    },
    async signOut() {
      sessionStorage.removeItem(DEV_KEY);
    },
  };
}

export function unconfiguredAuth(): AuthAdapter {
  return {
    kind: 'unconfigured',
    restore: async () => null,
    signIn: async () => null,
    signOut: async () => {},
  };
}
