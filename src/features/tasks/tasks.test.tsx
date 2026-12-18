import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createDemoRuntime, demoTransport } from '../../demo/runtime';
import { renderApp } from '../../test/render';

const TASKS = '/i/atlas-travel/workspaces/ws-release/tasks';

describe('task progress', () => {
  it('shows partial completion with the failed and blocked steps', async () => {
    renderApp(`${TASKS}/task-partial`);
    expect(await screen.findByText('Partially completed')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Investigate Succeeded/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Analyze Impact Failed/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Verify Blocked/ })).toBeInTheDocument();
    expect(screen.getByText('Reported error: remote_unavailable')).toBeInTheDocument();
    expect(screen.getByText('Blocked by: change_impact')).toBeInTheDocument();
  });

  it('reopens a task by its ID with persisted state after a fresh load', async () => {
    const first = renderApp('/i/atlas-travel/chat?workspace=ws-release');
    await userEvent.type(await screen.findByLabelText('Message AI-DLC'), 'Why is sharing slow?');
    await userEvent.click(screen.getByRole('button', { name: 'Advanced' }));
    await userEvent.click(screen.getByLabelText('Investigate'));
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Completed', { selector: '.badge' })).toBeInTheDocument();
    const path = first.router.state.location.pathname;
    first.unmount();

    renderApp(path);
    expect(await screen.findByText('Completed', { selector: '.badge' })).toBeInTheDocument();
    expect(await screen.findByLabelText('You')).toHaveTextContent('Why is sharing slow?');
    expect(await screen.findByText('Report: Why is sharing slow?')).toBeInTheDocument();
  });

  it('shows another member the status but not the execution detail', async () => {
    renderApp(`${TASKS}/task-partial`, { persona: 'riley' });
    expect(await screen.findByText(/Only the person who created this task/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel task' })).not.toBeInTheDocument();
  });

  it('cancels only after confirmation and shows the platform state', async () => {
    renderApp(`${TASKS}/task-approval`);
    expect(await screen.findByText('Waiting for approval')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel task' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Request cancellation' }),
    );
    expect(await screen.findByText('Cancelled', { selector: 'p > .badge' })).toBeInTheDocument();
  });

  it('reports unknown remote outcomes without calling them failures', async () => {
    const runtime = createDemoRuntime();
    runtime.transport = {
      async send(envelope, token) {
        const response = await demoTransport.send(envelope, token);
        if (envelope.operation === 'task.status') {
          const { task } = response.body as { task: Record<string, unknown> };
          Object.assign(task, { state: 'waiting', waiting_reason: 'reconciliation_required' });
        }
        return response;
      },
    };
    renderApp(`${TASKS}/task-approval`, { runtime });
    expect(await screen.findByText('Outcome unknown, needs reconciliation')).toBeInTheDocument();
    expect(screen.getByText(/is not repeated automatically/)).toBeInTheDocument();
  });

  it('offers to continue a partial task while the platform still permits a retry', async () => {
    const runtime = createDemoRuntime();
    runtime.transport = {
      async send(envelope, token) {
        const response = await demoTransport.send(envelope, token);
        if (envelope.operation === 'task.status') {
          const { task } = response.body as { task: Record<string, unknown> };
          Object.assign(task, { state: 'waiting', waiting_reason: 'retry_backoff' });
        }
        return response;
      },
    };
    renderApp(`${TASKS}/task-partial`, { runtime });
    expect(await screen.findByText('Waiting to retry')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
  });

  it('lists history across workspaces', async () => {
    renderApp('/i/atlas-travel/tasks');
    expect(
      await screen.findByRole('link', { name: 'Assess sharing consent change' }),
    ).toBeInTheDocument();
  });
});

describe('artifacts', () => {
  it('shows attribution and renders hostile content as inert text', async () => {
    const { container } = renderApp(
      '/i/atlas-travel/workspaces/ws-release/artifacts/artifact-report',
    );
    expect(
      await screen.findByText(/<script>alert\("never executed"\)<\/script>/),
    ).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(
      screen.getByText(/claimed by the publisher, not verified\)/, { selector: 'dd' }),
    ).toBeInTheDocument();
  });
});
