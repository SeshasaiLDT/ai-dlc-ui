import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createDemoRuntime, demoTransport } from '../../demo/runtime';
import { renderApp } from '../../test/render';

const send = (persona: string, operation: string, request: object) =>
  demoTransport.send({ operation, request }, `demo:${persona}`);

describe('global initiative management', () => {
  it('opens the admin portal without any initiative membership and creates an initiative', async () => {
    const runtime = createDemoRuntime();
    renderApp('/initiatives', {
      persona: 'pat',
      runtime: { ...runtime, ext: { ...runtime.ext, initiatives: { list: async () => [] } } },
    });
    await userEvent.click(await screen.findByRole('link', { name: 'Admin portal' }));
    await userEvent.click(await screen.findByRole('link', { name: 'Create initiative' }));
    await userEvent.type(await screen.findByLabelText('Initiative ID'), 'greenfield');
    await userEvent.type(screen.getByLabelText('Name'), 'Greenfield');
    await userEvent.type(screen.getByLabelText('Description'), 'A new project');
    expect(screen.getByLabelText('First administrator')).toHaveValue('pat');
    await userEvent.click(screen.getByRole('button', { name: 'Validate' }));
    await screen.findByText(/Validation passed/);
    await userEvent.click(screen.getByRole('button', { name: 'Create initiative' }));
    await screen.findByText(/Created\. pat/);
    await userEvent.click(screen.getByRole('link', { name: 'All initiatives' }));
    expect(await screen.findByRole('heading', { name: 'Greenfield' })).toBeVisible();
  });

  it('edits and confirms logical deletion, removing the initiative from member access', async () => {
    renderApp('/admin/initiatives', { persona: 'pat' });
    await userEvent.click(await screen.findByRole('link', { name: 'Edit Atlas Travel' }));
    const name = await screen.findByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Atlas updated');
    await userEvent.click(screen.getByRole('button', { name: 'Validate' }));
    await screen.findByText('Validation passed.');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await screen.findByText(/Saved revision 2/);
    await userEvent.click(screen.getByRole('link', { name: 'All initiatives' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Atlas updated' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Delete initiative' })).toBeDisabled();
    await userEvent.type(
      within(dialog).getByLabelText('Type atlas-travel to confirm'),
      'atlas-travel',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete initiative' }));
    await screen.findByText(/Initiative deleted from active use/);
    expect(await screen.findByRole('link', { name: 'View Atlas updated' })).toBeVisible();
    expect((await send('dana', 'access.get', { initiative_id: 'atlas-travel' })).status).toBe(403);
    expect(await createDemoRuntime().ext.initiatives!.list('demo:dana')).not.toContainEqual(
      expect.objectContaining({ initiative_id: 'atlas-travel' }),
    );
  });

  it('does not expose global management to an initiative-only admin', async () => {
    renderApp('/admin/initiatives', { persona: 'riley' });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'do not have platform administration access',
    );
    expect(screen.queryByRole('link', { name: 'Create initiative' })).toBeNull();
    expect((await send('riley', 'initiative.admin.list', {})).status).toBe(403);
    expect(
      (
        await send('riley', 'initiative.admin.delete', {
          initiative_id: 'atlas-travel',
          expected_revision: 1,
          confirmation: 'atlas-travel',
        })
      ).status,
    ).toBe(403);
  });
});
