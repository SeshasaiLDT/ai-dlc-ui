import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { demoAdmin } from '../../demo/admin';
import { createDemoRuntime } from '../../demo/runtime';
import { renderApp } from '../../test/render';

const ADMIN = '/i/atlas-travel/admin';
const scope = { initiative_id: 'atlas-travel' };
const button = (name: string) => screen.getByRole('button', { name });

describe('initiative administration', () => {
  it('requires a passing validation of the exact draft before activation', async () => {
    renderApp(ADMIN, { persona: 'riley' });
    const git = await screen.findByLabelText('Git');
    expect(button('Activate')).toBeDisabled();

    await userEvent.click(git); // Git writes stay enabled: invalid
    await userEvent.click(button('Validate'));
    expect(await screen.findByText(/Validation failed/)).toBeInTheDocument();
    expect(screen.getByText(/Enable the git integration/)).toBeInTheDocument();
    expect(button('Activate')).toBeDisabled();

    await userEvent.click(git);
    await userEvent.type(screen.getByLabelText('Name'), ' 2');
    await userEvent.click(button('Validate'));
    expect(await screen.findByText('Validation passed.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Name'), '3'); // changed since validation
    expect(button('Activate')).toBeDisabled();

    await userEvent.click(button('Validate'));
    await screen.findByText('Validation passed.');
    await userEvent.click(button('Activate'));
    expect(await screen.findByRole('heading', { name: 'Revision 2' })).toBeInTheDocument();
    expect(await screen.findByText('Revision 2 · updated')).toBeInTheDocument();

    await userEvent.click(button('Roll back to revision 1'));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Roll back' }),
    );
    expect(await screen.findByText('Revision 3 · rollback of 1')).toBeInTheDocument();
  });

  it('surfaces a conflicting activation and keeps the draft out', async () => {
    renderApp(ADMIN, { persona: 'riley' });
    await userEvent.type(await screen.findByLabelText('Name'), ' mine');
    await userEvent.click(button('Validate'));
    await screen.findByText('Validation passed.');

    const { current } = await demoAdmin.get('demo:riley', scope);
    await demoAdmin.activate('demo:riley', {
      ...scope,
      profile: current.profile,
      expected_revision: 1,
    });
    await userEvent.click(button('Activate'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your draft was not activated');
    await userEvent.click(button('Discard my draft and load the latest'));
    expect(await screen.findByRole('heading', { name: 'Revision 2' })).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('Atlas Travel');
  });

  it('refuses non-administrators in the UI and at the server boundary', async () => {
    for (const persona of ['dana', 'vic']) {
      const view = renderApp(ADMIN, { persona });
      expect(await screen.findByRole('alert')).toHaveTextContent('do not have administration');
      view.unmount();
      await expect(demoAdmin.get(`demo:${persona}`, scope)).rejects.toMatchObject({ status: 403 });
    }
    const { current } = await demoAdmin.get('demo:riley', scope);
    await expect(
      demoAdmin.activate('demo:dana', {
        ...scope,
        profile: current.profile,
        expected_revision: 1,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('shows audit history from the platform operation', async () => {
    renderApp(`${ADMIN}/audit`, { persona: 'riley' });
    expect(await screen.findByRole('heading', { name: 'Audit history' })).toBeInTheDocument();
    expect(await screen.findByText('No audit events.')).toBeInTheDocument();
  });

  it('offers no configuration writes in platform mode', async () => {
    renderApp(ADMIN, {
      persona: 'riley',
      runtime: { ...createDemoRuntime(), mode: 'platform', ext: {} },
    });
    expect(await screen.findAllByTestId('unavailable')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Activate' })).not.toBeInTheDocument();
  });
});
