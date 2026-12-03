import { defineConfig, devices } from '@playwright/test';

/**
 * Drives the platform-mode UI against the real platform services (scripts/local-platform).
 * Requires AIDLC_PLATFORM_DIR, and AIDLC_PYTHON if `python3` cannot import the platform.
 */
if (!process.env.AIDLC_PLATFORM_DIR) throw new Error('Set AIDLC_PLATFORM_DIR');

const API = 'http://127.0.0.1:8089';
const UI = 'http://127.0.0.1:4318';

export default defineConfig({
  testDir: 'e2e-platform',
  workers: 1,
  reporter: 'list',
  use: { baseURL: UI, trace: 'retain-on-failure', ...devices['Desktop Chrome'] },
  webServer: [
    {
      command: `"${process.env.AIDLC_PYTHON ?? 'python3'}" scripts/local-platform/serve.py`,
      url: `${API}/ping`,
      reuseExistingServer: false,
    },
    {
      command: 'npx vite --host 127.0.0.1 --port 4318 --strictPort',
      url: UI,
      env: { AIDLC_PLATFORM_TARGET: API, VITE_AUTH_MODE: 'dev-token' },
      reuseExistingServer: false,
    },
  ],
});
