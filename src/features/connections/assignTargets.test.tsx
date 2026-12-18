import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createDemoRuntime, demoTransport } from '../../demo/runtime';
import type { Runtime } from '../../runtime';
import { renderApp } from '../../test/render';

const PAGE = '/i/atlas-travel/admin/connections';

const platform = (persona: string, operation: string, request: object) =>
  demoTransport.send({ operation, request }, `demo:${persona}`);
const dialog = () => within(screen.getByRole('dialog'));
const slot = (id: string) => within(screen.getByTestId(id));
const save = () => dialog().getByRole('button', { name: 'Save assignment' });

/** A second repository host offered to the initiative, tested and healthy. */
async function addOtherGitHub() {
  const created = await platform('pat', 'connection.create', {
    connection_id: 'other-github',
    provider_id: 'github',
    display_name: 'Other GitHub',
    settings: { base_url: 'https://api.github.com', owner: 'other-org' },
    secret_ref: 'aidlc/demo/connections/git-repository/other-github',
    access: 'read_write',
    initiatives: ['atlas-travel'],
  });
  expect(created.status).toBe(200);
  await platform('pat', 'connection.test', { connection_id: 'other-github' });
}

const repository = (name: string, owner = 'example-org') => ({
  id: `${owner}/${name}`,
  name: `${owner}/${name}`,
  attributes: { owner, repository: name },
  writable: true,
});

interface Held {
  connectionId: string;
  answer: (items: unknown[], revision?: number) => void;
}

/**
 * A runtime whose provider answers target listings only when the test says so, in any order, and
 * that records every assignment the console sends.
 */
function slowProvider() {
  const base = createDemoRuntime();
  const held: Held[] = [];
  const assigned: Record<string, unknown>[] = [];
  const runtime: Runtime = {
    ...base,
    transport: {
      send: (envelope, token) => {
        const request = envelope.request as Record<string, unknown>;
        if (envelope.operation === 'connection.assign') assigned.push(request);
        if (envelope.operation !== 'connection.targets') {
          return base.transport.send(envelope, token);
        }
        return new Promise((resolve) => {
          const connectionId = String(request.connection_id);
          held.push({
            connectionId,
            answer: (items, revision = 1) =>
              resolve({
                status: 200,
                body: { items, connection_id: connectionId, connection_revision: revision },
              }),
          });
        });
      },
    },
  };
  const listing = async (connectionId: string) => {
    await waitFor(() => expect(held.some((item) => item.connectionId === connectionId)).toBe(true));
    return held.find((item) => item.connectionId === connectionId)!;
  };
  return { runtime, listing, assigned };
}

const open = async (runtime?: Runtime) => {
  renderApp(PAGE, { persona: 'pat', runtime });
  await screen.findByRole('heading', { name: 'Other GitHub' });
  await userEvent.click(await screen.findByRole('button', { name: 'Change atlas-travel-api' }));
};

describe('switching connection while choosing a target', () => {
  it('shows nothing of the connection left behind, even when its answer arrives late', async () => {
    await addOtherGitHub();
    const { runtime, listing, assigned } = slowProvider();
    await open(runtime);
    const form = dialog();
    const first = await listing('acme-github');

    // The first connection has not answered yet when the administrator moves on.
    await userEvent.selectOptions(form.getByLabelText('Connection'), 'other-github');
    expect(form.getByText('Loading repositories from Other GitHub…')).toBeInTheDocument();
    expect(form.queryByRole('radio', { name: /-org\// })).not.toBeInTheDocument();
    expect(save()).toBeDisabled();

    (await listing('other-github')).answer([repository('shared-infra', 'other-org')]);
    expect(await form.findByRole('radio', { name: /shared-infra/ })).not.toBeChecked();

    // Now the first connection answers. Its repositories must not appear.
    first.answer([repository('atlas-travel-api'), repository('atlas-travel-web')]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(form.queryByRole('radio', { name: /atlas-travel/ })).not.toBeInTheDocument();
    expect(form.queryByRole('radio', { name: /example-org/ })).not.toBeInTheDocument();
    expect(form.getAllByRole('radio', { name: /-org\// })).toHaveLength(1);
    expect(form.getByText('1 repository found')).toBeInTheDocument();
    // The saved repository belonged to the first connection: nothing is chosen for this one.
    expect(save()).toBeDisabled();

    await userEvent.click(form.getByRole('radio', { name: /shared-infra/ }));
    await userEvent.click(save());
    await waitFor(() =>
      expect(
        slot('slot-git_repository-atlas-travel-api').getByText(/Other GitHub/),
      ).toHaveTextContent('other-org/shared-infra'),
    );
    expect(assigned).toHaveLength(1);
    expect(assigned[0]).toMatchObject({
      connection_id: 'other-github',
      connection_revision: 1,
      target: { owner: 'other-org', repository: 'shared-infra' },
    });
  });

  it('cannot save while the chosen connection is still listing its targets', async () => {
    await addOtherGitHub();
    const { runtime, listing, assigned } = slowProvider();
    await open(runtime);
    const form = dialog();
    (await listing('acme-github')).answer([
      repository('atlas-travel-api'),
      repository('itinerary-service'),
    ]);
    await userEvent.click(await form.findByRole('radio', { name: /itinerary-service/ }));
    expect(save()).toBeEnabled();

    await userEvent.selectOptions(form.getByLabelText('Connection'), 'other-github');
    await listing('other-github');
    expect(save()).toBeDisabled();
    // Submitting the form some other way sends nothing either.
    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(assigned).toHaveLength(0);
    expect(slot('slot-git_repository-atlas-travel-api').getByText(/Acme GitHub/)).toHaveTextContent(
      'example-org/atlas-travel-api',
    );
  });

  it('clears the choice on switching and does not bring it back', async () => {
    await addOtherGitHub();
    await open();
    const form = dialog();
    expect(await form.findByRole('radio', { name: /example-org\/atlas-travel-api/ })).toBeChecked();
    await userEvent.click(form.getByRole('radio', { name: /itinerary-service/ }));
    expect(save()).toBeEnabled();

    await userEvent.selectOptions(form.getByLabelText('Connection'), 'other-github');
    // Nothing of the first connection is left to choose from, not even for a moment.
    expect(form.queryByRole('radio', { name: /example-org/ })).not.toBeInTheDocument();
    const others = await form.findAllByRole('radio', { name: /other-org\// });
    expect(others).toHaveLength(4);
    expect(form.queryByRole('radio', { name: /example-org/ })).not.toBeInTheDocument();
    for (const radio of others) expect(radio).not.toBeChecked();
    expect(save()).toBeDisabled();

    await userEvent.selectOptions(form.getByLabelText('Connection'), 'acme-github');
    await form.findByRole('radio', { name: /example-org\/itinerary-service/ });
    for (const radio of form.getAllByRole('radio', { name: /example-org/ })) {
      expect(radio).not.toBeChecked();
    }
    expect(save()).toBeDisabled();
  });

  it('offers only targets of the kind the resource is', async () => {
    const { runtime, listing } = slowProvider();
    renderApp(PAGE, { persona: 'pat', runtime });
    await userEvent.click(await screen.findByRole('button', { name: 'Change atlas-travel-api' }));
    const form = dialog();
    (await listing('acme-github')).answer([
      repository('atlas-travel-web'),
      {
        id: 'public.knowledge_chunks',
        name: 'public.knowledge_chunks',
        attributes: { table: 'knowledge_chunks', namespace: 'public' },
        writable: null,
      },
    ]);
    expect(await form.findByRole('radio', { name: /atlas-travel-web/ })).toBeInTheDocument();
    expect(form.queryByRole('radio', { name: /knowledge_chunks/ })).not.toBeInTheDocument();
    // The saved repository is no longer listed by this connection, so it is not kept as a choice.
    expect(save()).toBeDisabled();
  });

  it('discards a listing that answers for a different connection', async () => {
    const base = createDemoRuntime();
    const runtime: Runtime = {
      ...base,
      transport: {
        send: (envelope, token) =>
          envelope.operation === 'connection.targets'
            ? Promise.resolve({
                status: 200,
                body: {
                  items: [repository('shared-infra')],
                  connection_id: 'somewhere-else',
                  connection_revision: 1,
                },
              })
            : base.transport.send(envelope, token),
      },
    };
    renderApp(PAGE, { persona: 'pat', runtime });
    await userEvent.click(await screen.findByRole('button', { name: 'Change atlas-travel-api' }));
    const form = dialog();
    expect(await form.findByRole('alert')).toBeInTheDocument();
    expect(form.queryByRole('radio', { name: /shared-infra/ })).not.toBeInTheDocument();
    expect(save()).toBeDisabled();
  });
});

describe('a connection that changed after its targets were listed', () => {
  it('is refused by the platform, explained, and recovered by listing again', async () => {
    renderApp(PAGE, { persona: 'pat' });
    await userEvent.click(await screen.findByRole('button', { name: 'Change atlas-travel-api' }));
    const form = dialog();
    await userEvent.click(await form.findByRole('radio', { name: /shared-infra/ }));

    const current = await platform('pat', 'connection.get', { connection_id: 'acme-github' });
    const { display_name, settings, access, initiatives, revision } = current.body as {
      display_name: string;
      settings: Record<string, string>;
      access: string;
      initiatives: string[];
      revision: number;
    };
    const changed = await platform('pat', 'connection.update', {
      connection_id: 'acme-github',
      display_name,
      settings,
      access,
      initiatives,
      expected_revision: revision,
    });
    expect(changed.status).toBe(200);

    await userEvent.click(save());
    expect(await form.findByRole('alert')).toHaveTextContent(
      'This connection was changed after its repositories were listed, so nothing was saved.',
    );
    expect(save()).toBeDisabled();
    expect(slot('slot-git_repository-atlas-travel-api').getByText(/Acme GitHub/)).toHaveTextContent(
      'example-org/atlas-travel-api',
    );

    await userEvent.click(form.getByRole('button', { name: 'Reload repositories' }));
    const again = await form.findByRole('radio', { name: /shared-infra/ });
    await waitFor(() => expect(form.queryByRole('alert')).not.toBeInTheDocument());
    // The earlier choice was made against the old connection and is not carried over.
    expect(again).not.toBeChecked();
    expect(save()).toBeDisabled();
    await userEvent.click(form.getByRole('radio', { name: /shared-infra/ }));
    await userEvent.click(save());
    await waitFor(() =>
      expect(
        slot('slot-git_repository-atlas-travel-api').getByText(/Acme GitHub/),
      ).toHaveTextContent('example-org/shared-infra'),
    );
  });

  it('refuses a target that another connection listed', async () => {
    await addOtherGitHub();
    const crossed = await platform('riley', 'connection.assign', {
      initiative_id: 'atlas-travel',
      connection_id: 'other-github',
      logical_resource_id: 'atlas-travel-api',
      access: 'read_only',
      target: { owner: 'example-org', repository: 'shared-infra' },
      expected_revision: 1,
    });
    expect(crossed).toMatchObject({ status: 400, body: { error: 'invalid_target' } });
  });

  it('is enforced by the platform for any client', async () => {
    const stale = await platform('riley', 'connection.assign', {
      initiative_id: 'atlas-travel',
      connection_id: 'acme-github',
      logical_resource_id: 'atlas-travel-api',
      access: 'read_only',
      target: { owner: 'example-org', repository: 'shared-infra' },
      connection_revision: 7,
      expected_revision: 1,
    });
    expect(stale).toMatchObject({ status: 409, body: { error: 'stale_connection' } });
    const listed = await platform('riley', 'connection.targets', {
      connection_id: 'acme-github',
      initiative_id: 'atlas-travel',
    });
    expect(listed.body).toMatchObject({ connection_id: 'acme-github', connection_revision: 1 });
  });
});
