export class PlatformError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.name = 'PlatformError';
    this.status = status;
    this.code = code;
  }

  /** The request may or may not have taken effect on the server. Never blindly repeat a write. */
  get outcomeUnknown(): boolean {
    return this.status === 0 || this.status === 502 || this.status === 504;
  }
}

const MESSAGES: Record<string, string> = {
  authentication_failed: 'Your session is no longer valid. Sign in again.',
  session_ended: 'Your sign-in ended before this was finished.',
  authorization_failed: 'The platform did not authorize this for your account.',
  self_approval_denied: 'You cannot approve something you created.',
  stale_revision: 'Someone else changed this. Reload to see the latest version.',
  workspace_archived: 'This workspace is archived and read-only.',
  agent_not_found: 'No capability is currently available to run this.',
  execution_busy: 'This task is already being worked on.',
  network: 'The platform could not be reached. The outcome of the request is unknown.',
};

export function describeError(error: unknown): string {
  if (!(error instanceof PlatformError)) return 'Something went wrong.';
  if (MESSAGES[error.code]) return MESSAGES[error.code];
  if (error.status === 404) return 'Not found, or you do not have access to it.';
  if (error.code.endsWith('_not_configured')) {
    return `This deployment has not configured that service (${error.code}).`;
  }
  if (error.outcomeUnknown) return MESSAGES.network;
  return `The platform rejected the request (${error.code}).`;
}
