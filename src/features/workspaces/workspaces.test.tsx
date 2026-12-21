import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createDemoRuntime, demoTransport } from '../../demo/runtime';
import type { Transport } from '../../platform/client';
import type { Runtime } from '../../runtime';
import { renderApp } from '../../test/render';

const platformLike = (transport: Transport): Runtime => ({
  ...createDemoRuntime(),
  mode: 'platform',
  transport,
  ext: {},
});

describe('team selection', () => {
  it('lists only teams the server returns for the caller', async () => {
    renderApp('/initiatives', { persona: 'riley' });
    expect(await screen.findByRole('link', { name: 'Atlas Travel' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Field Operations' })).not.toBeInTheDocument();
  });

  it('without a listing operation, opens only a team the platform authorizes', async () => {
    const { router } = renderApp('/initiatives', {
      persona: 'riley',
      runtime: platformLike(demoTransport),
    });
    const input = await screen.findByLabelText('Team ID');
    await userEvent.type(input, 'field-operations');
    await userEvent.click(screen.getByRole('button', { name: 'Open team' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('did not authorize');
    expect(router.state.location.pathname).toBe('/initiatives');

    await userEvent.clear(input);
    await userEvent.type(input, 'atlas-travel');
    await userEvent.click(screen.getByRole('button', { name: 'Open team' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'What should we work on?' }),
    ).toBeInTheDocument();
  });
});

describe('workspace lifecycle', () => {
  it('does not offer workspace creation to a read-only member', async () => {
    renderApp('/i/atlas-travel/workspaces', { persona: 'vic' });
    await screen.findByRole('heading', { name: 'Workspaces' });
    expect(screen.queryByRole('button', { name: 'New workspace' })).not.toBeInTheDocument();
  });

  it('creates, keeps in context, searches and archives a workspace', async () => {
    const { router } = renderApp('/i/atlas-travel/workspaces');
    await userEvent.click(await screen.findByRole('button', { name: 'New workspace' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Checkout latency');
    await userEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Checkout latency' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('active-initiative')).toHaveTextContent('Atlas Travel');

    await userEvent.click(screen.getByRole('link', { name: 'Approvals' }));
    expect(screen.getByTestId('active-workspace')).toHaveTextContent('Checkout latency');

    await router.navigate('/i/atlas-travel/workspaces');
    await userEvent.type(await screen.findByLabelText('Search loaded workspaces'), 'checkout');
    expect(
      screen.queryByRole('link', { name: 'Itinerary sharing release' }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Archive Checkout latency' }));
    await userEvent.click(screen.getByRole('button', { name: 'Archive workspace' }));
    expect(await screen.findByText('No loaded workspace matches.')).toBeInTheDocument();
    expect(screen.queryByTestId('active-workspace')).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Status'), 'archived');
    expect(await screen.findByRole('link', { name: 'Checkout latency' })).toBeInTheDocument();
  });

  it('creates one workspace when the form is submitted twice before it re-renders', async () => {
    const runtime = createDemoRuntime();
    let creates = 0;
    runtime.transport = {
      send(envelope, token) {
        if (envelope.operation === 'workspace.create') creates++;
        return demoTransport.send(envelope, token);
      },
    };
    renderApp('/i/atlas-travel/workspaces', { runtime });
    await userEvent.click(await screen.findByRole('button', { name: 'New workspace' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Once');
    const form = screen.getByLabelText('Name').closest('form')!;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Once' })).toBeInTheDocument();
    expect(creates).toBe(1);
  });

  it('reports a stale archive instead of overwriting', async () => {
    const runtime = createDemoRuntime();
    runtime.transport = {
      send: (envelope, token) =>
        envelope.operation === 'workspace.archive'
          ? Promise.resolve({ status: 409, body: { error: 'stale_revision' } })
          : demoTransport.send(envelope, token),
    };
    renderApp('/i/atlas-travel/workspaces', { runtime });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Archive Itinerary sharing release' }),
    );
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Archive workspace' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Someone else changed');
  });
});

describe('team switching', () => {
  it('never shows a late response from the previous team', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const runtime = createDemoRuntime();
    runtime.transport = {
      async send(envelope, token) {
        const { initiative_id } = envelope.request as { initiative_id: string };
        const slow = initiative_id === 'atlas-travel' && 'scope' in envelope.request;
        const response = await demoTransport.send(envelope, token);
        if (slow) await held;
        return response;
      },
    };
    const { router } = renderApp('/i/atlas-travel/workspaces', { runtime });
    expect(await screen.findByText('Loading workspaces…')).toBeInTheDocument();

    await router.navigate('/i/field-operations/workspaces');
    expect(await screen.findByRole('link', { name: 'Dispatch reliability' })).toBeInTheDocument();
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId('active-initiative')).toHaveTextContent('Field Operations');
    expect(
      screen.queryByRole('link', { name: 'Itinerary sharing release' }),
    ).not.toBeInTheDocument();
  });
});
