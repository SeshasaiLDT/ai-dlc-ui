import { defineConfig, devices } from '@playwright/test';

const PORT = 4317;
const OIDC_PORT = 4319;

/** Runs against the production-style demo build. All responses come from in-browser fixtures. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: `npm run build:demo && npx vite preview --mode demo --outDir dist-demo --host 127.0.0.1 --port ${PORT} --strictPort`,
      url: `http://127.0.0.1:${PORT}`,
      reuseExistingServer: false,
    },
    {
      // Platform mode with an identity provider the test impersonates (e2e/oidc.spec.ts).
      command: `npx vite --host 127.0.0.1 --port ${OIDC_PORT} --strictPort`,
      url: `http://127.0.0.1:${OIDC_PORT}`,
      env: {
        VITE_OIDC_AUTHORITY: `http://127.0.0.1:${OIDC_PORT}/idp`,
        VITE_OIDC_CLIENT_ID: 'aidlc-ui-test',
      },
      reuseExistingServer: false,
    },
  ],
});
