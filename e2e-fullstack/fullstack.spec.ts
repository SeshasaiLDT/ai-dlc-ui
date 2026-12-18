/**
 * The real UI, the real platform host, orchestrator, persisted task flow and the real hosted
 * capability agents (docs/full-stack-e2e.md). Doubles only at identity, storage, the model
 * provider and external connectors. Tests run in order and share one platform process.
 */
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:8090';
const INITIATIVE = 'travel-platform';
const OTHER = 'field-operations';
const token = (subject: string) => `token-${subject}`;

async function signIn(page: Page, subject: string, path = '/initiatives') {
  await page.goto(path);
  await page.getByLabel('Development bearer token').fill(token(subject));
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function platform(
  request: APIRequestContext,
  subject: string,
  operation: string,
  body: object,
) {
  const response = await request.post(`${API}/invocations`, {
    headers: { Authorization: `Bearer ${token(subject)}` },
    data: { operation, request: body },
  });
  return { status: response.status(), body: await response.json() };
}

async function control(request: APIRequestContext, action: string, body: object = {}) {
  const response = await request.post(`${API}/__control/${action}`, { data: body });
  expect(response.status()).toBe(200);
  return response.json();
}

async function newWorkspace(page: Page, name: string) {
  await page.getByRole('button', { name: 'New workspace' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Who can see it').selectOption('initiative');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('heading', { name: name })).toBeVisible();
  return new URL(page.url()).pathname.split('/').at(-1)!;
}

const shared = { workspaceId: '', taskId: '', conversation: '' };

test('a developer sees only their initiatives, creates a workspace and runs a guided action', async ({
  page,
}) => {
  await signIn(page, 'dana');
  await expect(page.getByRole('link', { name: 'Travel Platform' })).toBeVisible();
  await expect(page.getByText('Field Operations')).toHaveCount(0);
  await expect(page.getByText('Listing your initiatives')).toHaveCount(0);

  await page.getByRole('link', { name: 'Travel Platform' }).click();
  await page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: 'Workspaces' })
    .click();
  shared.workspaceId = await newWorkspace(page, 'Booking confirmations');

  await page.getByRole('link', { name: 'New chat' }).click();
  await page.getByLabel('Message AI-DLC').fill('Why is booking confirmation slow?');
  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.getByLabel('Investigate', { exact: true }).check();
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page).toHaveURL(/\/chat\/[^/]+\/[^/]+$/);
  await expect(page.locator('.turn-status .badge', { hasText: 'Completed' })).toBeVisible({
    timeout: 30_000,
  });
  shared.conversation = new URL(page.url()).pathname;
  shared.taskId = (await page.getByRole('link', { name: 'Open task page' }).getAttribute('href'))!
    .split('/')
    .at(-1)!;
  // The hosted agent's own finding, rendered from the persisted result.
  await expect(page.getByText('Confirmations wait on the email provider.').first()).toBeVisible();
});

test('Auto routes the request, and the conversation survives a reload', async ({ page }) => {
  await signIn(page, 'dana', `/i/${INITIATIVE}/workspaces/${shared.workspaceId}`);
  await page.getByRole('link', { name: 'New chat' }).click();
  await page.getByRole('button', { name: 'Advanced' }).click();
  await expect(page.getByLabel('Auto', { exact: true })).toBeChecked();
  await page.getByLabel('Message AI-DLC').fill('Why do confirmations arrive late?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page).toHaveURL(/\/chat\/[^/]+\/[^/]+$/);
  // The platform's router chose the capability; the progress shows what it planned.
  await expect(page.getByRole('list', { name: 'Progress' })).toContainText('Investigate');
  await expect(page.locator('.turn-status .badge', { hasText: 'Completed' })).toBeVisible({
    timeout: 30_000,
  });
  await page.reload();
  await expect(page.getByLabel('You')).toHaveText('Why do confirmations arrive late?');
  await expect(page.locator('.turn-status .badge', { hasText: 'Completed' })).toBeVisible();
  await expect(page.getByText('Confirmations wait on the email provider.').first()).toBeVisible();
  // The output is attributed to the hosted agent that produced it.
  await page.getByText('Agent activity').click();
  await expect(page.locator('ul.activity').getByText(/investigation-agent/)).toBeVisible();
});

test('a multi-step plan is persisted, runs both hosted agents and shows each step', async ({
  page,
  request,
}) => {
  const base = { initiative_id: INITIATIVE, workspace_id: shared.workspaceId };
  const task = await platform(request, 'dana', 'task.create', { ...base, title: 'Two steps' });
  expect(task.status).toBe(200);
  const ref = { ...base, task_id: task.body.task_id };
  const objective = 'Why is booking confirmation slow, and what would changing it affect?';
  const planned = await platform(request, 'dana', 'task.submit_plan', {
    ...ref,
    steps: [
      {
        step_id: 'investigation',
        capability: 'investigation',
        dependencies: [],
        invocation: { input: { objective } },
        expected_output: { type: 'object' },
      },
      {
        step_id: 'change_impact',
        capability: 'change_impact',
        dependencies: ['investigation'],
        invocation: { input: { objective, change_description: 'Retry email sending' } },
        upstream_outputs: { investigation: 'investigation' },
        expected_output: { type: 'object' },
      },
    ],
  });
  expect(planned.status, JSON.stringify(planned.body)).toBe(200);
  const started = await platform(request, 'dana', 'task.start', ref);
  expect(started.status).toBe(200);
  const done = await platform(request, 'dana', 'task.resume', ref);
  expect(done.body.task.state, JSON.stringify(done.body.execution?.steps)).toBe('completed');

  await signIn(
    page,
    'dana',
    `/i/${INITIATIVE}/workspaces/${shared.workspaceId}/tasks/${ref.task_id}`,
  );
  await expect(page.locator('p > .badge', { hasText: 'Completed' })).toBeVisible();
  const steps = page.locator('ol.steps > li');
  await expect(steps).toHaveCount(2);
  await expect(steps.nth(0).locator('h3')).toContainText('Investigat');
  await expect(steps.nth(1).locator('h3')).toContainText('mpact');
  await expect(steps.nth(1)).toContainText('booking confirmation');
  await steps.nth(1).getByText('Technical details').click();
  await expect(steps.nth(1).locator('code', { hasText: 'change-impact-agent' })).toBeVisible();
});

test('a reviewer decides a real pending approval; the developer and a viewer cannot', async ({
  browser,
  request,
}) => {
  const { approval_id } = await control(request, 'seed-approval', {
    workspace_id: shared.workspaceId,
    task_id: shared.taskId,
  });

  // Not approvers: the requester may read their own request but not decide it, and the queue
  // is closed to them. A viewer cannot see the request at all.
  const developer = await (await browser.newContext()).newPage();
  await signIn(developer, 'dana', `/i/${INITIATIVE}/approvals`);
  await expect(developer.getByRole('alert')).toBeVisible();
  await expect(developer.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  const own = await platform(request, 'dana', 'approval.get', {
    initiative_id: INITIATIVE,
    approval_id,
  });
  expect(own.status).toBe(200);
  expect(own.body.can_decide).toBe(false);
  for (const [subject, operation] of [
    ['dana', 'approval.approve'],
    ['vic', 'approval.reject'],
    ['finn', 'approval.approve'],
  ]) {
    const refused = await platform(request, subject, operation, {
      initiative_id: INITIATIVE,
      approval_id,
      expected_version: 1,
    });
    expect(refused.status, `${subject} ${operation}`).toBe(403);
  }
  const hidden = await platform(request, 'vic', 'approval.get', {
    initiative_id: INITIATIVE,
    approval_id,
  });
  expect(hidden.status).toBe(404);

  const reviewer = await (await browser.newContext()).newPage();
  await signIn(reviewer, 'casey', `/i/${INITIATIVE}/approvals?approval=${approval_id}`);
  await expect(reviewer.getByText('feature/confirmation-retry')).toBeVisible();
  await reviewer.getByRole('button', { name: 'Approve' }).click();
  await reviewer.getByRole('button', { name: 'Confirm approval' }).click();
  await expect(reviewer.getByTestId('decision-record')).toContainText('casey');

  // The platform's records agree with the screen: the approval, the task link and the audit trail.
  const record = await platform(request, 'casey', 'approval.get', {
    initiative_id: INITIATIVE,
    approval_id,
  });
  expect(record.body.status).toBe('approved');
  expect(record.body.task.task_id).toBe(shared.taskId);
  const audit = await platform(request, 'ada', 'audit.list', {
    initiative_id: INITIATIVE,
    target_type: 'approval',
    target_id: approval_id,
  });
  expect(audit.status).toBe(200);
  expect(JSON.stringify(audit.body)).toContain('casey');
  // The same decision cannot be made twice.
  const again = await platform(request, 'casey', 'approval.reject', {
    initiative_id: INITIATIVE,
    approval_id,
    expected_version: 1,
  });
  expect(again.status).toBe(409);
});

test('an approval is decided inline in the conversation that produced it', async ({
  browser,
  request,
}) => {
  // A second request in the same conversation, which is the one that needs a human decision.
  const sessionId = shared.conversation.split('/').at(-1)!;
  const created = await platform(request, 'dana', 'task.create', {
    initiative_id: INITIATIVE,
    workspace_id: shared.workspaceId,
    title: 'Retry confirmation emails',
    session_id: sessionId,
  });
  expect(created.status).toBe(200);
  const { approval_id } = await control(request, 'seed-approval', {
    workspace_id: shared.workspaceId,
    task_id: created.body.task_id,
  });
  // The requester sees the request in their conversation but cannot decide it.
  const developer = await (await browser.newContext()).newPage();
  await signIn(developer, 'dana', shared.conversation);
  const own = developer.getByRole('region', { name: /Approval request/ }).last();
  await expect(own.getByText('feature/confirmation-retry')).toBeVisible();
  await expect(own.getByText(/You cannot decide this request/)).toBeVisible();
  await expect(own.getByRole('button', { name: 'Approve' })).toHaveCount(0);

  const reviewer = await (await browser.newContext()).newPage();
  await signIn(reviewer, 'casey', shared.conversation);
  const card = reviewer.getByRole('region', { name: /Approval request/ }).last();
  await expect(card.getByText('feature/confirmation-retry')).toBeVisible();
  await card.getByRole('button', { name: 'Approve' }).click();
  await reviewer.getByRole('button', { name: 'Confirm approval' }).click();
  await expect(card.getByTestId('decision-record')).toContainText('casey');
  const record = await platform(request, 'casey', 'approval.get', {
    initiative_id: INITIATIVE,
    approval_id,
  });
  expect(record.body.status).toBe('approved');
});

test('an administrator validates, activates and sees the version history; others cannot', async ({
  browser,
  request,
}) => {
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, 'ada', `/i/${INITIATIVE}/admin`);
  await expect(admin.getByRole('heading', { name: 'Configuration' })).toBeVisible();
  await expect(admin.getByText('Version history')).toBeVisible();
  const before = await platform(request, 'ada', 'initiative.revisions', {
    initiative_id: INITIATIVE,
  });
  const revision = before.body.current_revision as number;

  await admin.getByLabel('Description').fill('Changed by the full-stack suite');
  await admin.getByRole('button', { name: 'Validate' }).click();
  await expect(admin.getByRole('button', { name: 'Activate' })).toBeEnabled();
  await admin.getByRole('button', { name: 'Activate' }).click();
  await expect(admin.getByText('Activated.')).toBeVisible();
  await expect(admin.getByText(`Revision ${revision + 1}`).first()).toBeVisible();

  const current = await platform(request, 'ada', 'initiative.get', { initiative_id: INITIATIVE });
  expect(current.body.revision).toBe(revision + 1);
  expect(current.body.profile.initiative.description).toBe('Changed by the full-stack suite');

  // Non-administrators are refused by the platform and are not shown the screen.
  for (const subject of ['dana', 'vic']) {
    const refused = await platform(request, subject, 'initiative.activate', {
      initiative_id: INITIATIVE,
      profile: current.body.profile,
      expected_revision: revision + 1,
    });
    expect(refused.status).toBe(403);
  }
  const developer = await (await browser.newContext()).newPage();
  await signIn(developer, 'dana', `/i/${INITIATIVE}/admin`);
  await expect(developer.getByText('You do not have administration access')).toBeVisible();
});

test('a failing step is reported plainly and keeps the completed step', async ({
  page,
  request,
}) => {
  // The model provider fails every attempt of the second step; the first step is unaffected.
  await control(request, 'reset-models');
  await control(request, 'model', {
    capability: 'change_impact',
    replies: Array.from({ length: 12 }, () => ({ fail: 'provider unavailable' })),
  });
  const base = { initiative_id: INITIATIVE, workspace_id: shared.workspaceId };
  const task = await platform(request, 'dana', 'task.create', { ...base, title: 'Partial' });
  const ref = { ...base, task_id: task.body.task_id };
  const objective = 'Assess confirmation retries';
  await platform(request, 'dana', 'task.submit_plan', {
    ...ref,
    steps: [
      {
        step_id: 'investigation',
        capability: 'investigation',
        dependencies: [],
        invocation: { input: { objective } },
        expected_output: { type: 'object' },
      },
      {
        step_id: 'change_impact',
        capability: 'change_impact',
        dependencies: ['investigation'],
        invocation: { input: { objective, change_description: 'Retry email sending' } },
        upstream_outputs: { investigation: 'investigation' },
        expected_output: { type: 'object' },
      },
    ],
  });
  await platform(request, 'dana', 'task.start', ref);
  await platform(request, 'dana', 'task.resume', ref);

  await signIn(
    page,
    'dana',
    `/i/${INITIATIVE}/workspaces/${shared.workspaceId}/tasks/${ref.task_id}`,
  );
  await expect(page.locator('p > .badge', { hasText: /Completed/ })).toHaveCount(0);
  await expect(page.getByText('Confirmations wait on the email provider.').first()).toBeVisible();
  await expect(page.getByText(/Reported error: /).first()).toBeVisible();
  await expect(page.locator('ol.steps > li')).toHaveCount(2);
  await control(request, 'reset-models');
});

test('switching initiatives shows nothing from the previous one', async ({ browser, page }) => {
  await signIn(page, 'ada', `/i/${INITIATIVE}/workspaces`);
  await page.getByLabel('Show').selectOption('initiative');
  await expect(page.getByRole('main').getByText('Booking confirmations').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Configuration' })).toBeVisible();

  // Switch in the app, as a user would; nothing from the first initiative may remain.
  await page.getByRole('link', { name: 'Switch initiative' }).click();
  await page.getByRole('link', { name: 'Field Operations' }).click();
  await expect(page).toHaveURL(new RegExp(`/i/${OTHER}/`));
  await expect(page.getByText('Booking confirmations')).toHaveCount(0);
  // Ada is only a viewer here, so no administration entries are offered.
  await expect(page.getByRole('link', { name: 'Configuration' })).toHaveCount(0);

  // An account with no membership is refused by the platform, not just hidden.
  const outsider = await (await browser.newContext()).newPage();
  await signIn(outsider, 'finn', `/i/${INITIATIVE}/workspaces`);
  await expect(outsider.getByText('You do not have access to this initiative.')).toBeVisible();
  await expect(outsider.getByText('Booking confirmations')).toHaveCount(0);
});
