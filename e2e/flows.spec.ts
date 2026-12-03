import { expect, test } from '@playwright/test';
import { expectAccessible, offline, signIn } from './helpers';

test('sign in, choose an initiative, ask, reopen the task and inspect a result', async ({
  page,
}) => {
  const external = await offline(page);
  await page.goto('/initiatives');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Dana Developer' }).click();
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Atlas Travel' }).click();
  await expect(page.getByTestId('active-initiative')).toHaveText('Atlas Travel');
  await expectAccessible(page);

  await page.getByRole('link', { name: 'Itinerary sharing release' }).click();
  await expect(page.getByTestId('active-workspace')).toHaveText('Itinerary sharing release');
  await expectAccessible(page);
  await page.getByRole('main').getByRole('link', { name: 'Ask AI-DLC' }).click();
  await page.getByLabel('Investigate').check();
  await page.getByLabel('What do you want done?').fill('Why does sharing skip consent?');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Submit' }).click();

  await expect(page).toHaveURL(/\/tasks\/task-/);
  await expect(page.locator('p > .badge', { hasText: 'Completed' })).toBeVisible();
  const taskUrl = page.url();

  await page.reload();
  await expect(page.locator('blockquote')).toHaveText('Why does sharing skip consent?');
  await expect(page.getByTestId('active-workspace')).toHaveText('Itinerary sharing release');
  await expectAccessible(page);

  await page.goto('/i/atlas-travel/tasks');
  await page.getByRole('link', { name: 'Why does sharing skip consent?' }).click();
  await expect(page).toHaveURL(taskUrl);
  await page.getByRole('link', { name: 'Report: Why does sharing skip consent?' }).click();
  await expect(page.getByText('No real analysis was performed.')).toBeVisible();
  await expect(page.getByText('claimed by the publisher').first()).toBeVisible();
  await expectAccessible(page);
  expect(external).toEqual([]);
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

  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, 'Riley Admin', '/i/atlas-travel/admin');
  await page.getByLabel('Name', { exact: true }).fill('Atlas Travel EU');
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByText('Validation passed.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Activate' }).click();
  await expect(page.getByRole('heading', { name: 'Revision 2' })).toBeVisible();
  await page.getByRole('link', { name: 'Audit history' }).click();
  await expect(page.getByText('initiative.updated')).toBeVisible();
  await expectAccessible(page);
});
