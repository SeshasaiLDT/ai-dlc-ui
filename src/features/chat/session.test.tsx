import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createDemoRuntime, demoTransport } from '../../demo/runtime';
import type { Runtime } from '../../runtime';
import { renderApp } from '../../test/render';
import { clearSubmission, submissionKey, type Submission } from './submission';

const ASK = '/i/atlas-travel/chat?workspace=ws-release';
const WRITES = [
  'session.start',
  'task.create',
  'session.append_event',
  'task.submit_plan',
  'task.start',
  'task.resume',
];
const CHAIN = ['routing', ...WRITES.slice(0, -1)];
const DANA = submissionKey('dana', 'atlas-travel', 'ws-release');
const RILEY = submissionKey('riley', 'atlas-travel', 'ws-release');

/**
 * The first request for `stage` takes effect on the server, but its answer is held until
 * `release`. `rejected` answers it with a 401 instead.
 */
function holding(stage: string) {
  const sent: { operation: string; token: string }[] = [];
  let open: (rejected: boolean) => void = () => {};
  const gate = new Promise<boolean>((resolve) => (open = resolve));
  let held = false;
  async function maybeHold<T>(operation: string, answer: T): Promise<T | 'rejected'> {
    if (operation !== stage || held) return answer;
    held = true;
    return (await gate) ? 'rejected' : answer;
  }

  const base = createDemoRuntime();
  const runtime: Runtime = {
    ...base,
    transport: {
      async send(envelope, token) {
        sent.push({ operation: envelope.operation, token });
        const response = await demoTransport.send(envelope, token);
        const answer = await maybeHold(envelope.operation, response);
        return answer === 'rejected'
          ? { status: 401, body: { error: 'authentication_failed' } }
          : answer;
      },
    },
    ext: {
      ...base.ext,
      routing: {
        async resolve(token, request) {
          sent.push({ operation: 'routing', token });
          const outcome = await base.ext.routing!.resolve(token, request);
          await maybeHold('routing', outcome);
          return outcome;
        },
      },
    },
  };

  return {
    runtime,
    sent,
    reached: () => waitFor(() => expect(held).toBe(true)),
    /** Everything the old submission would do next is promise-chained, so one tick settles it. */
    async release({ rejected = false } = {}) {
      await act(async () => {
        open(rejected);
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    },
    count: (operation: string) => sent.filter((item) => item.operation === operation).length,
  };
}

async function submitAuto() {
  await userEvent.type(await screen.findByLabelText('Message AI-DLC'), 'Switch me please');
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
}

async function switchTo(persona: string) {
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  await userEvent.click(await screen.findByRole('button', { name: new RegExp(persona) }));
  await screen.findByRole('button', { name: 'Sign out' });
}

const record = (key: string) =>
  JSON.parse(sessionStorage.getItem(key) ?? 'null') as Submission | null;

function expectSignedIn(persona: string) {
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  expect(screen.getByText(persona)).toBeInTheDocument();
  expect(screen.queryByText('Your session expired.')).not.toBeInTheDocument();
}

describe('a submission belongs to the sign-in that started it', () => {
  it('sends the whole chain, then resumes, under one sign-in', async () => {
    const h = holding('nothing');
    const { router } = renderApp(ASK, { runtime: h.runtime });
    await submitAuto();
    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/\/chat\/ws-release\/session-/),
    );
    await waitFor(() => expect(h.count('task.resume')).toBe(1));
    const writes = h.sent.filter((item) => WRITES.includes(item.operation));
    expect(writes.map((item) => item.operation)).toEqual([
      'session.start',
      'task.create',
      'session.append_event',
      // One plan, one start, one resume.
      'task.submit_plan',
      'task.start',
      'task.resume',
    ]);
    expect(new Set(writes.map((item) => item.token))).toEqual(new Set(['demo:dana']));
    expect(sessionStorage.getItem(DANA)).toBeNull();
  });

  const cases = CHAIN.flatMap((stage) =>
    ['Riley Admin', 'Dana Developer'].map((persona) => [stage, persona] as const),
  );

  it.each(cases)('stops at %s when %s signs in', async (stage, persona) => {
    const h = holding(stage);
    const { router } = renderApp(ASK, { runtime: h.runtime });
    await submitAuto();
    await h.reached();
    await switchTo(persona);
    const mark = h.sent.length;
    const where = router.state.location.pathname;
    await h.release();

    expect(h.sent.slice(mark).filter((item) => WRITES.includes(item.operation))).toEqual([]);
    expect(h.count('task.resume')).toBe(0);
    expect(router.state.location.pathname).toBe(where);
    expectSignedIn(persona);
    expect(record(RILEY)).toBeNull();
    // Once a task is known, only its owner's recovery state keeps it.
    if (CHAIN.indexOf(stage) >= CHAIN.indexOf('task.create')) {
      expect(record(DANA)).toMatchObject({ phase: 'incomplete', taskId: expect.any(String) });
    } else {
      expect(record(DANA)).toBeNull();
    }
  });

  it.each(['task.create', 'task.start', 'task.resume'])(
    'keeps the new session when the old %s is rejected late',
    async (stage) => {
      for (const persona of ['Riley Admin', 'Dana Developer']) {
        const h = holding(stage);
        const view = renderApp(ASK, { runtime: h.runtime });
        await submitAuto();
        await h.reached();
        await switchTo(persona);
        const mark = h.sent.length;
        await h.release({ rejected: true });

        expectSignedIn(persona);
        expect(h.sent.slice(mark).filter((item) => WRITES.includes(item.operation))).toEqual([]);
        view.unmount();
        sessionStorage.clear();
      }
    },
  );

  it('offers the original account its unfinished task, and no one else', async () => {
    const h = holding('task.create');
    const { router } = renderApp(ASK, { runtime: h.runtime });
    await submitAuto();
    await h.reached();

    // Same user again, with the answer to task.create still outstanding: outcome unknown.
    await switchTo('Dana Developer');
    await act(() => router.navigate(ASK));
    expect(await screen.findByRole('alert')).toHaveTextContent('may or may not have been created');
    expect(h.count('task.create')).toBe(1);

    await h.release();
    expect(await screen.findByRole('alert')).toHaveTextContent('The task exists');
    const { taskId } = record(DANA)!;

    await switchTo('Riley Admin');
    await act(() => router.navigate(ASK));
    expect(await screen.findByRole('button', { name: 'Send' })).toBeEnabled();
    expect(screen.queryByText(/was not fully submitted/)).not.toBeInTheDocument();

    await switchTo('Dana Developer');
    await act(() => router.navigate(ASK));
    await userEvent.click(await screen.findByRole('button', { name: 'Continue this task' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toMatch(/\/chat\/ws-release\/session-/),
    );
    expect(taskId).toEqual(expect.any(String));
    expect(h.count('task.create')).toBe(1);
  });

  it('does not restore a dismissed record when the old answer arrives', async () => {
    const h = holding('task.create');
    renderApp(ASK, { runtime: h.runtime });
    await submitAuto();
    await h.reached();
    await switchTo('Dana Developer');
    act(() => clearSubmission(DANA));
    await h.release();
    expect(record(DANA)).toBeNull();
  });
});
