/**
 * Connections, assignments and model configuration through the real console service,
 * authorization and persistence adapters (docs/full-stack-e2e.md). Doubles: AWS Secrets Manager
 * (a control endpoint stores secret versions), the providers' live checks and the model
 * inventory. Tests run in order and share one platform process with the other specs.
 */
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { control, INITIATIVE, platform, signIn } from './helpers';

const PAGE = `/i/${INITIATIVE}/admin/connections`;
const GITHUB = { id: 'e2e-github', name: 'E2E GitHub' };
const KNOWLEDGE = { id: 'e2e-knowledge', name: 'E2E knowledge' };
const NO_SECRET = { id: 'e2e-no-secret', name: 'E2E no secret' };

/**
 * Stand-ins for credentials: the fake providers accept any value. A secret for an HTTP provider
 * also names the exact host it may be sent to; a database secret carries its own host.
 */
const SECRETS: Record<string, object> = {
  github: { token: 'not-a-real-token', allowed_hosts: ['api.github.com'] },
  pgvector: {
    username: 'reader',
    password: 'not-a-real-password',
    host: 'db.example.internal',
    port: 5432,
    dbname: 'knowledge',
  },
};

/** The secret's name comes from the platform's catalog, never from this file. */
async function secretName(request: APIRequestContext, providerId: string, connectionId: string) {
  const catalog = await platform(request, 'pat', 'connection.catalog', {});
  expect(catalog.status).toBe(200);
  const provider = catalog.body.providers.find(
    (item: { provider_id: string }) => item.provider_id === providerId,
  );
  return (provider.secret_ref_template as string).replace('{connection_id}', connectionId);
}

/** Creates the secret, or stores a new version of it, as an administrator would in AWS. */
async function storeSecret(request: APIRequestContext, providerId: string, connectionId: string) {
  const name = await secretName(request, providerId, connectionId);
  await control(request, 'secret', {
    name,
    document: { ...SECRETS[providerId], allowed_initiatives: [INITIATIVE] },
  });
  return name;
}

const card = (page: Page, name: string) =>
  page.locator('ul.connections > li').filter({ has: page.getByRole('heading', { name }) });
const slot = (page: Page, type: string, id: string) => page.getByTestId(`slot-${type}-${id}`);

async function openAssign(page: Page, id: string) {
  await page.getByRole('button', { name: new RegExp(`^(Assign|Change) ${id}$`) }).click();
  return page.getByRole('dialog', { name: new RegExp(`^(Assign|Change) ${id}$`) });
}

/** Picks a target the provider offers by typing part of the name the console shows. */
async function pickTarget(dialog: Locator, legend: string, index = 0) {
  const group = dialog.getByRole('group', { name: legend });
  const option = group.getByRole('radio').nth(index);
  await expect(option).toBeVisible();
  const name = (await group.locator('.choice-list label > span').nth(index).innerText())
    .split(' · ')[0]
    .trim();
  await group.getByRole('searchbox').fill(name.slice(-6));
  const found = group.getByRole('radio', {
    name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  });
  await found.check();
  return name;
}

const assignments = async (request: APIRequestContext, subject = 'pat') =>
  (await platform(request, subject, 'connection.assignments', { initiative_id: INITIATIVE })).body;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  await control(request, 'reset-connections');
});
test.afterAll(async ({ request }) => {
  // Leave the stack as the other specs expect it.
  await control(request, 'reset-connections');
});

test('a platform administrator adds a GitHub connection, tests it and assigns a repository', async ({
  page,
  request,
}) => {
  const secret = await storeSecret(request, 'github', GITHUB.id);
  await signIn(page, 'pat', `/i/${INITIATIVE}/chat`);
  await page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: 'Connections' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Connections' })).toBeVisible();
  await expect(page.getByText('No connections yet')).toBeVisible();

  await page.getByRole('button', { name: 'Add connection' }).click();
  const add = page.getByRole('dialog', { name: 'Add connection' });
  await add.getByLabel('Provider').selectOption('github');
  await add.getByLabel('Connection ID').fill(GITHUB.id);
  await add.getByLabel('Display name').fill(GITHUB.name);
  await add.getByLabel('Organization or user').fill('trusted-owner');
  await add.getByLabel('Access').selectOption('read_write');
  await expect(add.getByRole('checkbox', { name: 'Travel Platform' })).toBeChecked();
  // The console derives the same secret name the platform's catalog describes.
  await expect(add.getByLabel('Secret name in AWS Secrets Manager')).toHaveValue(secret);
  await expect(add.locator('input[type="password"]')).toHaveCount(0);
  await add.getByRole('button', { name: 'Add connection' }).click();
  await expect(page.getByText('Connection added.')).toBeVisible();
  await expect(card(page, GITHUB.name).getByText('Not tested')).toBeVisible();
  // Nothing has been sent anywhere yet: the platform will not use it until a test succeeds.
  await expect(card(page, GITHUB.name).getByText('Test required')).toBeVisible();
  const deployment = page.getByRole('region', { name: 'Deployment status' });
  await expect(deployment.locator('.status-list li').first()).toBeVisible();
  await expect(deployment.locator('.status-counts')).toContainText('Need a test before use1');

  await page.getByRole('button', { name: `Test ${GITHUB.name}` }).click();
  await expect(page.getByText(`Test passed. ${GITHUB.name} is healthy.`)).toBeVisible();
  await expect(card(page, GITHUB.name).getByText('Healthy', { exact: true })).toBeVisible();
  await expect(card(page, GITHUB.name).getByText('Test required')).toHaveCount(0);
  await expect(deployment.locator('.status-counts')).toContainText('Need a test before use0');

  const assign = await openAssign(page, 'travel-api');
  await assign.getByLabel('Connection').selectOption(GITHUB.id);
  // Writes are allowed for this repository, so both levels are offered; read-only is chosen.
  await expect(assign.getByRole('radio', { name: 'Read and write' })).toBeEnabled();
  await assign.getByRole('radio', { name: 'Read only' }).check();
  const repository = await pickTarget(assign, 'Repository');
  await assign.getByRole('button', { name: 'Save assignment' }).click();
  await expect(page.getByText('Assignment saved.')).toBeVisible();
  const row = slot(page, 'git_repository', 'travel-api');
  await expect(row).toContainText(`${GITHUB.name} · Read only · ${repository}`);

  await page.reload();
  await expect(row).toContainText(`${GITHUB.name} · Read only · ${repository}`);
  const stored = (await assignments(request)).items.find(
    (item: { logical_resource_id: string }) => item.logical_resource_id === 'travel-api',
  );
  expect(stored).toMatchObject({
    connection_id: GITHUB.id,
    access: 'read_only',
    status: 'active',
    resource_type: 'git_repository',
  });
  expect(`${stored.target.owner}/${stored.target.repository}`).toBe(repository);
});

test('write access is refused where the configuration disables writes', async ({
  page,
  request,
}) => {
  await signIn(page, 'pat', PAGE);
  const assign = await openAssign(page, 'travel-web');
  await assign.getByLabel('Connection').selectOption(GITHUB.id);
  await expect(assign.getByRole('radio', { name: 'Read and write' })).toBeDisabled();
  await expect(assign.getByText(/does not allow writes to this repository/)).toBeVisible();
  await assign.getByRole('button', { name: 'Cancel' }).click();

  // The platform refuses it whatever a client sends.
  const list = await assignments(request);
  const existing = list.items.find(
    (item: { logical_resource_id: string }) => item.logical_resource_id === 'travel-web',
  );
  const targets = await platform(request, 'pat', 'connection.targets', {
    connection_id: GITHUB.id,
  });
  expect(targets.status).toBe(200);
  const { owner, repository } = targets.body.items[0].attributes;
  const refused = await platform(request, 'pat', 'connection.assign', {
    initiative_id: INITIATIVE,
    connection_id: GITHUB.id,
    logical_resource_id: 'travel-web',
    access: 'read_write',
    target: { owner, repository },
    expected_revision: existing?.revision ?? null,
  });
  expect(refused).toMatchObject({ status: 409, body: { error: 'write_policy_disabled' } });
});

test('two knowledge sources are each bound to a pgvector connection', async ({ page, request }) => {
  await storeSecret(request, 'pgvector', KNOWLEDGE.id);
  await signIn(page, 'pat', PAGE);
  await page.getByRole('button', { name: 'Add connection' }).click();
  const add = page.getByRole('dialog', { name: 'Add connection' });
  await add.getByLabel('Provider').selectOption('pgvector');
  // The fields follow the provider: this one has no address settings and only reads.
  await expect(add.getByLabel('Organization or user')).toHaveCount(0);
  await expect(add.getByLabel('Access').getByRole('option')).toHaveCount(1);
  await add.getByLabel('Connection ID').fill(KNOWLEDGE.id);
  await add.getByLabel('Display name').fill(KNOWLEDGE.name);
  await add.getByRole('button', { name: 'Add connection' }).click();
  await expect(page.getByText('Connection added.')).toBeVisible();
  await page.getByRole('button', { name: `Test ${KNOWLEDGE.name}` }).click();
  await expect(page.getByText(`Test passed. ${KNOWLEDGE.name} is healthy.`)).toBeVisible();

  const tables: string[] = [];
  for (const [index, source] of ['architecture', 'codebase'].entries()) {
    const assign = await openAssign(page, source);
    await assign.getByLabel('Connection').selectOption(KNOWLEDGE.id);
    await expect(assign.getByRole('radio', { name: 'Read and write' })).toBeDisabled();
    tables.push(await pickTarget(assign, 'Table', index));
    await assign.getByRole('button', { name: 'Save assignment' }).click();
    await expect(slot(page, 'knowledge', source)).toContainText(
      `${KNOWLEDGE.name} · Read only · ${tables[index]}`,
    );
  }
  expect(new Set(tables).size).toBe(2);
  await page.reload();
  await expect(slot(page, 'knowledge', 'architecture')).toContainText(tables[0]);
  await expect(slot(page, 'knowledge', 'codebase')).toContainText(tables[1]);
  // How the deployment searches knowledge is shown, not edited.
  await expect(
    page.getByRole('region', { name: 'Knowledge sources' }).getByText('Search mode'),
  ).toBeVisible();
  const bound = (await assignments(request)).items.filter(
    (item: { resource_type: string; connection_id: string; status: string }) =>
      item.resource_type === 'knowledge' &&
      item.connection_id === KNOWLEDGE.id &&
      item.status === 'active',
  );
  expect(bound).toHaveLength(2);
});

test('a failed validation says why, and rotating after the fix restores it', async ({
  page,
  request,
}) => {
  await control(request, 'provider', { provider_id: 'github', failure: 'credential_rejected' });
  await signIn(page, 'pat', PAGE);
  await page.getByRole('button', { name: `Test ${GITHUB.name}` }).click();
  const github = card(page, GITHUB.name);
  await expect(
    github.getByText(/Test failed\. The provider rejected the credential\./),
  ).toBeVisible();
  await expect(github.getByText('Unhealthy')).toBeVisible();
  // A failed test is a result, not an error.
  await expect(page.getByRole('alert')).toHaveCount(0);
  await control(request, 'provider', { provider_id: 'github', failure: null });

  // A connection whose secret was never created.
  const created = await platform(request, 'pat', 'connection.create', {
    connection_id: NO_SECRET.id,
    provider_id: 'github',
    display_name: NO_SECRET.name,
    settings: { base_url: 'https://api.github.com', owner: 'trusted-owner' },
    secret_ref: await secretName(request, 'github', NO_SECRET.id),
    access: 'read_only',
    initiatives: [INITIATIVE],
  });
  expect(created.status).toBe(200);
  await page.reload();
  await page.getByRole('button', { name: `Test ${NO_SECRET.name}` }).click();
  await expect(
    card(page, NO_SECRET.name).getByText(/No secret with that name exists in AWS Secrets Manager/),
  ).toBeVisible();

  // The administrator stores the secret, then has the platform read it again.
  await storeSecret(request, 'github', NO_SECRET.id);
  await page.getByRole('button', { name: `Rotate credentials for ${NO_SECRET.name}` }).click();
  const rotate = page.getByRole('dialog', { name: /Rotate credentials/ });
  await expect(rotate.getByText('Not read yet')).toBeVisible();
  await rotate.getByRole('button', { name: 'Re-read and validate' }).click();
  await expect(rotate.getByText(/The connection is healthy/)).toBeVisible();
  await expect(rotate.getByText('Not read yet')).toHaveCount(0);
  await rotate.getByRole('button', { name: 'Close' }).click();
  await expect(card(page, NO_SECRET.name).getByText('Healthy', { exact: true })).toBeVisible();

  // The first connection recovers once its provider accepts the credential again.
  await page.getByRole('button', { name: `Rotate credentials for ${GITHUB.name}` }).click();
  await rotate.getByRole('button', { name: 'Re-read and validate' }).click();
  await expect(rotate.getByText(/The connection is healthy/)).toBeVisible();
});

test('an edit based on an older revision is refused and can be reloaded', async ({
  page,
  request,
}) => {
  await signIn(page, 'pat', PAGE);
  await page.getByRole('button', { name: `Edit ${NO_SECRET.name}` }).click();
  // By role only: the title follows the connection's name, which changes below.
  const edit = page.getByRole('dialog');
  await edit.getByLabel('Display name').fill('Mine');

  const current = await platform(request, 'pat', 'connection.get', {
    connection_id: NO_SECRET.id,
  });
  const other = await platform(request, 'pat', 'connection.update', {
    connection_id: NO_SECRET.id,
    display_name: 'Changed elsewhere',
    settings: current.body.settings,
    access: current.body.access,
    initiatives: current.body.initiatives,
    expected_revision: current.body.revision,
  });
  expect(other.status).toBe(200);

  await edit.getByRole('button', { name: 'Save connection' }).click();
  await expect(edit.getByRole('alert')).toContainText('Someone else changed this connection');
  // What was typed is still there until the administrator chooses to reload.
  await expect(edit.getByLabel('Display name')).toHaveValue('Mine');
  await edit.getByRole('button', { name: 'Discard my changes and load the latest' }).click();
  await expect(edit.getByLabel('Display name')).toHaveValue('Changed elsewhere');
  await edit.getByLabel('Display name').fill(NO_SECRET.name);
  await edit.getByRole('button', { name: 'Save connection' }).click();
  await expect(page.getByText('Connection saved.')).toBeVisible();
  await expect(page.getByRole('heading', { name: NO_SECRET.name })).toBeVisible();
});

test('a developer cannot reach connections in the console or through the platform', async ({
  page,
  request,
}) => {
  await signIn(page, 'dana', `/i/${INITIATIVE}/workspaces`);
  await expect(page.getByRole('heading', { name: 'Workspaces' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Connections' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Models' })).toHaveCount(0);
  await page.goto(PAGE);
  await expect(page.getByRole('alert')).toContainText('do not have administration access');
  await expect(page.getByRole('heading', { name: GITHUB.name })).toHaveCount(0);

  const scope = { initiative_id: INITIATIVE };
  expect((await platform(request, 'dana', 'connection.list', scope)).status).toBe(403);
  expect((await platform(request, 'dana', 'connection.list', {})).status).toBe(403);
  expect((await platform(request, 'dana', 'connection.assignments', scope)).status).toBe(403);
  const create = await platform(request, 'dana', 'connection.create', {
    connection_id: 'dana-github',
    provider_id: 'github',
    display_name: 'Dana',
    settings: { base_url: 'https://api.github.com', owner: 'trusted-owner' },
    secret_ref: await secretName(request, 'github', 'dana-github'),
    access: 'read_only',
    initiatives: [INITIATIVE],
  });
  expect(create.status).toBe(403);
});

test('a team administrator sees, tests and assigns, but cannot add or change', async ({
  page,
  request,
}) => {
  await signIn(page, 'ada', PAGE);
  await expect(page.getByRole('heading', { name: GITHUB.name })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add connection' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^(Edit|Disable|Enable|Rotate) / })).toHaveCount(0);
  await expect(page.getByText('Available to', { exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: `Test ${GITHUB.name}` }).click();
  await expect(page.getByText(`Test passed. ${GITHUB.name} is healthy.`)).toBeVisible();

  const assign = await openAssign(page, 'travel-web');
  await assign.getByLabel('Connection').selectOption(GITHUB.id);
  const repository = await pickTarget(assign, 'Repository', 1);
  await assign.getByRole('button', { name: 'Save assignment' }).click();
  await expect(slot(page, 'git_repository', 'travel-web')).toContainText(
    `${GITHUB.name} · Read only · ${repository}`,
  );

  const current = await platform(request, 'ada', 'connection.get', {
    connection_id: GITHUB.id,
    initiative_id: INITIATIVE,
  });
  expect(current.status).toBe(200);
  // Told about their own initiative only.
  expect(current.body.initiatives).toEqual([INITIATIVE]);
  const fields = {
    display_name: 'Ada',
    settings: current.body.settings,
    access: 'read_only',
    initiatives: [INITIATIVE],
  };
  for (const [operation, body] of [
    [
      'connection.create',
      {
        ...fields,
        connection_id: 'ada-github',
        provider_id: 'github',
        secret_ref: await secretName(request, 'github', 'ada-github'),
      },
    ],
    [
      'connection.update',
      { ...fields, connection_id: GITHUB.id, expected_revision: current.body.revision },
    ],
    [
      'connection.set_status',
      { connection_id: GITHUB.id, enabled: false, expected_revision: current.body.revision },
    ],
    ['connection.rotate', { connection_id: GITHUB.id }],
    ['audit.platform', { target_type: 'connection', target_id: GITHUB.id }],
  ] as const) {
    expect((await platform(request, 'ada', operation, body)).status, operation).toBe(403);
  }
  // A member of another initiative only is refused this initiative's assignments.
  const outsider = await platform(request, 'finn', 'connection.assignments', {
    initiative_id: INITIATIVE,
  });
  expect(outsider.status).toBe(403);
});

test('audit history shows what was done to a connection and to an assignment', async ({ page }) => {
  await signIn(page, 'pat', PAGE);
  const github = card(page, GITHUB.name);
  await github.getByText(`Audit history for ${GITHUB.name}`).click();
  await expect(github.getByText('connection.created')).toBeVisible();
  await expect(github.getByText('connection.validated').first()).toBeVisible();

  const row = slot(page, 'git_repository', 'travel-api');
  await row.getByText('Audit history for travel-api').click();
  await expect(row.getByText('connection.assigned').first()).toBeVisible();
});

test('switching connection in the assignment dialog never carries a target across', async ({
  page,
  request,
}) => {
  // Both connections exist and are healthy; travel-web is served by the first one.
  const isTargets = (body: string | null, connectionId: string) => {
    const envelope = JSON.parse(body ?? '{}') as {
      operation?: string;
      request?: { connection_id?: string };
    };
    return (
      envelope.operation === 'connection.targets' &&
      envelope.request?.connection_id === connectionId
    );
  };
  // The first connection's provider is slow: its answer is held until the test lets it go.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let holding = 0;
  await page.route('**/invocations', async (route) => {
    if (isTargets(route.request().postData(), GITHUB.id) && holding++ === 0) await held;
    await route.continue();
  });

  await signIn(page, 'pat', PAGE);
  const assign = await openAssign(page, 'travel-web');
  const targets = assign.getByRole('group', { name: 'Repository' });
  const save = assign.getByRole('button', { name: 'Save assignment' });
  await expect(assign.getByLabel('Connection')).toHaveValue(GITHUB.id);
  await expect(assign.getByText(`Loading repositories from ${GITHUB.name}…`)).toBeVisible();
  await expect(targets.getByRole('radio')).toHaveCount(0);
  await expect(save).toBeDisabled();

  // The administrator moves on before the first provider has answered.
  await assign.getByLabel('Connection').selectOption(NO_SECRET.id);
  await expect(targets.getByRole('radio').first()).toBeVisible();
  const names = () => targets.locator('.choice-list label > span').allInnerTexts();
  const offered = await names();
  await expect(targets.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(save).toBeDisabled();

  // The slow answer arrives now. It belongs to a connection that is no longer chosen.
  const late = page.waitForResponse((response) =>
    isTargets(response.request().postData(), GITHUB.id),
  );
  release();
  expect((await late).status()).toBe(200);
  await page.waitForTimeout(300);
  expect(await names()).toEqual(offered);
  await expect(targets.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(save).toBeDisabled();

  await targets.getByRole('radio').first().check();
  const sent = page.waitForRequest((item) =>
    (item.postData() ?? '').includes('"connection.assign"'),
  );
  await save.click();
  const body = JSON.parse((await sent).postData()!).request;
  const listed = await platform(request, 'pat', 'connection.targets', {
    connection_id: NO_SECRET.id,
  });
  // The target is sent with the connection that listed it, at the revision it was listed with.
  expect(body.connection_id).toBe(NO_SECRET.id);
  expect(body.connection_revision).toBe(listed.body.connection_revision);
  expect(listed.body.connection_id).toBe(NO_SECRET.id);
  await expect(page.getByText('Assignment saved.')).toBeVisible();
  await expect(slot(page, 'git_repository', 'travel-web')).toContainText(NO_SECRET.name);

  // Switching away from the saved connection drops the saved target as a choice.
  const again = await openAssign(page, 'travel-web');
  const againTargets = again.getByRole('group', { name: 'Repository' });
  await expect(againTargets.getByRole('radio', { checked: true })).toHaveCount(1);
  await again.getByLabel('Connection').selectOption(GITHUB.id);
  await expect(againTargets.getByRole('radio').first()).toBeVisible();
  await expect(againTargets.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(again.getByRole('button', { name: 'Save assignment' })).toBeDisabled();
  await again.getByRole('button', { name: 'Cancel' }).click();

  // The platform refuses a target listed with an older revision of the connection.
  const current = (await assignments(request)).items.find(
    (item: { logical_resource_id: string }) => item.logical_resource_id === 'travel-web',
  );
  const stale = await platform(request, 'pat', 'connection.assign', {
    initiative_id: INITIATIVE,
    connection_id: NO_SECRET.id,
    logical_resource_id: 'travel-web',
    access: 'read_only',
    target: body.target,
    connection_revision: listed.body.connection_revision + 1,
    expected_revision: current.revision,
  });
  expect(stale).toMatchObject({ status: 409, body: { error: 'stale_connection' } });
});

test('models are listed by role, and only a platform administrator may register one', async ({
  page,
  request,
}) => {
  await signIn(page, 'ada', `/i/${INITIATIVE}/admin/models`);
  await expect(page.getByRole('heading', { level: 1, name: 'Models' })).toBeVisible();
  for (const tier of ['Routing', 'Standard reasoning', 'Deep reasoning', 'Independent review']) {
    await expect(page.getByRole('region', { name: tier })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Register deployment' })).toHaveCount(0);
  // Budgets and escalation are this initiative's own configuration.
  await expect(page.getByRole('group', { name: 'Budget' })).toBeVisible();
  expect((await platform(request, 'ada', 'model.available', {})).status).toBe(403);
  expect((await platform(request, 'ada', 'model.list', {})).status).toBe(403);
  expect(
    (await platform(request, 'dana', 'model.list', { initiative_id: INITIATIVE })).status,
  ).toBe(403);

  const admin = await (await page.context().browser()!.newContext()).newPage();
  await signIn(admin, 'pat', `/i/${INITIATIVE}/admin/models`);
  await admin.getByRole('button', { name: 'Register deployment' }).click();
  const register = admin.getByRole('dialog', { name: 'Register deployment' });
  await register.getByLabel('Start from').selectOption('haiku');
  await register.getByRole('button', { name: /^Use / }).first().click();
  await expect(register.getByLabel('Model identifier')).not.toHaveValue('');
  await register.getByLabel('Deployment ID').fill('e2e-routing');
  await register.getByRole('checkbox', { name: 'internal' }).check();
  await register.getByRole('button', { name: 'Register deployment' }).click();
  await expect(admin.getByText(/Deployment registered/)).toBeVisible();
  const added = admin.locator('ul.models > li').filter({
    has: admin.getByRole('heading', { name: 'e2e-routing' }),
  });
  await expect(added.getByText('Disabled')).toBeVisible();
  await admin.getByRole('button', { name: 'Enable e2e-routing' }).click();
  await admin.getByRole('button', { name: 'Enable deployment' }).click();
  await expect(admin.getByText('Deployment enabled.')).toBeVisible();
  // Leave the registry as it was for the other specs: a disabled deployment is never chosen.
  await admin.getByRole('button', { name: 'Disable e2e-routing' }).click();
  await admin.getByRole('button', { name: 'Disable deployment' }).click();
  await expect(admin.getByText('Deployment disabled.')).toBeVisible();
});

test('a platform administrator validates a new team without creating it', async ({
  page,
  request,
}) => {
  await signIn(page, 'pat', `/i/${INITIATIVE}/admin/onboard`);
  await page.getByLabel('Team ID').fill('e2e-gamma');
  await page.getByLabel('Name', { exact: true }).fill('Gamma');
  await page.getByLabel('First administrator').fill('ada');
  await page.getByRole('button', { name: "Copy this team's configuration" }).click();
  await expect(page.getByLabel('Configuration (JSON)')).toHaveValue(/travel-api/);
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByText(/Validation passed\. Nothing has been created yet/)).toBeVisible();
  const refused = await platform(request, 'ada', 'initiative.onboard', {
    initiative_id: 'e2e-gamma',
    administrator_id: 'ada',
    profile: {},
    dry_run: true,
  });
  expect(refused.status).toBe(403);
});

test('global team administration creates, edits and deletes through the real platform', async ({
  page,
  browser,
  request,
}) => {
  const id = 'e2e-initiative-lifecycle';
  await signIn(page, 'pat', '/initiatives');
  await page.getByRole('link', { name: 'Admin portal' }).click();
  await page.getByRole('link', { name: 'Create team' }).click();
  await page.getByLabel('Team ID').fill(id);
  await page.getByLabel('Name', { exact: true }).fill('Lifecycle example');
  await page.getByLabel('Description').fill('Created in the global admin portal');
  await page.getByLabel('First administrator').fill('ada');
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByText(/Validation passed/)).toBeVisible();
  await page.getByRole('button', { name: 'Create team' }).click();
  await expect(page.getByText(/Created\. ada/)).toBeVisible();
  expect((await platform(request, 'ada', 'access.get', { initiative_id: id })).status).toBe(200);
  expect((await platform(request, 'pat', 'access.get', { initiative_id: id })).status).toBe(403);
  // The named team administrator can create a workspace in the newly onboarded team.
  const admin = await browser.newPage();
  try {
    await signIn(admin, 'ada', `/i/${id}/workspaces`);
    await admin.getByRole('button', { name: 'New workspace' }).click();
    await admin.getByLabel('Name').fill('Calculator workspace');
    await admin.getByLabel('Who can see it').selectOption('initiative');
    await admin.getByRole('button', { name: 'Create workspace' }).click();
    await expect(
      admin.getByRole('heading', { name: 'Calculator workspace', level: 1 }),
    ).toBeVisible();
  } finally {
    await admin.close();
  }
  await page.getByRole('link', { name: 'All teams' }).click();
  await page.getByRole('link', { name: 'Edit Lifecycle example' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Renamed lifecycle');
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByText('Validation passed.')).toBeVisible();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(/Saved revision 2/)).toBeVisible();
  await page.getByRole('link', { name: 'All teams' }).click();
  await page.getByRole('button', { name: 'Delete Renamed lifecycle' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Delete team' })).toBeDisabled();
  await dialog.getByLabel(`Type ${id} to confirm`).fill(id);
  await dialog.getByRole('button', { name: 'Delete team' }).click();
  await expect(page.getByText(/Team deleted from active use/)).toBeVisible();
  expect((await platform(request, 'ada', 'access.get', { initiative_id: id })).status).toBe(403);
  const denied = await platform(request, 'ada', 'initiative.admin.list', {});
  expect(denied.status).toBe(403);
  const stored = await platform(request, 'pat', 'initiative.admin.get', { initiative_id: id });
  expect(stored.body).toMatchObject({
    status: 'disabled',
    revision: 2,
    profile: { initiative: { name: 'Renamed lifecycle' } },
  });
});
