import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { CAPABILITIES, CAPABILITY_LABELS } from '../../app/capabilities';
import { createDemoRuntime, demoTransport } from '../../demo/runtime';
import type { Envelope, Transport } from '../../platform/client';
import { PlatformError } from '../../platform/errors';
import type { PlanStep } from '../../platform/types';
import type { Runtime } from '../../runtime';
import { renderApp } from '../../test/render';
import { emptyForm, problems, stepFor } from './actions';
import { subscribe } from './submission';

const ASK = '/i/atlas-travel/ask?workspace=ws-release';

function recording(
  intercept?: (
    envelope: Envelope,
    next: () => ReturnType<Transport['send']>,
  ) => ReturnType<Transport['send']>,
) {
  const sent: Envelope[] = [];
  const runtime: Runtime = {
    ...createDemoRuntime(),
    transport: {
      send(envelope, token) {
        sent.push(envelope);
        const next = () => demoTransport.send(envelope, token);
        return intercept ? intercept(envelope, next) : next();
      },
    },
  };
  const count = (operation: string) => sent.filter((item) => item.operation === operation).length;
  return { runtime, sent, count };
}

describe('explicit action routing', () => {
  const filled = {
    ...emptyForm,
    objective: 'Do the thing',
    changeDescription: 'Rename a field',
    repositoryId: 'atlas-travel-api',
    subjectArtifactId: 'art-1',
    criteria: 'Consent is checked\nTests pass',
  };

  it.each(CAPABILITIES)('maps %s to exactly that capability', (capability) => {
    expect(problems(capability, filled)).toEqual([]);
    expect(stepFor(capability, filled)).toMatchObject({
      step_id: capability,
      capability,
      dependencies: [],
    });
  });

  it('sends only the fields each input contract allows', () => {
    expect(stepFor('verification', filled).invocation.input).toEqual({
      objective: 'Do the thing',
      subject_artifact_id: 'art-1',
      acceptance_criteria: [
        { criterion_id: 'c1', statement: 'Consent is checked' },
        { criterion_id: 'c2', statement: 'Tests pass' },
      ],
    });
    expect(stepFor('implementation', filled).invocation.input).toEqual({
      objective: 'Do the thing',
      repository_id: 'atlas-travel-api',
    });
  });

  it('submits the chosen action once and opens the task', async () => {
    const { runtime, sent, count } = recording();
    const { router } = renderApp(ASK, { runtime });
    await userEvent.click(await screen.findByLabelText(CAPABILITY_LABELS.code_analysis));
    await userEvent.type(screen.getByLabelText('What do you want done?'), 'Map sharing code');
    await userEvent.dblClick(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/\/tasks\/task-/));
    expect(count('task.create')).toBe(1);
    const plan = sent.find((item) => item.operation === 'task.submit_plan')!;
    expect((plan.request as { steps: PlanStep[] }).steps.map((step) => step.capability)).toEqual([
      'code_analysis',
    ]);
  });

  it('ignores a submit that arrives as the first one finishes, before navigation', async () => {
    const { runtime, count } = recording();
    const { router } = renderApp(ASK, { runtime });
    await userEvent.click(await screen.findByLabelText(CAPABILITY_LABELS.code_analysis));
    await userEvent.type(screen.getByLabelText('What do you want done?'), 'Map sharing code');
    const button = screen.getByRole('button', { name: 'Submit' });
    const form = button.closest('form')!;
    let late = 0;
    const unsubscribe = subscribe(() => {
      // The stored submission is cleared on success, while this screen is still showing.
      if (!count('task.start') || late++) return;
      queueMicrotask(() => fireEvent.submit(form));
    });
    await userEvent.click(button);
    await waitFor(() => expect(router.state.location.pathname).toMatch(/\/tasks\/task-/));
    unsubscribe();
    expect(late).toBeGreaterThan(0);
    expect(count('task.create')).toBe(1);
  });

  it('shows the workflow the routing service selected for Auto', async () => {
    const { runtime } = recording();
    renderApp(ASK, { runtime });
    await userEvent.type(await screen.findByLabelText('What do you want done?'), 'Sort it out');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByTestId('selected-route')).toHaveTextContent(
      'demo-investigate-then-assess (Investigate → Analyze Impact)',
    );
  });

  it('offers no Auto mode when the platform has no routing operation', async () => {
    const { runtime } = recording();
    renderApp(ASK, { runtime: { ...runtime, ext: {} } });
    expect(await screen.findByLabelText('Auto')).toBeDisabled();
    expect(screen.getByTestId('auto-unavailable')).toBeInTheDocument();
    expect(screen.getByLabelText('Investigate')).toBeChecked();
  });
});

describe('slow and uncertain submissions', () => {
  it('does not create a second task while the first is slow, even after navigating', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const { runtime, count } = recording(async (envelope, next) => {
      const response = await next();
      if (envelope.operation === 'task.create') await held;
      return response;
    });
    const { router } = renderApp(ASK, { runtime });
    await userEvent.type(await screen.findByLabelText('What do you want done?'), 'Slow one');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByRole('button', { name: 'Submitting…' })).toBeDisabled();

    await router.navigate('/i/atlas-travel/approvals');
    await router.navigate(ASK);
    expect(await screen.findByRole('button', { name: 'Submitting…' })).toBeDisabled();
    release();
    await waitFor(() => expect(count('task.start')).toBe(1));
    expect(count('task.create')).toBe(1);
  });

  it('does not retry a task creation whose outcome is unknown', async () => {
    const { runtime, count } = recording((envelope, next) =>
      envelope.operation === 'task.create'
        ? Promise.reject(new PlatformError(0, 'network'))
        : next(),
    );
    renderApp(ASK, { runtime });
    await userEvent.type(await screen.findByLabelText('What do you want done?'), 'Lost reply');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('may or may not have been created');
    expect(count('task.create')).toBe(1);
  });

  it('continues the same task when a later stage fails', async () => {
    let failures = 1;
    const { runtime, count } = recording((envelope, next) =>
      envelope.operation === 'task.start' && failures-- > 0
        ? Promise.resolve({ status: 503, body: { error: 'execution_storage_failed' } })
        : next(),
    );
    const { router } = renderApp(ASK, { runtime });
    await userEvent.type(await screen.findByLabelText('What do you want done?'), 'Flaky start');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Continue this task' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/\/tasks\/task-/));
    expect(count('task.create')).toBe(1);
    expect(count('task.start')).toBe(2);
  });
});
