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

/** The platform boundary, called directly as another client would. */
const platform = (persona: string, operation: string, request: object) =>
  demoTransport.send({ operation, request }, `demo:${persona}`);

const open = async (persona = 'pat', runtime?: Runtime) => {
  renderApp(PAGE, { persona, runtime });
  await screen.findByRole('heading', { name: 'Acme GitHub' });
  await screen.findByRole('heading', { name: 'Repositories' });
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const dialog = () => within(screen.getByRole('dialog'));
const card = (name: string) =>
  within(screen.getByRole('heading', { name }).closest('li') as HTMLElement);
const slot = (id: string) => within(screen.getByTestId(id));

/** A runtime whose transport answers one operation differently. */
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

describe('adding a connection', () => {
  it('shows the fields of the chosen provider, derives the secret name and asks for no credential', async () => {
    await open();
    await userEvent.click(button('Add connection'));
    const form = dialog();

    expect(await form.findByLabelText('API URL')).toHaveValue('https://api.github.com');
    expect(form.getByLabelText('API URL')).toHaveAttribute('type', 'url');
    expect(form.getByLabelText('Organization or user')).toBeRequired();
    expect(form.getByText(/Change this only for a self-hosted GitHub/)).toBeInTheDocument();

    await userEvent.selectOptions(form.getByLabelText('Provider'), 'pgvector');
    expect(form.queryByLabelText('API URL')).not.toBeInTheDocument();
    expect(form.getByLabelText('Port')).toHaveValue('5432');
    // The provider only offers reading, so that is the only access that can be chosen.
    expect(within(form.getByLabelText('Access')).getAllByRole('option')).toHaveLength(1);

    await userEvent.selectOptions(form.getByLabelText('Provider'), 'jira');
    const secret = form.getByLabelText('Secret name in AWS Secrets Manager');
    expect(secret).toHaveAttribute('readonly');
    await userEvent.type(form.getByLabelText('Connection ID'), 'Bad ID');
    expect(form.getByLabelText('Connection ID')).toHaveAttribute('aria-invalid', 'true');
    expect(form.getByRole('button', { name: 'Copy secret name' })).toBeDisabled();
    await userEvent.clear(form.getByLabelText('Connection ID'));
    await userEvent.type(form.getByLabelText('Connection ID'), 'atlas-jira');
    expect(secret).toHaveValue('aidlc/demo/connections/jira/atlas-jira');
    expect(form.getByText(/never\s+entered in this console/)).toBeInTheDocument();
    // The secret's field names are listed as alternatives; their values are never asked for.
    expect(form.getByText('api_token')).toBeInTheDocument();
    expect(form.getByText('token')).toBeInTheDocument();

    const inputs = [...screen.getByRole('dialog').querySelectorAll('input, textarea')];
    expect(inputs.some((input) => input.getAttribute('type') === 'password')).toBe(false);
    for (const input of inputs.filter((item) => !item.hasAttribute('readonly'))) {
      const label = screen
        .getByRole('dialog')
        .querySelector(`label[for="${input.id}"]`)?.textContent;
      expect(label ?? '').not.toMatch(/token|password|secret|credential|key/i);
    }

    await userEvent.type(form.getByLabelText('Display name'), 'Atlas Jira');
    await userEvent.type(form.getByLabelText('Site URL'), 'https://atlas.atlassian.net');
    await userEvent.click(form.getByRole('button', { name: 'Add connection' }));

    expect(await screen.findByText('Connection added.')).toBeInTheDocument();
    expect(card('Atlas Jira').getByText('Not tested')).toBeInTheDocument();
    const created = await platform('pat', 'connection.get', { connection_id: 'atlas-jira' });
    expect(created.body).toMatchObject({
      provider_id: 'jira',
      settings: { base_url: 'https://atlas.atlassian.net' },
      secret_ref: 'aidlc/demo/connections/jira/atlas-jira',
      access: 'read_only',
      initiatives: ['atlas-travel'],
      status: 'enabled',
      revision: 1,
    });
  });

  it('explains a connection ID that is already taken and keeps the form', async () => {
    await open();
    await userEvent.click(button('Add connection'));
    const form = dialog();
    await userEvent.type(await form.findByLabelText('Connection ID'), 'acme-github');
    await userEvent.type(form.getByLabelText('Display name'), 'Again');
    await userEvent.type(form.getByLabelText('Organization or user'), 'example-org');
    await userEvent.click(form.getByRole('button', { name: 'Add connection' }));
    expect(await form.findByRole('alert')).toHaveTextContent('already exists');
    expect(form.getByLabelText('Display name')).toHaveValue('Again');
  });
});

describe('changing a connection', () => {
  it('edits against the revision that was loaded', async () => {
    await open();
    await userEvent.click(button('Edit Acme GitHub'));
    const form = dialog();
    const name = await form.findByLabelText('Display name');
    expect(form.queryByLabelText('Connection ID')).not.toBeInTheDocument();
    expect(form.getByText(/cannot be changed/)).toBeInTheDocument();
    expect(form.getByLabelText('Secret name in AWS Secrets Manager')).toHaveValue(GITHUB_SECRET);
    await userEvent.clear(name);
    await userEvent.type(name, 'Acme GitHub Cloud');
    await userEvent.click(form.getByRole('button', { name: 'Save connection' }));
    expect(await screen.findByText('Connection saved.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Acme GitHub Cloud' })).toBeInTheDocument();
    const saved = await platform('pat', 'connection.get', { connection_id: 'acme-github' });
    expect(saved.body).toMatchObject({ revision: 2, access: 'read_write' });
  });

  it('keeps the input on a conflict, says why, and reloads on request', async () => {
    await open();
    await userEvent.click(button('Edit Acme GitHub'));
    const form = dialog();
    const name = await form.findByLabelText('Display name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Mine');

    const other = await platform('pat', 'connection.update', {
      connection_id: 'acme-github',
      display_name: 'Theirs',
      settings: { base_url: 'https://api.github.com', owner: 'example-org' },
      access: 'read_write',
      initiatives: ['atlas-travel', 'field-operations'],
      expected_revision: 1,
    });
    expect(other.status).toBe(200);

    await userEvent.click(form.getByRole('button', { name: 'Save connection' }));
    expect(await form.findByRole('alert')).toHaveTextContent(
      'Someone else changed this connection',
    );
    expect(name).toHaveValue('Mine');
    expect(form.getByRole('button', { name: 'Save connection' })).toBeDisabled();

    await userEvent.click(
      form.getByRole('button', { name: 'Discard my changes and load the latest' }),
    );
    await waitFor(() => expect(name).toHaveValue('Theirs'));
    expect(form.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.type(name, ' and mine');
    await userEvent.click(form.getByRole('button', { name: 'Save connection' }));
    expect(await screen.findByRole('heading', { name: 'Theirs and mine' })).toBeInTheDocument();
  });

  it('disables and enables after confirmation, even while in use', async () => {
    await open();
    await userEvent.click(button('Disable Acme Jira'));
    await userEvent.click(dialog().getByRole('button', { name: 'Disable connection' }));
    expect(await screen.findByText('Connection disabled.')).toBeInTheDocument();
    expect(card('Acme Jira').getByText('Disabled')).toBeInTheDocument();

    await userEvent.click(button('Enable Acme Jira'));
    await userEvent.click(dialog().getByRole('button', { name: 'Enable connection' }));
    expect(await screen.findByText('Connection enabled.')).toBeInTheDocument();

    // Disabling is the stop switch: it works even for a connection an initiative uses.
    await userEvent.click(button('Disable Acme GitHub'));
    expect(dialog().getByText(/including wherever an initiative has it assigned/)).toBeVisible();
    await userEvent.click(dialog().getByRole('button', { name: 'Disable connection' }));
    await waitFor(() => expect(card('Acme GitHub').getByText('Disabled')).toBeInTheDocument());
  });

  it('refuses to take a connection away from an initiative that still uses it', async () => {
    await open();
    await userEvent.click(button('Edit Acme GitHub'));
    const form = dialog();
    await userEvent.click(await form.findByRole('checkbox', { name: 'Atlas Travel' }));
    await userEvent.click(form.getByRole('button', { name: 'Save connection' }));
    expect(await form.findByRole('alert')).toHaveTextContent('still uses this connection');
    expect(form.getByRole('checkbox', { name: 'Atlas Travel' })).not.toBeChecked();
  });

  it('says when a saved change was not recorded in the audit trail', async () => {
    demoControl.auditRecording(false);
    await open();
    await userEvent.click(button('Disable Acme Jira'));
    await userEvent.click(dialog().getByRole('button', { name: 'Disable connection' }));
    expect(await screen.findByText(/did not record the outcome/)).toBeInTheDocument();
  });
});

describe('testing and rotating', () => {
  it('reports a passing test in a live region', async () => {
    await open();
    await userEvent.click(button('Test Acme GitHub'));
    const result = await screen.findByText('Test passed. Acme GitHub is healthy.');
    expect(result.closest('[aria-live="polite"]')).not.toBeNull();
    expect(card('Acme GitHub').getByText('just now')).toHaveAttribute('title');
  });

  it.each([
    ['secret', 'secret_not_found', /No secret with that name exists in AWS Secrets Manager/],
    ['secret', 'secret_missing_fields', /does not hold the fields this provider needs/],
    ['secret', 'secret_access_denied', /not allowed to read that secret/],
    ['provider', 'credential_rejected', /The provider rejected the credential/],
    ['provider', 'permission_denied', /lacks the permissions/],
    ['provider', 'endpoint_unreachable', /could not reach the provider/],
    ['provider', 'rate_limited', /limiting requests/],
  ] as const)(
    'shows a failed test (%s: %s) as a result, not an error',
    async (where, code, text) => {
      if (where === 'secret') demoControl.secret(GITHUB_SECRET, code);
      else demoControl.provider('github', code);
      await open();
      await userEvent.click(button('Test Acme GitHub'));
      const result = await card('Acme GitHub').findByText(/Test failed\./);
      expect(result).toHaveTextContent(text);
      expect(card('Acme GitHub').getByText('Unhealthy')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    },
  );

  it('has a plain sentence for every validation code and never echoes an unknown one as advice', () => {
    for (const code of [
      'secret_not_found',
      'secret_access_denied',
      'secret_malformed',
      'secret_unavailable',
      'secret_missing_fields',
      'credential_rejected',
      'permission_denied',
      'endpoint_not_found',
      'endpoint_unreachable',
      'endpoint_timeout',
      'unexpected_response',
      'rate_limited',
      'probe_not_available',
    ]) {
      const sentence = describeValidation(code)!;
      expect(sentence).not.toContain(code);
      expect(sentence.length).toBeGreaterThan(20);
    }
    expect(describeValidation(null)).toBeNull();
    expect(describeValidation('something_new')).toContain('something_new');
  });

  it('shows the stored failure of an unhealthy connection without testing it', async () => {
    await open();
    expect(card('Acme Jira').getByText('Unhealthy')).toBeInTheDocument();
    expect(card('Acme Jira').getByText(/The provider rejected the credential/)).toBeInTheDocument();
  });

  it('rotates by having the platform re-read the secret, and shows the version', async () => {
    await open();
    await userEvent.click(button('Rotate credentials for Acme Jira'));
    const rotate = dialog();
    expect(rotate.getByText(/rotated in AWS Secrets Manager, not here/)).toBeInTheDocument();
    expect(rotate.getByText('demo-ver…')).toHaveAttribute('title', 'demo-version-0001-acme-jira');
    expect(screen.getByRole('dialog').querySelector('input')).toBeNull();
    await userEvent.click(rotate.getByRole('button', { name: 'Re-read and validate' }));
    expect(await rotate.findByText(/The connection is healthy/)).toBeInTheDocument();
    expect(rotate.getByText('demo-ver…')).toHaveAttribute('title', 'demo-version-0002-acme-jira');
    await userEvent.click(rotate.getByRole('button', { name: 'Close' }));
    expect(card('Acme Jira').getByText('Healthy')).toBeInTheDocument();
  });

  it('lists the audit history of a connection when asked', async () => {
    await open();
    await userEvent.click(button('Test Acme GitHub'));
    await screen.findByText('Test passed. Acme GitHub is healthy.');
    await userEvent.click(screen.getByText('Audit history for Acme GitHub'));
    expect(await card('Acme GitHub').findByText('connection.validated')).toBeInTheDocument();
  });
});

describe('assigning connections to the initiative', () => {
  it('lists every resource of the configuration with its assignment', async () => {
    await open();
    expect(
      slot('slot-git_repository-atlas-travel-api').getByText(/Acme GitHub · Read only/),
    ).toHaveTextContent('example-org/atlas-travel-api');
    expect(slot('slot-jira-jira').getByText('Not connected')).toBeInTheDocument();
    expect(slot('slot-knowledge-product-docs').getByText(/Atlas knowledge base/)).toHaveTextContent(
      'public.knowledge_chunks, shared table, filtered',
    );
    expect(slot('slot-knowledge-incident-history').getByText('Not connected')).toBeInTheDocument();
    // Retrieval settings are shown, never edited here.
    const knowledge = within(screen.getByRole('region', { name: 'Knowledge sources' }));
    expect(knowledge.getByText('Hybrid (meaning and keywords)')).toBeInTheDocument();
    expect(knowledge.getByText('titan-v2-1024 (1024 dimensions)')).toBeInTheDocument();
    expect(
      knowledge.getByText('50 from each search, 20 considered for reranking'),
    ).toBeInTheDocument();
    expect(knowledge.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('finds a repository by searching and assigns it with write access', async () => {
    await open();
    await userEvent.click(button('Change atlas-travel-api'));
    const form = dialog();
    expect(await form.findByRole('radio', { name: /example-org\/atlas-travel-api/ })).toBeChecked();
    expect(form.getByRole('radio', { name: 'Read and write' })).toBeEnabled();

    await userEvent.type(form.getByLabelText('Search repositories'), 'itin');
    await waitFor(() =>
      expect(form.queryByRole('radio', { name: /atlas-travel-web/ })).not.toBeInTheDocument(),
    );
    expect(form.getByText('1 repository found')).toBeInTheDocument();
    await userEvent.click(form.getByRole('radio', { name: /itinerary-service/ }));
    await userEvent.click(form.getByRole('radio', { name: 'Read and write' }));
    await userEvent.click(form.getByRole('button', { name: 'Save assignment' }));

    expect(await screen.findByText('Assignment saved.')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        slot('slot-git_repository-atlas-travel-api').getByText(/Acme GitHub/),
      ).toHaveTextContent('Acme GitHub · Read and write · example-org/itinerary-service'),
    );
  });

  it('offers write access only where the configuration and the connection allow it', async () => {
    await open();
    // Jira writes are switched off in this initiative's configuration.
    await userEvent.click(button('Assign jira'));
    let form = dialog();
    expect(form.getByRole('radio', { name: 'Read and write' })).toBeDisabled();
    expect(form.getByText(/does not allow writes to this Jira/)).toBeInTheDocument();
    // The seeded Jira credential is rejected, so reachability cannot be listed; that is stated.
    expect(await form.findByRole('alert')).toHaveTextContent('Test the connection to see why');
    await userEvent.click(form.getByRole('button', { name: 'Cancel' }));

    await userEvent.click(button('Change product-docs'));
    form = dialog();
    expect(form.getByRole('radio', { name: 'Read and write' })).toBeDisabled();
    expect(form.getByText(/Knowledge sources are only ever read/)).toBeInTheDocument();

    // The platform refuses it too, whatever a client sends.
    const refused = await platform('pat', 'connection.assign', {
      initiative_id: 'atlas-travel',
      connection_id: 'acme-jira',
      logical_resource_id: 'jira',
      access: 'read_write',
      target: {},
      expected_revision: null,
    });
    expect(refused).toEqual({ status: 409, body: { error: 'connection_read_only' } });
    await platform('pat', 'connection.update', {
      connection_id: 'acme-jira',
      display_name: 'Acme Jira',
      settings: { base_url: 'https://example.atlassian.net' },
      access: 'read_write',
      initiatives: ['atlas-travel'],
      expected_revision: 1,
    });
    const byPolicy = await platform('pat', 'connection.assign', {
      initiative_id: 'atlas-travel',
      connection_id: 'acme-jira',
      logical_resource_id: 'jira',
      access: 'read_write',
      target: {},
      expected_revision: null,
    });
    expect(byPolicy).toEqual({ status: 409, body: { error: 'write_policy_disabled' } });
  });

  it('shows which configured Jira projects the credential reaches', async () => {
    await platform('pat', 'connection.rotate', { connection_id: 'acme-jira' });
    await open();
    await userEvent.click(button('Assign jira'));
    const form = dialog();
    expect(await form.findByText('Reachable')).toBeInTheDocument();
    await userEvent.click(form.getByRole('button', { name: 'Save assignment' }));
    await waitFor(() =>
      expect(slot('slot-jira-jira').getByText(/Acme Jira · Read only/)).toBeInTheDocument(),
    );
  });

  it('binds a second knowledge source with its own table and isolation', async () => {
    await open();
    await userEvent.click(button('Assign incident-history'));
    const form = dialog();
    expect(form.getByText(/platform always filters rows to this initiative/)).toBeInTheDocument();
    expect(form.getByRole('button', { name: 'Save assignment' })).toBeDisabled();
    await userEvent.click(await form.findByRole('radio', { name: /incident_chunks/ }));
    await userEvent.click(form.getByRole('radio', { name: /Separate table/ }));
    await userEvent.click(form.getByRole('button', { name: 'Save assignment' }));

    await waitFor(() =>
      expect(
        slot('slot-knowledge-incident-history').getByText(/Atlas knowledge base/),
      ).toHaveTextContent('public.incident_chunks, separate table'),
    );
    // The first knowledge source keeps its own binding.
    expect(slot('slot-knowledge-product-docs').getByText(/Atlas knowledge base/)).toHaveTextContent(
      'public.knowledge_chunks',
    );
    const list = await platform('pat', 'connection.assignments', { initiative_id: 'atlas-travel' });
    const knowledge = (
      list.body as { items: { resource_type: string; status: string }[] }
    ).items.filter((item) => item.resource_type === 'knowledge' && item.status === 'active');
    expect(knowledge).toHaveLength(2);
  });

  it('recovers from an assignment someone else changed without losing the choices', async () => {
    await open();
    await userEvent.click(button('Change atlas-travel-api'));
    const form = dialog();
    await userEvent.click(await form.findByRole('radio', { name: /shared-infra/ }));

    await platform('riley', 'connection.assign', {
      initiative_id: 'atlas-travel',
      connection_id: 'acme-github',
      logical_resource_id: 'atlas-travel-api',
      access: 'read_only',
      target: { owner: 'example-org', repository: 'atlas-travel-web' },
      expected_revision: 1,
    });

    await userEvent.click(form.getByRole('button', { name: 'Save assignment' }));
    expect(await form.findByRole('alert')).toHaveTextContent(
      'Someone else changed this assignment',
    );
    expect(form.getByRole('radio', { name: /shared-infra/ })).toBeChecked();
    await userEvent.click(form.getByRole('button', { name: 'Load the current assignment' }));
    expect(
      await form.findByText(/Currently: Acme GitHub · Read only · example-org\/atlas-travel-web/),
    ).toBeInTheDocument();
    expect(form.getByRole('radio', { name: /shared-infra/ })).toBeChecked();
    await userEvent.click(form.getByRole('button', { name: 'Save assignment' }));
    await waitFor(() =>
      expect(
        slot('slot-git_repository-atlas-travel-api').getByText(/Acme GitHub/),
      ).toHaveTextContent('example-org/shared-infra'),
    );
  });

  it('removes an assignment after confirmation and warns when it was not audited', async () => {
    demoControl.auditRecording(false);
    await open();
    await userEvent.click(button('Remove product-docs'));
    await userEvent.click(dialog().getByRole('button', { name: 'Remove assignment' }));
    expect(
      await screen.findByText(/Assignment removed\..*did not record the outcome/),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(slot('slot-knowledge-product-docs').getByText('Not connected')).toBeInTheDocument(),
    );
  });

  it('shows the audit history of an assignment', async () => {
    await open();
    await userEvent.click(button('Assign incident-history'));
    await userEvent.click(await dialog().findByRole('radio', { name: /incident_chunks/ }));
    await userEvent.click(dialog().getByRole('button', { name: 'Save assignment' }));
    await screen.findByText('Assignment saved.');
    await userEvent.click(screen.getByText('Audit history for incident-history'));
    expect(
      await slot('slot-knowledge-incident-history').findByText('connection.assigned'),
    ).toBeInTheDocument();
  });
});

describe('who may do what', () => {
  it('lets an initiative administrator test and assign, but not add or change connections', async () => {
    await open('riley');
    expect(screen.queryByRole('button', { name: 'Add connection' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Edit|Disable|Enable|Rotate)/ })).toBeNull();
    expect(screen.queryByText('Available to')).not.toBeInTheDocument();
    expect(screen.queryByText(/Audit history for Acme GitHub/)).not.toBeInTheDocument();
    expect(screen.getByText(/done by a platform administrator/)).toBeInTheDocument();

    await userEvent.click(button('Test Acme GitHub'));
    expect(await screen.findByText('Test passed. Acme GitHub is healthy.')).toBeInTheDocument();

    await userEvent.click(button('Assign incident-history'));
    await userEvent.click(await dialog().findByRole('radio', { name: /runbook_chunks/ }));
    await userEvent.click(dialog().getByRole('button', { name: 'Save assignment' }));
    expect(await screen.findByText('Assignment saved.')).toBeInTheDocument();
  });

  it('is enforced by the platform, not by what the console hides', async () => {
    const connection = {
      connection_id: 'mine',
      provider_id: 'github',
      display_name: 'Mine',
      settings: { base_url: 'https://api.github.com', owner: 'me' },
      secret_ref: 'aidlc/demo/connections/git-repository/mine',
      access: 'read_only',
      initiatives: ['atlas-travel'],
    };
    const forbidden = { status: 403, body: { error: 'authorization_failed' } };
    const scope = { initiative_id: 'atlas-travel' };
    expect(await platform('dana', 'connection.list', scope)).toEqual(forbidden);
    expect(await platform('dana', 'connection.create', connection)).toEqual(forbidden);
    expect(await platform('dana', 'connection.assignments', scope)).toEqual(forbidden);
    expect(await platform('riley', 'connection.create', connection)).toEqual(forbidden);
    expect(await platform('riley', 'connection.list', {})).toEqual(forbidden);
    expect(await platform('riley', 'audit.platform', { day: '2026-12-18' })).toEqual(forbidden);
    for (const operation of ['connection.set_status', 'connection.rotate', 'connection.update']) {
      expect(await platform('riley', operation, { connection_id: 'acme-github' })).toEqual(
        forbidden,
      );
    }
    // Riley administers Atlas Travel only.
    expect(
      await platform('riley', 'connection.assignments', { initiative_id: 'field-operations' }),
    ).toEqual(forbidden);
    // An initiative administrator is told about their own initiative only.
    const list = await platform('riley', 'connection.list', scope);
    const github = (list.body as { items: { connection_id: string; initiatives: string[] }[] })
      .items[0];
    expect(github).toMatchObject({ connection_id: 'acme-github', initiatives: ['atlas-travel'] });
    expect(JSON.stringify(list.body)).not.toContain('fault');
  });

  it('shows the no-access state to someone without administration access', async () => {
    renderApp(PAGE, { persona: 'dana' });
    expect(await screen.findByRole('alert')).toHaveTextContent('do not have administration access');
    expect(screen.queryByRole('heading', { name: 'Connections' })).not.toBeInTheDocument();
  });

  it.each(['connection.list', 'connection.assignments'])(
    'renders the no-access state, never a blank page, when %s is refused',
    async (operation) => {
      const runtime = runtimeWith(operation, () => ({
        status: 403,
        body: { error: 'authorization_failed' },
      }));
      renderApp(PAGE, { persona: 'riley', runtime });
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'do not have administration access',
      );
      expect(screen.getByRole('heading', { name: 'Connections' })).toBeInTheDocument();
    },
  );

  it('says so when a test is refused', async () => {
    const runtime = runtimeWith('connection.test', () => ({
      status: 403,
      body: { error: 'authorization_failed' },
    }));
    await open('riley', runtime);
    await userEvent.click(button('Test Acme GitHub'));
    expect(await screen.findByRole('alert')).toHaveTextContent('did not authorize this');
  });

  it('shows an empty state when nothing is available', async () => {
    const runtime = runtimeWith('connection.list', () => ({ status: 200, body: { items: [] } }));
    renderApp(PAGE, { persona: 'riley', runtime });
    expect(await screen.findByText('No connections yet')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Assign jira' }));
    expect(dialog().getByText(/Ask a platform administrator/)).toBeInTheDocument();
  });
});
