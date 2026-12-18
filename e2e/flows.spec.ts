import { expect, test } from '@playwright/test';
import { expectAccessible, offline, openSidebar, sendMessage, signIn } from './helpers';

test('sign in, choose an initiative, converse, reopen the conversation and inspect a result', async ({
  page,
}) => {
  const external = await offline(page);
  await page.goto('/initiatives');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Dana Developer' }).click();
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Atlas Travel' }).click();
  // The conversation is the home of the console.
  await expect(page).toHaveURL(/\/i\/atlas-travel\/chat/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'What should we work on?' }),
  ).toBeVisible();
  await expect(page.getByTestId('active-initiative')).toHaveText('Atlas Travel');
  await expect(page.getByTestId('active-workspace')).toHaveText('Itinerary sharing release');
  await expectAccessible(page);

  await sendMessage(page, 'Why does sharing skip consent?', { action: 'Investigate' });
  await expect(page).toHaveURL(/\/chat\/ws-release\/session-/);
  await expect(page.getByLabel('You').last()).toHaveText('Why does sharing skip consent?');
  await expect(page.locator('.turn-status .badge', { hasText: 'Completed' }).last()).toBeVisible();
  await expectAccessible(page);
  const conversationUrl = page.url();

  await page.reload();
  await expect(page.getByLabel('You').last()).toHaveText('Why does sharing skip consent?');
  await expect(page.getByTestId('active-workspace')).toHaveText('Itinerary sharing release');
  await expectAccessible(page);

  // History lists it, and opening it from there shows the same conversation.
  await page.goto('/i/atlas-travel/chat?workspace=ws-release');
  await openSidebar(page);
  await page
    .getByRole('navigation', { name: 'Conversations' })
    .getByRole('link', { name: 'Why does sharing skip consent?' })
    .first()
    .click();
  await expect(page.getByLabel('You').last()).toHaveText('Why does sharing skip consent?');
  await expect(page).toHaveURL(/\/chat\/ws-release\/session-/);
  expect(conversationUrl).toMatch(/\/chat\/ws-release\/session-/);

  // The artifact the platform published opens on its own page.
  await page.getByRole('link', { name: 'Open task page' }).last().click();
  await page.getByRole('link', { name: 'Report: Why does sharing skip consent?' }).click();
  await expect(page.getByText('No real analysis was performed.')).toBeVisible();
  await expect(page.getByText('claimed by the publisher').first()).toBeVisible();
  await expectAccessible(page);
  expect(external).toEqual([]);
});

test('Auto asks for what is missing, then runs the request', async ({ page }) => {
  await signIn(page, 'Dana Developer', '/i/atlas-travel/chat?workspace=ws-release');
  await sendMessage(page, 'Implement the consent check');
  const card = page.getByLabel('AI-DLC needs more information');
  await expect(card).toBeVisible();
  await expectAccessible(page);
  await card.getByLabel('Repository').selectOption('atlas-travel-api');
  await card.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('list', { name: 'Progress' })).toContainText('Implement');
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Proposed changes' }).first()).toBeVisible();
  await expectAccessible(page);
});

test('an unresolved request is explained and can be redirected to an action', async ({ page }) => {
  await signIn(page, 'Dana Developer', '/i/atlas-travel/chat/ws-release/sess-help');
  const card = page.getByLabel('AI-DLC needs more information');
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Investigate' }).click();
  await expect(page.getByLabel('Investigate', { exact: true })).toBeChecked();
  await expect(page.getByLabel('Message AI-DLC')).toHaveValue('help');
});

test('approvals are decided in the conversation they came from', async ({ page }) => {
  const path = '/i/atlas-travel/chat/ws-release/sess-consent';
  await signIn(page, 'Dana Developer', path);
  await expect(page.getByText('You cannot decide this request.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);

  await openSidebar(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, 'Riley Admin', path);
  const request = page.getByRole('region', { name: /Approval request/ });
  await expect(request).toBeVisible();
  await request.getByText(/Diff and evidence/).click();
  await expect(request.getByRole('region', { name: 'Proposed changes' })).toBeVisible();
  await expectAccessible(page);
  await request.getByRole('button', { name: 'Approve', exact: true }).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Confirm approval' }).click();
  await expect(request.getByTestId('decision-record')).toContainText('Approved by riley');
});

test('light and dark themes keep the conversation accessible', async ({ page }) => {
  await signIn(page, 'Dana Developer', '/i/atlas-travel/chat/ws-release/sess-consent');
  await expect(page.getByLabel('AI-DLC response').first()).toBeVisible();
  await openSidebar(page);
  for (const theme of ['Light', 'Dark']) {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('radio', { name: new RegExp(theme) }).check();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase());
    await expectAccessible(page);
  }
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('partial failure is readable', async ({ page }) => {
  await signIn(page, 'Dana Developer', '/i/atlas-travel/workspaces/ws-release/tasks/task-partial');
  await expect(page.getByText('Partially completed')).toBeVisible();
  await expect(page.getByText('Blocked by: change_impact')).toBeVisible();
  await expectAccessible(page);
});

test('expired session returns to sign-in and then to the same page', async ({ page }) => {
  await signIn(page, 'Dana Developer', '/i/atlas-travel/workspaces');
  await expect(page.getByRole('heading', { name: 'Workspaces' })).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem('aidlc.demo.expired', '1'));
  await openSidebar(page);
  await page.getByRole('link', { name: 'Task history' }).click();
  await expect(page.getByText('Your session expired.')).toBeVisible();
  await page.getByRole('button', { name: 'Dana Developer' }).click();
  await expect(page).toHaveURL(/\/i\/atlas-travel\/tasks$/);
});

test('approval: the requester cannot decide, an approver can', async ({ page }) => {
  const path = '/i/atlas-travel/approvals?approval=approval-push';
  await signIn(page, 'Dana Developer', path);
  await expect(page.getByText('You cannot decide this request.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);

  await openSidebar(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, 'Riley Admin', path);
  await expect(page.getByRole('region', { name: 'Proposed changes' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Confirm approval' }).click();
  await expect(page.getByTestId('decision-record')).toContainText('Approved by riley');
  await expect(page.getByText('approval.approved')).toBeVisible();
});

test('administration: denied for a viewer, validated and activated by an admin', async ({
  page,
}) => {
  await signIn(page, 'Vic Viewer', '/i/atlas-travel/admin');
  await expect(page.getByRole('alert')).toContainText('do not have administration access');
  await expect(page.getByRole('link', { name: 'Configuration' })).toHaveCount(0);

  await openSidebar(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, 'Riley Admin', '/i/atlas-travel/admin');
  await page.getByLabel('Name', { exact: true }).fill('Atlas Travel EU');
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByText('Validation passed.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Activate' }).click();
  await expect(page.getByRole('heading', { name: 'Revision 2' })).toBeVisible();
  await openSidebar(page);
  await page.getByRole('link', { name: 'Audit history' }).click();
  await expect(page.getByText('initiative.updated')).toBeVisible();
  await expectAccessible(page);
});
