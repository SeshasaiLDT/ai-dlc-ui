import { defineConfig, devices } from '@playwright/test';

/**
 * Full-stack suite: the real UI against the real platform host, orchestrator, persisted task flow
 * and hosted capability agents. Needs AIDLC_PLATFORM_DIR (a checkout of ai-dlc-platform with its
 * `.venv`, or AIDLC_PYTHON pointing at a Python that can import it). See docs/full-stack-e2e.md.
 */
if (!process.env.AIDLC_PLATFORM_DIR) throw new Error('Set AIDLC_PLATFORM_DIR');

const API = 'http://127.0.0.1:8090';
const UI = 'http://127.0.0.1:4319';
const python = process.env.AIDLC_PYTHON ?? `${process.env.AIDLC_PLATFORM_DIR}/.venv/bin/python`;

export default defineConfig({
  testDir: 'e2e-fullstack',
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  reporter: 'list',
  use: { baseURL: UI, trace: 'retain-on-failure', ...devices['Desktop Chrome'] },
  webServer: [
    {
      command: `"${python}" "${process.env.AIDLC_PLATFORM_DIR}/scripts/fullstack_server.py" --port 8090`,
      url: `${API}/ping`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'npx vite --host 127.0.0.1 --port 4319 --strictPort',
      url: UI,
      env: { AIDLC_PLATFORM_TARGET: API, VITE_AUTH_MODE: 'dev-token' },
      reuseExistingServer: false,
    },
  ],
});
