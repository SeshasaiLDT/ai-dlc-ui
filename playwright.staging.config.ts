import { defineConfig, devices } from '@playwright/test';

/**
 * Drives a deployed environment in a real browser: real sign-in, real API, real agents and
 * models. It starts nothing locally and changes data in that environment (a workspace and a
 * task), so it runs only when asked for by name, with authorization for the environment.
 * See docs/staging-delivery.md.
 */
const url = process.env.AIDLC_STAGING_URL;
if (!url?.startsWith('https://')) throw new Error('Set AIDLC_STAGING_URL to the https console URL');
for (const name of ['AIDLC_STAGING_USER', 'AIDLC_STAGING_PASSWORD', 'AIDLC_STAGING_INITIATIVE']) {
  if (!process.env[name]) throw new Error(`Set ${name}`);
}

export default defineConfig({
  testDir: 'e2e-staging',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  // One model-backed task can take minutes in a deployed environment.
  timeout: 10 * 60_000,
  reporter: 'list',
  use: {
    baseURL: url,
    trace: 'off', // traces would record the sign-in form and the session's token
    screenshot: 'off',
    video: 'off',
    ...devices['Desktop Chrome'],
  },
});
