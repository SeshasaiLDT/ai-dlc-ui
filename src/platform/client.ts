import { PlatformError } from './errors';
import type { OperationName, Operations } from './types';

export interface Envelope {
  operation: string;
  request: object;
}

export interface Transport {
  send(envelope: Envelope, token: string): Promise<{ status: number; body: unknown }>;
}

export type Call = <K extends OperationName>(
  operation: K,
  request: Operations[K]['request'],
) => Promise<Operations[K]['response']>;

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

export function createCall(
  transport: Transport,
  getToken: () => string | null,
  onUnauthenticated: () => void,
): Call {
  return async (operation, request) => {
    const token = getToken();
    if (!token) {
      onUnauthenticated();
      throw new PlatformError(401, 'authentication_failed');
    }
    const { status, body } = await transport.send({ operation, request }, token);
    if (status === 200 && body && typeof body === 'object') return body as never;
    if (status === 401) onUnauthenticated();
    const code = (body as { error?: unknown } | null)?.error;
    throw new PlatformError(status, typeof code === 'string' ? code : 'unexpected_response');
  };
}
