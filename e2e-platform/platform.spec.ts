import { expect, test, type Page } from '@playwright/test';

const INITIATIVE = 'initiative-alpha';

async function signIn(page: Page, token: string, path: string) {
  await page.goto(path);
  await page.getByLabel('Development bearer token').fill(token);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** One conversation per action, each started from New chat with the action chosen by hand. */
async function ask(page: Page, action: string, message: string, fields: Record<string, string>) {
  await page.getByRole('link', { name: 'New chat' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'What should we work on?' }),
  ).toBeVisible();
  await page.getByLabel('Message AI-DLC').fill(message);
  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.getByLabel(action, { exact: true }).check();
  for (const [label, value] of Object.entries(fields)) await page.getByLabel(label).fill(value);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page).toHaveURL(/\/chat\/[^/]+\/[^/]+$/);
  await expect(page.locator('.turn-status .badge', { hasText: 'Completed' })).toBeVisible();
}

test('workspace, all five actions, task reload, artifact sign-off and audit', async ({
  page,
  request,
}) => {
  await signIn(page, 'local-owner', '/initiatives');
  // The directory comes from the platform's initiative.list, filtered by membership.
  await page.locator('ul.cards a').first().click();
  await expect(page).toHaveURL(new RegExp(`/i/${INITIATIVE}/`));
  await page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: 'Workspaces' })
    .click();
  await page.getByRole('button', { name: 'New workspace' }).click();
  await page.getByLabel('Name').fill('Contract check');
  await page.getByLabel('Who can see it').selectOption('initiative');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Contract check' })).toBeVisible();
  const workspaceId = new URL(page.url()).pathname.split('/').at(-1)!;

  await ask(page, 'Investigate', 'investigate it', { 'Symptom (optional)': 'slow' });
  await ask(page, 'Analyze Impact', 'assess it', { 'Change to assess': 'rename a field' });
  await ask(page, 'Analyze Code', 'read it', {
    'Repository IDs (optional, comma separated)': 'repo-one',
  });
  await ask(page, 'Implement', 'build it', { 'Repository ID': 'repo-one' });
  await ask(page, 'Verify', 'check it', {
    'Artifact ID to verify': 'artifact-one',
    'Acceptance criteria (one per line)': 'It works',
  });

  await page.reload();
  await expect(page.getByLabel('You')).toHaveText('check it');
  await expect(page.getByText('Stub agent received: check it').first()).toBeVisible();
  await page.getByText('Agent activity').click();
  await expect(page.getByText(/a2a\.dispatch/).first()).toBeVisible();
  const taskUrl = (await page.getByRole('link', { name: 'Open task page' }).getAttribute('href'))!;
  const taskId = taskUrl.split('/').at(-1)!;

  // The UI does not publish artifacts, so one is published through the platform API.
  const published = await request.post('/invocations', {
    headers: { Authorization: 'Bearer local-owner' },
    data: {
      operation: 'artifact.publish',
      request: {
        initiative_id: INITIATIVE,
        workspace_id: workspaceId,
        task_id: taskId,
        kind: 'report',
        title: 'Published report',
        media_type: 'text/plain',
        store_id: 'deliverables',
        body_base64: Buffer.from('Evidence body from the platform').toString('base64'),
      },
    },
  });
  expect(published.status(), await published.text()).toBe(200);

  await page.goto(taskUrl);
  await page.getByRole('link', { name: 'Published report' }).click();
  await expect(page.getByText('Evidence body from the platform')).toBeVisible();
  const artifactUrl = new URL(page.url()).pathname;
  await page.getByRole('button', { name: 'Approve this content' }).click();
  await page.getByRole('button', { name: 'Record approval' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('did not authorize');
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('link', { name: 'Task history' }).click();
  await expect(page.getByRole('link', { name: 'investigate it' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, 'local-admin', artifactUrl);
  await page.getByRole('button', { name: 'Approve this content' }).click();
  await page.getByRole('button', { name: 'Record approval' }).click();
  await expect(page.getByTestId('signoff-record')).toContainText('Approved by admin-user');
  await expect(page.getByText('artifact.approved')).toBeVisible();

  await page.getByRole('link', { name: 'Configuration' }).click();
  // This stub host wires no administration service, and the page says so plainly.
  await expect(page.getByText(/administration_not_configured/).first()).toBeVisible();
  await page.getByRole('link', { name: 'Audit history' }).click();
  // Newest first, one page at a time.
  const created = page.getByText('workspace.created');
  const more = page.getByRole('button', { name: 'Load more' });
  await expect(page.getByText('artifact.approved').first()).toBeVisible();
  for (let pages = 0; pages < 20 && !(await created.count()); pages++) {
    await more.click();
    await page.waitForLoadState('networkidle');
  }
  await expect(created.first()).toBeVisible();
  await page.getByRole('link', { name: 'Approvals' }).click();
  await expect(page.getByText(/approval_review_not_configured/).first()).toBeVisible();

  // An initiative administrator may archive another member's shared workspace.
  await page.goto(`/i/${INITIATIVE}/workspaces/${workspaceId}`);
  await page.getByRole('button', { name: 'Archive Contract check' }).click();
  await page.getByRole('button', { name: 'Archive workspace' }).click();
  await expect(page.getByText('Archived, read-only')).toBeVisible();

  // A team administrator can organize workspaces even without agent capability grants.
  await page.goto(`/i/${INITIATIVE}/workspaces`);
  await page.getByRole('button', { name: 'New workspace' }).click();
  await page.getByLabel('Name').fill('Admin workspace');
  await page.getByLabel('Who can see it').selectOption('initiative');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { name: 'Admin workspace', level: 1 })).toBeVisible();
});

test('denied roles and bad credentials get nothing', async ({ page, request }) => {
  await signIn(page, 'local-viewer', `/i/${INITIATIVE}/workspaces`);
  await expect(page.getByRole('link', { name: 'Configuration' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Workspaces' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New workspace' })).toHaveCount(0);
  // Hiding the control is only UX; the real service must also refuse the operation.
  const denied = await request.post('/invocations', {
    headers: { Authorization: 'Bearer local-viewer' },
    data: {
      operation: 'workspace.create',
      request: { initiative_id: INITIATIVE, name: 'Not allowed' },
    },
  });
  expect(denied.status()).toBe(403);

  await page.goto('/i/initiative-unknown/workspaces');
  await expect(page.getByRole('alert')).toContainText('do not have access');

  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, 'not-a-token', `/i/${INITIATIVE}/workspaces`);
  await expect(page.getByText('Your session expired.')).toBeVisible();
});
