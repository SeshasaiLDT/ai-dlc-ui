import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { demoControl } from '../../demo/connections';
import { createDemoRuntime, demoTransport } from '../../demo/runtime';
import { describeValidation } from '../../platform/errors';
import type { Runtime } from '../../runtime';
import { renderApp } from '../../test/render';

const PAGE = '/i/atlas-travel/admin/connections';
const GITHUB_SECRET = 'aidlc/demo/connections/git-repository/acme-github';

const platform = (persona: string, operation: string, request: object) =>
  demoTransport.send({ operation, request }, `demo:${persona}`);
const open = async (persona = 'pat', runtime?: Runtime) => {
  renderApp(PAGE, { persona, runtime });
  await screen.findByRole('heading', { name: 'Acme GitHub' });
};
const status = () => within(screen.getByRole('region', { name: 'Deployment status' }));
const card = (name: string) =>
  within(screen.getByRole('heading', { name }).closest('li') as HTMLElement);
const dialog = () => within(screen.getByRole('dialog'));
const fact = (label: string) => status().getByText(label).nextElementSibling;

function runtimeWith(operation: string, answer: () => { status: number; body: unknown }): Runtime {
  const base = createDemoRuntime();
  return {
    ...base,
    transport: {
      send: (envelope, token) =>
        envelope.operation === operation
          ? Promise.resolve(answer())
          : base.transport.send(envelope, token),
    },
  };
}

describe('deployment status', () => {
  it('summarises connection health and says what each capability means', async () => {
    await open();
    await status().findByText('Connections');
    expect(fact('Connections')).toHaveTextContent('3');
    expect(fact('Healthy')).toHaveTextContent('2');
    expect(fact('Unhealthy')).toHaveTextContent('1');
    expect(fact('Need a test before use')).toHaveTextContent('0');
    expect(status().getByText('Agents can call Jira, ServiceNow and Git tools.')).toBeVisible();
    expect(status().getAllByText('Available:')).toHaveLength(6);
    expect(status().queryByText('Not available:')).not.toBeInTheDocument();
  });

  it('states an unavailable capability in words, with the reason the platform reported', async () => {
    demoControl.capability('enterprise_gateway', 'gateway_not_configured');
    demoControl.capability('connection_validation', 'validator_not_deployed');
    await open();
    const gateway = (
      await status().findByText(
        'Agents cannot call Jira, ServiceNow or Git tools in this deployment yet.',
        { exact: false },
      )
    ).closest('li')!;
    // The meaning is in the words; the mark is decoration.
    expect(within(gateway).getByText('Not available:')).toBeInTheDocument();
    expect(gateway.querySelector('.mark')).toHaveAttribute('aria-hidden', 'true');
    expect(within(gateway).getByText('gateway_not_configured')).toBeInTheDocument();
    expect(gateway).toHaveTextContent('Jira not configured');
    expect(status().getAllByText('Not available:')).toHaveLength(2);

    await userEvent.click(screen.getByRole('button', { name: 'Test Acme GitHub' }));
    expect(await card('Acme GitHub').findByRole('alert')).toHaveTextContent(
      'This deployment cannot test connections right now',
    );
  });

  it('answers an initiative administrator about their own initiative only', async () => {
    await platform('pat', 'connection.create', {
      connection_id: 'field-jira',
      provider_id: 'jira',
      display_name: 'Field Jira',
      settings: { base_url: 'https://field.atlassian.net' },
      secret_ref: 'aidlc/demo/connections/jira/field-jira',
      access: 'read_only',
      initiatives: ['field-operations'],
    });
    const all = await platform('pat', 'platform.status', {});
    expect(all.body).toMatchObject({ connections: { total: 4, validation_required: 1 } });
    const own = await platform('riley', 'platform.status', { initiative_id: 'atlas-travel' });
    expect(own.body).toMatchObject({ connections: { total: 3, validation_required: 0 } });
    expect(await platform('riley', 'platform.status', {})).toMatchObject({ status: 403 });
    expect(
      await platform('dana', 'platform.status', { initiative_id: 'atlas-travel' }),
    ).toMatchObject({ status: 403 });
  });

  it('keeps the page usable when the status cannot be read', async () => {
    await open(
      'pat',
      runtimeWith('platform.status', () => ({ status: 500, body: { error: 'internal_error' } })),
    );
    expect(await status().findByRole('alert')).toHaveTextContent(
      'The deployment status could not be read.',
    );
    expect(screen.getByRole('button', { name: 'Test Acme GitHub' })).toBeEnabled();
  });
});

describe('a connection that has to be tested before it is used', () => {
  const add = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Add connection' }));
    const form = dialog();
    await userEvent.type(await form.findByLabelText('Connection ID'), 'new-github');
    await userEvent.type(form.getByLabelText('Display name'), 'New GitHub');
    await userEvent.type(form.getByLabelText('Organization or user'), 'example-org');
    return form;
  };

  it('starts untested, says so, and puts Test first until a test succeeds', async () => {
    await open();
    const form = await add();
    // The secret document is described, including where it may be sent. No value is asked for.
    expect(form.getByText('allowed_hosts')).toBeInTheDocument();
    expect(form.getByText('api.github.com')).toBeInTheDocument();
    expect(form.getByText('allowed_initiatives')).toBeInTheDocument();
    await userEvent.click(form.getByRole('button', { name: 'Add connection' }));

    expect(await screen.findByText('Connection added.')).toBeInTheDocument();
    const added = card('New GitHub');
    expect(added.getByText('Test required')).toBeInTheDocument();
    expect(added.getByText('Not tested')).toBeInTheDocument();
    expect(added.getByText(/will not use it until a\s+test succeeds/)).toBeInTheDocument();
    expect(added.getByRole('button', { name: 'Test New GitHub' })).toHaveClass('primary');
    expect(screen.getByRole('button', { name: 'Test Acme GitHub' })).not.toHaveClass('primary');
    await waitFor(() => expect(fact('Need a test before use')).toHaveTextContent('1'));

    await userEvent.click(added.getByRole('button', { name: 'Test New GitHub' }));
    await added.findByText('Test passed. New GitHub is healthy.');
    expect(added.queryByText('Test required')).not.toBeInTheDocument();
    expect(added.getByRole('button', { name: 'Test New GitHub' })).not.toHaveClass('primary');
    await waitFor(() => expect(fact('Need a test before use')).toHaveTextContent('0'));
  });

  it('stays untested when the test fails', async () => {
    demoControl.secret('aidlc/demo/connections/git-repository/new-github', 'secret_not_found');
    await open();
    await userEvent.click((await add()).getByRole('button', { name: 'Add connection' }));
    // Creating reads no secret, so a missing one is not a reason to refuse the connection.
    expect(await screen.findByText('Connection added.')).toBeInTheDocument();
    const added = card('New GitHub');
    await userEvent.click(added.getByRole('button', { name: 'Test New GitHub' }));
    await added.findByText(/Test failed\./);
    expect(added.getByText('Test required')).toBeInTheDocument();
  });

  it('warns before an address change and requires a new test after it', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Acme GitHub' }));
    const form = dialog();
    const name = await form.findByLabelText('Display name');
    await userEvent.type(name, ' renamed');
    expect(form.queryByText(/stops using this connection until it is tested again/)).toBeNull();

    const owner = form.getByLabelText('Organization or user');
    await userEvent.clear(owner);
    await userEvent.type(owner, 'another-org');
    const warning = form.getByText(/stops using this connection until it is tested again/);
    expect(warning.closest('[role="status"]')).not.toBeNull();
    await userEvent.click(form.getByRole('button', { name: 'Save connection' }));

    expect(await screen.findByText('Connection saved.')).toBeInTheDocument();
    expect(card('Acme GitHub renamed').getByText('Test required')).toBeInTheDocument();
  });

  it('does not require a test when only the name changes', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Edit Acme GitHub' }));
    const form = dialog();
    await userEvent.type(await form.findByLabelText('Display name'), ' two');
    await userEvent.click(form.getByRole('button', { name: 'Save connection' }));
    expect(await screen.findByText('Connection saved.')).toBeInTheDocument();
    expect(card('Acme GitHub two').queryByText('Test required')).not.toBeInTheDocument();
  });
});

describe('what the secret allows', () => {
  const cases: [
    { allowed_hosts: string[] | null; allowed_initiatives?: string[] },
    string,
    RegExp,
  ][] = [
    [{ allowed_hosts: null }, 'secret_endpoint_unbound', /Add "allowed_hosts" to the secret/],
    [
      { allowed_hosts: ['github.example.com'] },
      'endpoint_not_approved',
      /is not listed in the secret's "allowed_hosts"/,
    ],
    [
      { allowed_hosts: ['api.github.com'], allowed_initiatives: ['atlas-travel'] },
      'secret_initiatives_not_allowed',
      /does not cover every initiative this connection is offered to/,
    ],
  ];
  it.each(cases)('fails the test with %o as %s', async (scope, code, text) => {
    demoControl.secret(GITHUB_SECRET, null, scope);
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Test Acme GitHub' }));
    const result = await card('Acme GitHub').findByText(/Test failed\./);
    expect(result).toHaveTextContent(text);
    const stored = await platform('pat', 'connection.get', { connection_id: 'acme-github' });
    expect(stored.body).toMatchObject({ health: 'unhealthy', last_error: code });
  });

  it('passes when the secret names the host and every initiative', async () => {
    demoControl.secret(GITHUB_SECRET, null, {
      allowed_hosts: ['api.github.com'],
      allowed_initiatives: ['atlas-travel', 'field-operations'],
    });
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Test Acme GitHub' }));
    expect(await screen.findByText('Test passed. Acme GitHub is healthy.')).toBeInTheDocument();
  });

  it('needs no allowed hosts for a knowledge database', async () => {
    demoControl.secret('aidlc/demo/connections/knowledge/atlas-knowledge', null, {
      allowed_hosts: null,
    });
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Test Atlas knowledge base' }));
    expect(
      await screen.findByText('Test passed. Atlas knowledge base is healthy.'),
    ).toBeInTheDocument();
  });

  it('has a sentence for each of these results', () => {
    for (const code of [
      'secret_endpoint_unbound',
      'endpoint_not_approved',
      'secret_initiatives_not_allowed',
    ]) {
      expect(describeValidation(code)).not.toContain(code);
    }
  });
});

describe('a test whose result the platform discards', () => {
  it('says the connection changed and that the list was reloaded', async () => {
    await open(
      'pat',
      runtimeWith('connection.test', () => ({ status: 409, body: { error: 'stale_connection' } })),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Test Acme GitHub' }));
    expect(await card('Acme GitHub').findByRole('alert')).toHaveTextContent(
      'changed while it was being tested, so the result was discarded',
    );
  });
});
