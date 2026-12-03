export interface AuthSession {
  /** Bearer credential the platform validates. Never logged or placed in a URL. */
  token: string;
  /** Stable identity key, used only to scope local caches. Grants nothing. */
  subject: string;
  displayName: string;
  /** Epoch milliseconds. */
  expiresAt?: number;
}

export interface DemoChoice {
  id: string;
  label: string;
  description: string;
}

export interface AuthAdapter {
  kind: 'oidc' | 'demo' | 'dev-token' | 'unconfigured';
  choices?: DemoChoice[];
  restore(): Promise<AuthSession | null>;
  /** Resolves with a session, or `null` when the browser is redirecting to a provider. */
  signIn(options: { returnTo: string; credential?: string }): Promise<AuthSession | null>;
  completeSignIn?(): Promise<{ session: AuthSession; returnTo: string }>;
  signOut(): Promise<void>;
}

/** Only same-application paths may be used as a post-sign-in destination. */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return '/initiatives';
  }
  return value.startsWith('/signin') ? '/initiatives' : value;
}
