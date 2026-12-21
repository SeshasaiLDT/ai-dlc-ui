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
  stale_approval: 'This approval changed since you opened it. Reload to see its current state.',
  approval_already_decided: 'This approval has already been decided.',
  approval_not_found: 'That approval was not found, or you do not have access to it.',
  validation_failed: 'The platform found errors in this configuration. Validate to see them.',
  stale_membership: 'This member was changed by someone else. Reload and try again.',
  membership_storage_failed:
    'The platform could not confirm the change. Reload the member before trying again.',
  configuration_storage_failed:
    'The platform could not confirm the activation. Reload to see the current revision.',
  cannot_modify_self: 'You cannot change your own membership.',
  invalid_role: 'That role cannot be assigned here.',
  audit_unavailable: 'The audit trail is unavailable, so nothing was changed.',
  routing_needs_input:
    'Auto needs more detail to run this. Choose an action and fill in its fields.',
  routing_unresolved: 'Auto could not tell which capability fits. Choose an action instead.',
  routing_unavailable: 'The capability Auto selected is not available right now.',
  routing_denied: 'Your account is not allowed to run what Auto selected.',
  routing_invalid: 'Auto could not understand that request. Rephrase it or choose an action.',
  connection_not_found: 'That connection was not found, or you do not have access to it.',
  connection_exists: 'A connection with that ID already exists. Choose another ID.',
  stale_connection:
    'Someone else changed this connection. Your changes were not saved. Reload to see the latest version.',
  invalid_provider: 'That provider is not available in this deployment.',
  invalid_settings: 'One of the provider settings is missing or not valid. Check each field.',
  invalid_secret_ref:
    'The secret name does not match what this provider expects. Check the connection ID.',
  invalid_access: 'That access level is not available for this provider.',
  invalid_initiative: 'One of the selected initiatives does not exist.',
  invalid_target: 'That target is not valid for this connection. Choose one from the list.',
  connection_disabled: 'This connection is disabled. Enable it before using it.',
  connection_not_assigned:
    'This connection is not available to this initiative. A platform administrator can add the initiative to it.',
  connection_read_only: 'This connection is read-only, so it cannot be assigned with write access.',
  write_policy_disabled:
    "This initiative's configuration does not allow writes to that system. Enable the write policy under Configuration first.",
  unknown_resource:
    "That resource is no longer part of this initiative's configuration. Reload the page.",
  provider_mismatch: 'That connection is for a different provider than this resource expects.',
  binding_isolation_conflict:
    'That knowledge location is already used with a different isolation choice. Choose the same isolation or another table.',
  stale_assignment:
    'Someone else changed this assignment. Nothing was saved. Reload to see the current assignment.',
  connection_in_use:
    'An initiative still uses this connection in a way this change would break. Remove or change that assignment first.',
  initiative_exists: 'An initiative with that ID already exists. Choose another ID.',
  initiative_disabled: 'This initiative has been deleted from active use.',
  invalid_confirmation: 'Type the initiative ID exactly to confirm deletion.',
  connection_test_failed:
    'The platform could not list targets with this connection. Test the connection to see why.',
  model_not_found: 'That model deployment was not found.',
  model_exists: 'A model deployment with that ID already exists. Choose another ID.',
  stale_model:
    'Someone else changed this model deployment. Your changes were not saved. Reload to see the latest version.',
  invalid_model: 'The platform did not accept this model deployment. Check each field.',
  model_inventory_unavailable:
    'The list of available models cannot be read in this deployment. Enter the identifier by hand.',
  validation_unavailable:
    'This deployment cannot test connections right now, so nothing was checked. Try again later or tell a platform administrator.',
  invalid_request: 'The platform did not accept this request. Check each field and try again.',
  network: 'The platform could not be reached. The outcome of the request is unknown.',
};

/** What a failed connection validation means and what to do next. Never provider text. */
const VALIDATION: Record<string, string> = {
  secret_not_found:
    'No secret with that name exists in AWS Secrets Manager. Create it under the secret name shown, then test again.',
  secret_access_denied:
    'The platform is not allowed to read that secret. Ask a cloud administrator to grant it read access.',
  secret_malformed:
    'The secret is not valid JSON. Store it as a JSON object with the required fields.',
  secret_unavailable: 'AWS Secrets Manager could not be reached. Try again shortly.',
  secret_missing_fields:
    'The secret does not hold the fields this provider needs. Add the required fields, then press Rotate credentials.',
  secret_endpoint_unbound:
    'The secret does not say which hosts it may be sent to. Add "allowed_hosts" to the secret with the host of this connection\'s URL, then test again.',
  endpoint_not_approved:
    'The host in this connection\'s URL is not listed in the secret\'s "allowed_hosts". Add the host to the secret, or correct the URL, then test again.',
  secret_initiatives_not_allowed:
    'The secret\'s "allowed_initiatives" does not cover every initiative this connection is offered to. Add the missing initiatives to the secret, or offer the connection to fewer initiatives, then test again.',
  credential_rejected:
    'The provider rejected the credential. Store a valid credential in the secret, then press Rotate credentials.',
  permission_denied:
    'The credential works but lacks the permissions this connection needs. Grant them at the provider.',
  endpoint_not_found:
    'The provider address did not answer as that provider. Check the URL settings.',
  endpoint_unreachable:
    'The platform could not reach the provider. Check the address and network access.',
  endpoint_timeout: 'The provider did not answer in time. Try again shortly.',
  unexpected_response:
    'The provider answered in a way the platform did not expect. Check the URL settings.',
  rate_limited: 'The provider is limiting requests right now. Wait a few minutes and test again.',
  probe_not_available: 'This provider cannot be tested from the console.',
};

export function describeValidation(code: string | null | undefined): string | null {
  if (!code) return null;
  return VALIDATION[code] ?? `The connection could not be validated (${code}).`;
}

/** Shown when a change was saved but the platform could not write its audit record. */
export const AUDIT_UNRECORDED =
  'The change was saved, but the audit trail did not record the outcome. Do not repeat it; tell a platform administrator.';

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
