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

test('connections: a platform administrator adds, tests, assigns and rotates', async ({ page }) => {
  const external = await offline(page);
  await signIn(page, 'Pat Platform', '/i/atlas-travel/chat');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await openSidebar(page);
  await page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: 'Connections' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Connections' })).toBeVisible();
  await expect(page).toHaveTitle('Connections · AI-DLC');
  await expect(page.getByRole('heading', { name: 'Knowledge sources' })).toBeVisible();
  // An unhealthy connection says what is wrong in words.
  await expect(page.getByText('The provider rejected the credential.').first()).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Add connection' }).click();
  const add = page.getByRole('dialog', { name: 'Add connection' });
  await add.getByLabel('Connection ID').fill('atlas-github');
  await add.getByLabel('Display name').fill('Atlas GitHub');
  await add.getByLabel('Organization or user').fill('example-org');
  await expect(add.getByLabel('Secret name in AWS Secrets Manager')).toHaveValue(
    'aidlc/demo/connections/git-repository/atlas-github',
  );
  await expect(add.locator('input[type="password"]')).toHaveCount(0);
  await expectAccessible(page);
  await add.getByRole('button', { name: 'Add connection' }).click();
  await expect(page.getByText('Connection added.')).toBeVisible();

  await page.getByRole('button', { name: 'Test Atlas GitHub' }).click();
  await expect(page.getByText('Test passed. Atlas GitHub is healthy.')).toBeVisible();

  await page.getByRole('button', { name: 'Change atlas-travel-api' }).click();
  const assign = page.getByRole('dialog', { name: 'Change atlas-travel-api' });
  await assign.getByLabel('Connection').selectOption('atlas-github');
  await assign.getByLabel('Search repositories').fill('web');
  await assign.getByRole('radio', { name: /atlas-travel-web/ }).check();
  await expect(assign.getByRole('radio', { name: /itinerary-service/ })).toHaveCount(0);
  await expectAccessible(page);
  await assign.getByRole('button', { name: 'Save assignment' }).click();
  const repository = page.getByTestId('slot-git_repository-atlas-travel-api');
  await expect(repository).toContainText('Atlas GitHub · Read only · example-org/atlas-travel-web');

  await page.reload();
  await expect(repository).toContainText('Atlas GitHub · Read only · example-org/atlas-travel-web');

  await page.getByRole('button', { name: 'Rotate credentials for Acme Jira' }).click();
  const rotate = page.getByRole('dialog', { name: /Rotate credentials/ });
  await expectAccessible(page);
  await rotate.getByRole('button', { name: 'Re-read and validate' }).click();
  await expect(rotate.getByText(/The connection is healthy/)).toBeVisible();
  await rotate.getByRole('button', { name: 'Close' }).click();

  await page.getByText('Audit history for Atlas GitHub').click();
  await expect(page.getByText('connection.created')).toBeVisible();
  await expectAccessible(page);
  expect(external).toEqual([]);
});

test('connections: switching connection while assigning starts the choice again', async ({
  page,
}) => {
  await signIn(page, 'Pat Platform', '/i/atlas-travel/admin/connections');
  const status = page.getByRole('region', { name: 'Deployment status' });
  await expect(status.getByText('Agents can call Jira, ServiceNow and Git tools.')).toBeVisible();

  await page.getByRole('button', { name: 'Add connection' }).click();
  const add = page.getByRole('dialog', { name: 'Add connection' });
  await add.getByLabel('Connection ID').fill('other-github');
  await add.getByLabel('Display name').fill('Other GitHub');
  await add.getByLabel('Organization or user').fill('other-org');
  await add.getByRole('button', { name: 'Add connection' }).click();
  await expect(page.getByText('Connection added.')).toBeVisible();
  // A new connection is not used until a test succeeds, and says so.
  const other = page
    .locator('ul.connections > li')
    .filter({ has: page.getByRole('heading', { name: 'Other GitHub' }) });
  await expect(other.getByText('Test required')).toBeVisible();
  await expect(status.locator('.status-counts')).toContainText('Need a test before use1');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Test Other GitHub' }).click();
  await expect(page.getByText('Test passed. Other GitHub is healthy.')).toBeVisible();
  await expect(other.getByText('Test required')).toHaveCount(0);

  await page.getByRole('button', { name: 'Change atlas-travel-api' }).click();
  const assign = page.getByRole('dialog', { name: 'Change atlas-travel-api' });
  const save = assign.getByRole('button', { name: 'Save assignment' });
  await expect(assign.getByRole('radio', { name: 'example-org/atlas-travel-api' })).toBeChecked();
  await assign.getByRole('radio', { name: 'example-org/itinerary-service' }).check();
  await expect(save).toBeEnabled();

  await assign.getByLabel('Connection').selectOption('other-github');
  await expect(assign.getByRole('radio', { name: /other-org\// })).toHaveCount(4);
  await expect(assign.getByRole('radio', { name: /example-org\// })).toHaveCount(0);
  await expect(assign.getByRole('radio', { name: /-org\//, checked: true })).toHaveCount(0);
  await expect(save).toBeDisabled();
  await expectAccessible(page);

  // Going back does not restore the earlier choice either.
  await assign.getByLabel('Connection').selectOption('acme-github');
  await expect(assign.getByRole('radio', { name: /example-org\// })).toHaveCount(4);
  await expect(assign.getByRole('radio', { name: /-org\//, checked: true })).toHaveCount(0);
  await expect(save).toBeDisabled();

  await assign.getByLabel('Connection').selectOption('other-github');
  await assign.getByRole('radio', { name: 'other-org/shared-infra' }).check();
  await save.click();
  await expect(page.getByTestId('slot-git_repository-atlas-travel-api')).toContainText(
    'Other GitHub · Read only · other-org/shared-infra',
  );
});

test('connections: an initiative administrator tests and assigns only; others are refused', async ({
  page,
}) => {
  await signIn(page, 'Riley Admin', '/i/atlas-travel/admin/connections');
  await expect(page.getByRole('heading', { name: 'Acme GitHub' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add connection' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^(Edit|Disable|Rotate)/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Test Acme GitHub' }).click();
  await expect(page.getByText('Test passed. Acme GitHub is healthy.')).toBeVisible();

  await page.getByRole('button', { name: 'Assign incident-history' }).click();
  const assign = page.getByRole('dialog', { name: 'Assign incident-history' });
  await assign.getByRole('radio', { name: /incident_chunks/ }).check();
  await expect(assign.getByRole('radio', { name: 'Read and write' })).toBeDisabled();
  await assign.getByRole('button', { name: 'Save assignment' }).click();
  // Two knowledge sources, each with its own binding.
  await expect(page.getByTestId('slot-knowledge-incident-history')).toContainText(
    'public.incident_chunks',
  );
  await expect(page.getByTestId('slot-knowledge-product-docs')).toContainText(
    'public.knowledge_chunks',
  );
  await expectAccessible(page);

  await openSidebar(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, 'Dana Developer', '/i/atlas-travel/admin/connections');
  await expect(page.getByRole('alert')).toContainText('do not have administration access');
  await openSidebar(page);
  await expect(page.getByRole('link', { name: 'Connections' })).toHaveCount(0);
});

test('models: deployments by tier, and a budget validated and activated', async ({ page }) => {
  await signIn(page, 'Riley Admin', '/i/atlas-travel/admin/models');
  await expect(page.getByRole('heading', { level: 1, name: 'Models' })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Deep reasoning' }).getByRole('heading', {
      name: 'opus-primary',
    }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Register deployment' })).toHaveCount(0);
  await page.getByLabel('Initiative limit').fill('750.00');
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByText('Validation passed.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Activate' }).click();
  await expect(page.getByText('Activated.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Initiative limit')).toHaveValue('750.00');
  await expect(page.getByText(/Budget revision 2/)).toBeVisible();

  await openSidebar(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, 'Pat Platform', '/i/atlas-travel/admin/models');
  await page.getByRole('button', { name: 'Register deployment' }).click();
  const register = page.getByRole('dialog', { name: 'Register deployment' });
  await register.getByLabel('Start from').selectOption('haiku');
  await register.getByLabel('Search available models').fill('haiku');
  await register.getByRole('button', { name: 'Use Claude Haiku (demo)' }).click();
  await expect(register.getByLabel('Model identifier')).toHaveValue(
    'anthropic.claude-haiku-demo-v1:0',
  );
  await expectAccessible(page);
  await register.getByLabel('Deployment ID').fill('haiku-secondary');
  await register.getByRole('checkbox', { name: 'internal' }).check();
  await register.getByRole('button', { name: 'Register deployment' }).click();
  await expect(page.getByText(/Deployment registered/)).toBeVisible();
  await page.getByRole('button', { name: 'Enable haiku-secondary' }).click();
  await page.getByRole('button', { name: 'Enable deployment' }).click();
  await expect(page.getByText('Deployment enabled.')).toBeVisible();
  await expectAccessible(page);
});

test('onboarding: a platform administrator validates, then creates an initiative', async ({
  page,
}) => {
  await signIn(page, 'Pat Platform', '/i/atlas-travel/admin/onboard');
  await expect(page.getByRole('heading', { level: 1, name: 'Onboard initiative' })).toBeVisible();
  await page.getByLabel('Initiative ID').fill('gamma');
  await page.getByLabel('Name', { exact: true }).fill('Gamma');
  await page.getByLabel('First administrator').fill('riley');
  await page.getByRole('button', { name: "Copy this initiative's configuration" }).click();
  await expect(page.getByLabel('Configuration (JSON)')).toHaveValue(/atlas-travel-api/);
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByText(/Validation passed\. Nothing has been created yet/)).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Create initiative' }).click();
  await expect(page.getByText(/Created\. riley is its first administrator/)).toBeVisible();

  // The administrator named can open it.
  await openSidebar(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, 'Riley Admin', '/initiatives');
  await expect(page.getByRole('link', { name: 'Gamma' })).toBeVisible();
});
