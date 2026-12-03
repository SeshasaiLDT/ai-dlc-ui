import { PlatformError } from './errors';
import type { OperationName, Operations } from './types';

export interface Envelope {
  operation: string;
  request: object;
}

export interface Transport {
  send(envelope: Envelope, token: string): Promise<{ status: number; body: unknown }>;
}

/** One sign-in. Signing in again, even as the same user, is a different binding. */
export interface SessionBinding {
  readonly token: string;
  isCurrent(): boolean;
}

export interface Call {
  <K extends OperationName>(
    operation: K,
    request: Operations[K]['request'],
  ): Promise<Operations[K]['response']>;
  /** The sign-in this was made for has ended or been replaced. Nothing more will be sent. */
  ended(): boolean;
}

export function httpTransport(url: string, fetcher: typeof fetch = fetch): Transport {
  return {
    async send(envelope, token) {
      let response: Response;
      try {
        response = await fetcher(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(envelope),
          credentials: 'same-origin',
          redirect: 'error',
        });
      } catch {
        throw new PlatformError(0, 'network');
      }
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        // A non-JSON answer is never treated as success.
        if (response.ok) throw new PlatformError(502, 'invalid_response');
      }
      return { status: response.status, body };
    },
  };
}

/**
 * A `Call` belongs to the sign-in it was made for. Work that spans several requests keeps using
 * the same one, so it can never continue with another account's credential.
 */
export function createCall(
  transport: Transport,
  session: SessionBinding | null,
  onUnauthenticated: (session: SessionBinding) => void,
): Call {
  const ended = () => !session?.isCurrent();
  const send = async (operation: OperationName, request: object) => {
    if (!session || ended()) throw new PlatformError(401, 'session_ended');
    const { status, body } = await transport.send({ operation, request }, session.token);
    if (status === 200 && body && typeof body === 'object') return body;
    // A late rejection of an earlier sign-in says nothing about the present one.
    if (status === 401 && !ended()) onUnauthenticated(session);
    const code = (body as { error?: unknown } | null)?.error;
    throw new PlatformError(status, typeof code === 'string' ? code : 'unexpected_response');
  };
  return Object.assign(send, { ended }) as Call;
}
