import { expect, test, type Page } from '@playwright/test';
import { expectAccessible, signIn } from './helpers';

async function tabTo(page: Page, name: string | RegExp, role: 'button' | 'link' = 'button') {
  const target = page.getByRole(role, { name });
  for (let presses = 0; presses < 40; presses++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((node) => node === document.activeElement)) return target;
  }
  throw new Error(`Could not reach ${name} with Tab`);
}

test.describe('keyboard only', () => {
  test.skip(({ isMobile }) => isMobile, 'hardware keyboard check');

  test('create a workspace; the dialog holds focus and returns it', async ({ page }) => {
    await signIn(page, 'Dana Developer', '/i/atlas-travel/workspaces');
    await expect(page.getByRole('heading', { name: 'Workspaces' })).toBeVisible();

    const opener = await tabTo(page, 'New workspace');
    const outline = await opener.evaluate((node) => getComputedStyle(node).outlineStyle);
    expect(outline).toBe('solid');
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'New workspace' });
    await expect(page.getByLabel('Name')).toBeFocused();

    for (let presses = 0; presses < 8; presses++) {
      await page.keyboard.press('Tab');
      // Focus may pass through the browser chrome (body), never into the page behind.
      expect(
        await page.evaluate(
          () =>
            document.activeElement === document.body || !!document.activeElement?.closest('dialog'),
        ),
      ).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();

    await page.keyboard.press('Enter');
    await page.keyboard.type('Keyboard only');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Keyboard only' })).toBeVisible();
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page).toHaveTitle('Workspace · AI-DLC');
  });

  test('reject an approval', async ({ page }) => {
    await signIn(page, 'Riley Admin', '/i/atlas-travel/approvals?approval=approval-push');
    await expect(page.getByRole('region', { name: 'Proposed changes' })).toBeVisible();
    await tabTo(page, 'Reject');
    await page.keyboard.press('Enter');
    await tabTo(page, 'Confirm rejection');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('decision-record')).toContainText('Rejected by riley');
  });

  test('skip link reaches the main content', async ({ page }) => {
    await signIn(page, 'Dana Developer', '/i/atlas-travel/workspaces');
    await expect(page.getByRole('heading', { name: 'Workspaces' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Workspaces' })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
  });
});

test('reflows at 320 CSS pixels', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await signIn(page, 'Riley Admin', '/i/atlas-travel/workspaces');
  for (const path of [
    'workspaces',
    'chat',
    'chat/ws-release/sess-consent',
    'tasks',
    'approvals?approval=approval-push',
    'workspaces/ws-release/tasks/task-partial',
    'workspaces/ws-release/artifacts/artifact-diff',
    'admin',
  ]) {
    await page.goto(`/i/atlas-travel/${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectAccessible(page);
  }
});
