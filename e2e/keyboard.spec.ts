import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectAccessible, signIn } from './helpers';

async function tabTo(page: Page, name: string | RegExp, role: 'button' | 'link' = 'button') {
  const target = page.getByRole(role, { name });
  for (let presses = 0; presses < 40; presses++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((node) => node === document.activeElement)) return target;
  }
  throw new Error(`Could not reach ${name} with Tab`);
}

const isFocused = (target: Locator) => target.evaluate((node) => node === document.activeElement);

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

  test('add a connection and assign a knowledge source', async ({ page }) => {
    await signIn(page, 'Pat Platform', '/i/atlas-travel/admin/connections');
    await expect(page.getByRole('heading', { name: 'Knowledge sources' })).toBeVisible();

    const opener = await tabTo(page, 'Add connection');
    await page.keyboard.press('Enter');
    const add = page.getByRole('dialog', { name: 'Add connection' });
    // The dialog opens on its first field; the provider offered first is kept.
    await expect(add.getByLabel('Provider')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(add.getByLabel('Connection ID')).toBeFocused();
    await page.keyboard.type('keyboard-github');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Keyboard GitHub');
    await page.keyboard.press('Tab');
    await expect(add.getByLabel('API URL')).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.type('example-org');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Connection added.')).toBeVisible();
    await expect(add).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Keyboard GitHub' })).toBeVisible();

    await tabTo(page, 'Assign incident-history');
    await page.keyboard.press('Enter');
    const assign = page.getByRole('dialog', { name: 'Assign incident-history' });
    await expect(assign.getByLabel('Connection')).toBeFocused();
    const search = assign.getByLabel('Search tables');
    for (let presses = 0; presses < 6 && !(await isFocused(search)); presses++) {
      await page.keyboard.press('Tab');
    }
    await page.keyboard.type('incident');
    await expect(assign.getByText('1 table found')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(assign.getByRole('radio', { name: /incident_chunks/ })).toBeFocused();
    await page.keyboard.press('Space');
    const save = assign.getByRole('button', { name: 'Save assignment' });
    for (let presses = 0; presses < 10 && !(await isFocused(save)); presses++) {
      await page.keyboard.press('Tab');
    }
    await expect(save).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Assignment saved.')).toBeVisible();
    await expect(page.getByTestId('slot-knowledge-incident-history')).toContainText(
      'public.incident_chunks',
    );
    // Focus returns to the control that opened the dialog, which now offers a change.
    await expect(page.getByRole('button', { name: 'Change incident-history' })).toBeFocused();
    await expectAccessible(page);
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
    'admin/connections',
    'admin/models',
  ]) {
    await page.goto(`/i/atlas-travel/${path}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectAccessible(page);
  }
});
