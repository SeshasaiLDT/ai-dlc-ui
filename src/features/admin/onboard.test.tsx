import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createDemoRuntime, demoTransport } from '../../demo/runtime';
import { renderApp } from '../../test/render';

const PAGE = '/i/atlas-travel/admin/onboard';
const button = (name: string) => screen.getByRole('button', { name });
const platform = (persona: string, operation: string, request: object) =>
  demoTransport.send({ operation, request }, `demo:${persona}`);

async function fill(id: string) {
  renderApp(PAGE, { persona: 'pat' });
  await userEvent.type(await screen.findByLabelText('Initiative ID'), id);
  await userEvent.type(screen.getByLabelText('Name'), 'Gamma');
  await userEvent.type(screen.getByLabelText('First administrator'), 'riley');
}

describe('onboarding an initiative', () => {
  it('validates without creating, then creates and names the first administrator', async () => {
    await fill('gamma');
    expect(button('Create initiative')).toBeDisabled();
    await userEvent.click(button("Copy this initiative's configuration"));
    await screen.findByDisplayValue(/"atlas-travel-api"/);
    await userEvent.click(button('Validate'));
    expect(await screen.findByText(/Validation passed\. Nothing has been created/)).toBeVisible();
    expect(await createDemoRuntime().ext.initiatives!.list('demo:riley')).toHaveLength(1);

    await userEvent.click(button('Create initiative'));
    expect(await screen.findByText(/Created\. riley is its first administrator/)).toBeVisible();
    expect(button('Create initiative')).toBeDisabled();
    // The administrator named can now open it; the platform administrator is not a member.
    expect(await createDemoRuntime().ext.initiatives!.list('demo:riley')).toContainEqual(
      expect.objectContaining({ initiative_id: 'gamma', name: 'Gamma' }),
    );
    expect((await platform('riley', 'access.get', { initiative_id: 'gamma' })).body).toMatchObject({
      can_manage_configuration: true,
    });
    expect((await platform('pat', 'access.get', { initiative_id: 'gamma' })).status).toBe(403);
  });

  it('shows the platform’s findings and creates nothing', async () => {
    await fill('gamma');
    // The template has every integration off; switching Git writes on makes it inconsistent.
    const editor = screen.getByLabelText('Configuration (JSON)');
    const profile = JSON.parse((editor as HTMLTextAreaElement).value);
    profile.policies.git_write.enabled = true;
    fireEvent.change(editor, { target: { value: JSON.stringify(profile) } });
    await userEvent.click(button('Validate'));
    expect(await screen.findByText(/Validation failed\. Nothing was created/)).toBeVisible();
    expect(screen.getByText(/Enable the git integration/)).toBeInTheDocument();
    expect(button('Create initiative')).toBeDisabled();

    fireEvent.change(editor, { target: { value: '{ not json' } });
    expect(screen.getByText(/not a JSON object yet/)).toBeInTheDocument();
    expect(button('Validate')).toBeDisabled();
  });

  it('refuses an ID that is taken', async () => {
    await fill('field-operations');
    await userEvent.click(button('Validate'));
    await screen.findByText(/Validation passed/);
    await userEvent.click(button('Create initiative'));
    expect(await screen.findByRole('alert')).toHaveTextContent('already exists');
  });

  it('is for platform administrators only, in the console and at the platform', async () => {
    renderApp(PAGE, { persona: 'riley' });
    expect(await screen.findByRole('alert')).toHaveTextContent('do not have administration access');
    const nav = await screen.findByRole('navigation', { name: 'Primary' });
    expect(within(nav).queryByRole('link', { name: 'Manage initiatives' })).toBeNull();
    const refused = await platform('riley', 'initiative.onboard', {
      initiative_id: 'gamma',
      administrator_id: 'riley',
      profile: {},
      dry_run: true,
    });
    expect(refused).toEqual({ status: 403, body: { error: 'authorization_failed' } });
  });
});
