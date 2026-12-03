import type { AuthAdapter } from './auth/types';
import type { Transport } from './platform/client';
import type { Extensions } from './platform/extensions';

/** Everything that differs between talking to a platform and running the fixture demo. */
export interface Runtime {
  mode: 'platform' | 'demo';
  transport: Transport;
  auth: AuthAdapter;
  ext: Extensions;
}
