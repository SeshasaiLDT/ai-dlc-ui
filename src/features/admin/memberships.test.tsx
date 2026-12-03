import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { demoAdmin } from '../../demo/admin';
import { createDemoRuntime } from '../../demo/runtime';
import type { Runtime } from '../../runtime';
import type { Member } from '../../platform/extensions';
import { createHttpExtensions } from '../../platform/httpExtensions';
import { renderApp } from '../../test/render';

const ADMIN = '/i/atlas-travel/admin';

/** The platform's membership contract, behind the real HTTP adapter. */
async function platform({ auditRecorded = true } = {}) {
  const { current } = await demoAdmin.get('demo:riley', { initiative_id: 'atlas-travel' });
  let version = 1;
  const member: Member = {
    principal_id: 'pat',
    roles: ['developer', 'reviewer'],
    enabled: true,
    etag: 'v1',
  };
  const writes: Record<string, unknown>[] = [];
  const replace = (changes: Partial<Member>) =>
    Object.assign(member, changes, { etag: `v${++version}` });
  const { admin } = createHttpExtensions({
    async send({ operation, request }) {
      const ok = (body: object) => ({ status: 200, body: structuredClone(body) });
      if (operation === 'initiative.get') return ok({ revision: 1, profile: current.profile });
      if (operation === 'initiative.revisions') {
        const { revision, reason, created_at, source_revision } = current;
        return ok({
          current_revision: 1,
          items: [{ revision, reason, created_at, source_revision }],
        });
      }
      if (operation === 'membership.list') return ok({ items: [member] });
      const change = request as Member & { expected_etag?: string };
      writes.push(structuredClone(request) as Record<string, unknown>);
      if (change.expected_etag !== member.etag) {
        return { status: 409, body: { error: 'stale_membership' } };
      }
      replace({ roles: change.roles, enabled: change.enabled });
      return ok({ ...member, audit_recorded: auditRecorded });
    },
  });
  const base = createDemoRuntime();
  const runtime: Runtime = { ...base, ext: { ...base.ext, admin } };
  return { runtime, writes, replace };
}

async function editPat(options?: Parameters<typeof platform>[0]) {
  const server = await platform(options);
  renderApp(ADMIN, { persona: 'riley', runtime: server.runtime });
  await userEvent.click(await screen.findByRole('button', { name: 'Edit pat' }));
  return server;
}

const box = (name: string) => screen.getByRole('checkbox', { name });
const save = () => screen.getByRole('button', { name: 'Save member' });
const checkedRoles = () =>
  ['viewer', 'analyst', 'developer', 'reviewer', 'initiative admin'].filter(
    (name) => (box(name) as HTMLInputElement).checked,
  );

describe('editing a membership', () => {
  it('loads every role the member holds', async () => {
    await editPat();
    expect(checkedRoles()).toEqual(['developer', 'reviewer']);
  });

  it('sends the whole role set and its version when only enabled changes', async () => {
    const { writes } = await editPat();
    await userEvent.click(box('Enabled'));
    await userEvent.click(save());
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes).toEqual([
      {
        initiative_id: 'atlas-travel',
        principal_id: 'pat',
        roles: ['developer', 'reviewer'],
        enabled: false,
        expected_etag: 'v1',
      },
    ]);
    expect(await screen.findByText('Member saved.')).toBeInTheDocument();
  });

  it('changes the role set only as the administrator chooses, by keyboard', async () => {
    const { writes } = await editPat();
    box('developer').focus();
    await userEvent.keyboard(' ');
    await userEvent.tab();
    expect(box('reviewer')).toHaveFocus();
    box('viewer').focus();
    await userEvent.keyboard(' ');
    await userEvent.click(save());
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ roles: ['reviewer', 'viewer'], enabled: true });
  });

  it('shows a stale version as a conflict and requires a reload before saving again', async () => {
    const { writes, replace } = await editPat();
    replace({ roles: ['developer', 'reviewer', 'analyst'] }); // someone else
    await userEvent.click(box('Enabled'));
    await userEvent.click(save());
    expect(await screen.findByRole('alert')).toHaveTextContent('changed by someone else');
    expect(save()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit pat' })).toBeDisabled();
    expect(screen.getByLabelText('Member ID')).toBeDisabled();
    fireEvent.submit(save().closest('form')!);
    expect(writes).toHaveLength(1);

    await userEvent.click(
      screen.getByRole('button', { name: 'Discard my changes and load the current member' }),
    );
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(checkedRoles()).toEqual(['analyst', 'developer', 'reviewer']);
    expect(box('Enabled')).toBeChecked();
    await userEvent.click(box('Enabled'));
    await userEvent.click(save());
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]).toMatchObject({
      roles: ['developer', 'reviewer', 'analyst'],
      enabled: false,
      expected_etag: 'v2',
    });
  });

  it('will not overwrite an existing member typed in by ID', async () => {
    const server = await platform();
    renderApp(ADMIN, { persona: 'riley', runtime: server.runtime });
    await userEvent.type(await screen.findByLabelText('Member ID'), 'pat');
    expect(screen.getByText(/is already a member/)).toBeInTheDocument();
    expect(save()).toBeDisabled();
    fireEvent.submit(save().closest('form')!);
    expect(server.writes).toEqual([]);
  });

  it('says when a saved change was not recorded in the audit trail', async () => {
    await editPat({ auditRecorded: false });
    await userEvent.click(box('Enabled'));
    await userEvent.click(save());
    expect(await screen.findByText(/did not record the outcome/)).toBeInTheDocument();
  });
});
