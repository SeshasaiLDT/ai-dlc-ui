import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { demoApprovals } from '../../demo/approvals';
import { createDemoRuntime } from '../../demo/runtime';
import { renderApp } from '../../test/render';

const APPROVAL = '/i/atlas-travel/approvals?approval=approval-push';
const DIFF = '/i/atlas-travel/workspaces/ws-release/artifacts/artifact-diff';
const request = {
  initiative_id: 'atlas-travel',
  approval_id: 'approval-push',
  expected_version: 1,
} as const;

const confirm = (name: string) =>
  userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));

describe('action approvals', () => {
  it('shows the action, reason, target and diff, and keeps a verdict separate', async () => {
    renderApp(APPROVAL, { persona: 'riley' });
    expect(await screen.findByText('git.commit')).toBeInTheDocument();
    expect(screen.getByText('repository atlas-travel-api, branch main')).toBeInTheDocument();
    expect(screen.getByText(/requires human approval/)).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Proposed changes' })).toHaveTextContent(
      'require_consent',
    );
    // A passing verification verdict is attached, and the approval is still pending.
    expect(
      await screen.findByRole('region', { name: 'Verification report (advisory)' }),
    ).toHaveTextContent('"verdict": "pass"');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });

  it('records a decision once and reads it back with task state and audit record', async () => {
    const runtime = createDemoRuntime();
    const decide = vi.fn(demoApprovals.decide);
    runtime.ext.approvals = { ...demoApprovals, decide };
    renderApp(APPROVAL, { persona: 'riley', runtime });
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await confirm('Confirm approval');
    expect(await screen.findByTestId('decision-record')).toHaveTextContent('Approved by riley');
    expect(await screen.findByText(/· Queued/)).toBeInTheDocument();
    expect(await screen.findByText('approval.approved')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(decide).toHaveBeenCalledTimes(1);
  });

  it('offers no decision to the requester, and the server refuses one anyway', async () => {
    renderApp(APPROVAL, { persona: 'dana' });
    expect(await screen.findByText(/You cannot decide this request/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    for (const persona of ['dana', 'vic']) {
      await expect(
        demoApprovals.decide(`demo:${persona}`, { ...request, decision: 'approve' }),
      ).rejects.toMatchObject({ status: 403 });
    }
  });

  it('records nothing for a stale decision and shows what was actually decided', async () => {
    renderApp(APPROVAL, { persona: 'riley' });
    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    // Another approver rejects while the dialog is open.
    await demoApprovals.decide('demo:riley', { ...request, decision: 'reject' });
    await confirm('Confirm approval');
    expect(await screen.findByText(/Nothing was recorded by you/)).toBeInTheDocument();
    expect(await screen.findByTestId('decision-record')).toHaveTextContent('Rejected by riley');
  });

  it('shows the platform gap and offers no decision in platform mode', async () => {
    renderApp(APPROVAL, {
      persona: 'riley',
      runtime: { ...createDemoRuntime(), mode: 'platform', ext: {} },
    });
    expect(await screen.findByTestId('unavailable')).toHaveTextContent('approval.approve');
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });
});

describe('artifact sign-off', () => {
  it('records approval for a permitted approver', async () => {
    renderApp(DIFF, { persona: 'riley' });
    await userEvent.click(await screen.findByRole('button', { name: 'Approve this content' }));
    await confirm('Record approval');
    expect(await screen.findByTestId('signoff-record')).toHaveTextContent('Approved by riley');
    expect(await screen.findByText('artifact.approved')).toBeInTheDocument();
  });

  it('surfaces the server refusal for a member without approval permission', async () => {
    renderApp(DIFF, { persona: 'dana' });
    await userEvent.click(await screen.findByRole('button', { name: 'Approve this content' }));
    await confirm('Record approval');
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent(
      'did not authorize',
    );
    expect(screen.queryByTestId('signoff-record')).not.toBeInTheDocument();
  });
});
