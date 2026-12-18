/**
 * First end-to-end run against a deployed environment (docs/staging-delivery.md).
 *
 * Nothing here is doubled. It has not been run yet: the identity provider's sign-in page is
 * outside this repository, so the three selectors in `signIn` are the most likely thing to
 * need adjusting on the first run.
 */
import { expect, test, type Page } from '@playwright/test';

const env = (name: string) => process.env[name]!;
const INITIATIVE = env('AIDLC_STAGING_INITIATIVE');

async function signIn(page: Page) {
  await page.goto('/initiatives');
  await page.getByRole('button', { name: /sign in/i }).click();
  // The identity provider's hosted page (Cognito managed login for prototype staging).
  await page.locator('input[name="username"]:visible').fill(env('AIDLC_STAGING_USER'));
  await page.locator('input[name="password"]:visible').fill(env('AIDLC_STAGING_PASSWORD'));
  await page.locator('[type="submit"]:visible').first().click();
  await page.waitForURL((url) => url.origin === new URL(env('AIDLC_STAGING_URL')).origin);
}

test('the deployed console identifies its build', async ({ request }) => {
  const response = await request.get('/build.json');
  expect(response.status()).toBe(200);
  const build = await response.json();
  expect(build.build_id).toMatch(/^[0-9a-f]{40}$/);
  expect(build.platform_revision).toMatch(/^[0-9a-f]{40}$/);
});

test('the API refuses a request without a session', async ({ request }) => {
  const response = await request.post('/invocations', {
    data: { operation: 'initiative.list', request: {} },
  });
  expect(response.status()).toBe(401);
});

test('a member signs in, runs an investigation through a hosted agent and reads the result', async ({
  page,
}) => {
  await signIn(page);
  const initiative = page.getByRole('link', { name: new RegExp(INITIATIVE, 'i') });
  await expect(initiative.first()).toBeVisible();
  await initiative.first().click();

  await page.getByRole('button', { name: 'New workspace' }).click();
  await page.getByLabel('Name').fill(`Staging check ${new Date().toISOString()}`);
  await page.getByRole('button', { name: 'Create workspace' }).click();

  await page.getByRole('link', { name: 'New chat' }).click();
  await page.getByLabel('Message AI-DLC').fill('Summarise how this system is structured.');
  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.getByLabel('Investigate', { exact: true }).check();
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page).toHaveURL(/\/chat\/[^/]+\/[^/]+$/);

  // A finished state, whichever it is, is reported plainly. With an empty knowledge store the
  // honest outcome is a completed task that says the evidence was insufficient.
  const status = page.locator('.turn-status .badge');
  await expect(status.filter({ hasText: /Completed|Failed/ })).toBeVisible({ timeout: 8 * 60_000 });
  await expect(status.filter({ hasText: 'Completed' })).toBeVisible();

  // The conversation survives a reload: it is read back from the platform, not from page state.
  await page.reload();
  await expect(status.filter({ hasText: 'Completed' })).toBeVisible();
});
