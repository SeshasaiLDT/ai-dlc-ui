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

const CHAT = '/i/atlas-travel/chat?workspace=ws-release';
const CONVERSATION = /\/chat\/ws-release\/session-/;
const advanced = () => userEvent.click(screen.getByRole('button', { name: 'Advanced' }));
const message = async (text: string) =>
  userEvent.type(await screen.findByLabelText('Message AI-DLC'), text);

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
    const { router } = renderApp(CHAT, { runtime });
    await message('Map sharing code');
    await advanced();
    await userEvent.click(screen.getByLabelText(CAPABILITY_LABELS.code_analysis));
    await userEvent.dblClick(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(CONVERSATION));
    expect(count('task.create')).toBe(1);
    const plan = sent.find((item) => item.operation === 'task.submit_plan')!;
    expect((plan.request as { steps: PlanStep[] }).steps.map((step) => step.capability)).toEqual([
      'code_analysis',
    ]);
  });

  it('ignores a submit that arrives as the first one finishes, before navigation', async () => {
    const { runtime, count } = recording();
    const { router } = renderApp(CHAT, { runtime });
    await message('Map sharing code');
    await advanced();
    await userEvent.click(screen.getByLabelText(CAPABILITY_LABELS.code_analysis));
    const button = screen.getByRole('button', { name: 'Send' });
    const form = button.closest('form')!;
    let late = 0;
    const unsubscribe = subscribe(() => {
      // The stored submission is cleared on success, while this screen is still showing.
      if (!count('task.start') || late++) return;
      queueMicrotask(() => fireEvent.submit(form));
    });
    await userEvent.click(button);
    await waitFor(() => expect(router.state.location.pathname).toMatch(CONVERSATION));
    unsubscribe();
    expect(late).toBeGreaterThan(0);
    expect(count('task.create')).toBe(1);
  });

  it('submits the steps the routing service selected for Auto, and shows them as progress', async () => {
    const { runtime, sent } = recording();
    renderApp(CHAT, { runtime });
    await message('Sort it out');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    const progress = await screen.findByRole('list', { name: 'Progress' });
    expect(progress).toHaveTextContent('Investigate');
    expect(progress).toHaveTextContent('Analyze Impact');
    const plan = sent.find((item) => item.operation === 'task.submit_plan')!;
    expect((plan.request as { steps: PlanStep[] }).steps.map((step) => step.capability)).toEqual([
      'investigation',
      'change_impact',
    ]);
    // The first message of the conversation is what the platform recorded.
    expect(await screen.findByLabelText('You')).toHaveTextContent('Sort it out');
  });

  it('keeps a follow-up in the conversation it was typed in', async () => {
    const { runtime, sent } = recording();
    const { router } = renderApp(CHAT, { runtime });
    await message('Why does sharing skip consent');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(CONVERSATION));
    const path = router.state.location.pathname;
    // Navigation publishes the new URL before React commits the conversation. Wait for the
    // first recorded turn so typing cannot target the composer that is being unmounted.
    expect(await screen.findByLabelText('You')).toHaveTextContent('Why does sharing skip consent');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
    await userEvent.type(
      screen.getByLabelText('Message AI-DLC'),
      'And what would a rollback change',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(screen.getAllByLabelText('You')).toHaveLength(2));
    expect(screen.getAllByLabelText('You')[1]).toHaveTextContent(
      'And what would a rollback change',
    );
    expect(router.state.location.pathname).toBe(path);
    const created = sent.filter((item) => item.operation === 'task.create');
    expect(created).toHaveLength(2);
    expect(
      new Set(created.map((item) => (item.request as { session_id: string }).session_id)).size,
    ).toBe(1);
    expect(sent.filter((item) => item.operation === 'session.start')).toHaveLength(1);
  });

  it('offers no Auto mode when the platform has no routing operation', async () => {
    const { runtime } = recording();
    renderApp(CHAT, { runtime: { ...runtime, ext: {} } });
    expect(await screen.findByLabelText('Auto')).toBeDisabled();
    expect(screen.getByTestId('auto-unavailable')).toBeInTheDocument();
    expect(screen.getByLabelText('Investigate')).toBeChecked();
    expect(screen.getByRole('button', { name: 'Advanced' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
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
    const { router } = renderApp(CHAT, { runtime });
    await message('Slow one');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('button', { name: 'Sending…' })).toBeDisabled();

    await router.navigate('/i/atlas-travel/approvals');
    await router.navigate(CHAT);
    expect(await screen.findByRole('button', { name: 'Sending…' })).toBeDisabled();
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
    renderApp(CHAT, { runtime });
    await message('Lost reply');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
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
    const { router } = renderApp(CHAT, { runtime });
    await message('Flaky start');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Continue this task' }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(CONVERSATION));
    expect(count('task.create')).toBe(1);
    expect(count('task.start')).toBe(2);
  });
});
