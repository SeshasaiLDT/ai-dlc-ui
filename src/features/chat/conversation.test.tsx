import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createDemoRuntime, demoTransport } from '../../demo/runtime';
import type { Envelope, Transport } from '../../platform/client';
import type { RouteOutcome } from '../../platform/extensions';
import type { Runtime } from '../../runtime';
import { renderApp } from '../../test/render';

const BASE = '/i/atlas-travel';
const NEW_CHAT = `${BASE}/chat?workspace=ws-release`;
const CONSULT = `${BASE}/chat/ws-release/sess-consent`;
const HELP = `${BASE}/chat/ws-release/sess-help`;

function recording(
  intercept?: (
    envelope: Envelope,
    next: () => ReturnType<Transport['send']>,
  ) => ReturnType<Transport['send']>,
  routing?: Runtime['ext']['routing'],
) {
  const sent: Envelope[] = [];
  const base = createDemoRuntime();
  const runtime: Runtime = {
    ...base,
    ext: routing ? { ...base.ext, routing } : base.ext,
    transport: {
      send(envelope, token) {
        sent.push(envelope);
        const next = () => demoTransport.send(envelope, token);
        return intercept ? intercept(envelope, next) : next();
      },
    },
  };
  return { runtime, sent, count: (op: string) => sent.filter((e) => e.operation === op).length };
}

const send = async (text: string) => {
  await userEvent.type(await screen.findByLabelText('Message AI-DLC'), text);
  await userEvent.click(screen.getByRole('button', { name: 'Send' }));
};

describe('history and reopening', () => {
  it('lists the workspace conversations and reopens one from the platform', async () => {
    const { router } = renderApp(NEW_CHAT);
    const history = await screen.findByRole('navigation', { name: 'Conversations' });
    expect(await within(history).findByText('Why does sharing skip consent?')).toBeInTheDocument();
    await userEvent.click(
      within(history).getByRole('link', { name: 'Why does sharing skip consent?' }),
    );
    expect(router.state.location.pathname).toBe('/i/atlas-travel/chat/ws-release/sess-consent');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Why does sharing skip consent?' }),
    ).toBeInTheDocument();
    const turns = await screen.findAllByLabelText('You');
    expect(turns.map((turn) => turn.textContent)).toEqual([
      'Why does sharing skip consent, and what would a fix change?',
      'Implement the consent check in atlas-travel-api',
    ]);
    expect(
      within(history).getByRole('link', { name: 'Why does sharing skip consent?' }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('filters the loaded conversations by title', async () => {
    renderApp(NEW_CHAT);
    const history = await screen.findByRole('navigation', { name: 'Conversations' });
    await within(history).findByText('help');
    await userEvent.type(screen.getByLabelText('Search conversations'), 'consent');
    expect(within(history).queryByText('help')).not.toBeInTheDocument();
    expect(within(history).getByText('Why does sharing skip consent?')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Search conversations'));
    await userEvent.type(screen.getByLabelText('Search conversations'), 'zzz');
    expect(within(history).getByText('No loaded conversation matches.')).toBeInTheDocument();
  });

  it('switches workspace from the sidebar without leaving the conversation interface', async () => {
    const { router } = renderApp(CONSULT);
    await screen.findByRole('heading', { level: 1, name: 'Why does sharing skip consent?' });
    const select = screen.getByLabelText('Workspace');
    expect(select).toHaveValue('ws-release');
    expect(screen.getByLabelText('Initiative')).toHaveValue('atlas-travel');
    await userEvent.click(screen.getByRole('link', { name: 'New chat' }));
    expect(router.state.location.pathname).toBe('/i/atlas-travel/chat');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'What should we work on?' }),
    ).toBeInTheDocument();
  });

  it('sends the old Ask address to the conversation, keeping the workspace', async () => {
    const { router } = renderApp(`${BASE}/ask?workspace=ws-release`);
    await screen.findByLabelText('Message AI-DLC');
    expect(router.state.location.pathname).toBe('/i/atlas-travel/chat');
    expect(router.state.location.search).toBe('?workspace=ws-release');
  });
});

describe('what the platform did', () => {
  it('shows a partial failure with its real error, the successful result and its citation', async () => {
    renderApp(CONSULT);
    const results = await screen.findAllByLabelText('AI-DLC response');
    const partial = results[0];
    expect(await within(partial).findByText('Partially completed')).toBeInTheDocument();
    expect(within(partial).getByText('remote_unavailable')).toBeInTheDocument();
    expect(within(partial).getByText(/Analyze Impact did not finish/)).toBeInTheDocument();
    expect(within(partial).getByText(/Verify was blocked by change_impact/)).toBeInTheDocument();
    expect(
      within(partial).getByText('Sharing sends before consent is checked.'),
    ).toBeInTheDocument();
    // A citation opens and focuses the source it names.
    const sources = within(partial).getByText('Sources (1)').closest('details')!;
    expect(sources).not.toHaveAttribute('open');
    await userEvent.click(within(partial).getByRole('button', { name: 'Source ev-1' }));
    await waitFor(() => expect(sources).toHaveAttribute('open'));
    await waitFor(() =>
      expect(document.activeElement).toHaveTextContent(/ev-1.*repository atlas-travel-api/),
    );
  });

  it('lists generated artifacts with a lazy preview', async () => {
    renderApp(CONSULT);
    const artifacts = await screen.findByText('Verification report (advisory)');
    expect(artifacts).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Proposed changes' })).not.toBeInTheDocument();
  });

  it('offers a retry that sends the request again as a new turn in the same conversation', async () => {
    const { runtime, count } = recording();
    renderApp(CONSULT, { runtime });
    const retry = await screen.findByRole('button', { name: 'Try again' });
    await userEvent.click(retry);
    await waitFor(() => expect(count('task.create')).toBe(1));
    expect(count('session.start')).toBe(0);
    await waitFor(() => expect(screen.getAllByLabelText('You')).toHaveLength(3));
  });

  it('requests cancellation of a running request and shows the platform’s answer', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const { runtime } = recording(async (envelope, next) => {
      if (envelope.operation === 'task.resume') await held;
      return next();
    });
    renderApp(NEW_CHAT, { runtime });
    await send('Look into slow sharing');
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Request cancellation' }));
    await waitFor(() =>
      expect(screen.getByLabelText('AI-DLC response')).toHaveAttribute(
        'data-task-state',
        'cancelled',
      ),
    );
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    release();
  });
});

describe('approvals in the conversation', () => {
  it('shows the request to an approver, who decides it in place', async () => {
    renderApp(CONSULT, { persona: 'riley' });
    const request = await screen.findByRole('region', {
      name: /Approval request: Commit consent check/i,
    });
    expect(within(request).getByText(/atlas-travel-api, branch main/)).toBeInTheDocument();
    expect(within(request).getByText('Waiting for a decision')).toBeInTheDocument();
    await userEvent.click(within(request).getByRole('button', { name: 'Approve' }));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Confirm approval' }),
    );
    expect(await within(request).findByTestId('decision-record')).toHaveTextContent(
      'Approved by riley',
    );
  });

  it('does not let the requester decide their own request', async () => {
    renderApp(CONSULT, { persona: 'dana' });
    const request = await screen.findByRole('region', { name: /Approval request/i });
    expect(within(request).getByText(/You cannot decide this request/)).toBeInTheDocument();
    expect(within(request).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('records human sign-off of an artifact from the conversation', async () => {
    renderApp(CONSULT, { persona: 'riley' });
    await userEvent.click(
      await screen.findByRole('button', { name: /Approve “Consent check diff”/ }),
    );
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Record approval' }),
    );
    await waitFor(() => expect(screen.getAllByTestId('signoff-record').length).toBeGreaterThan(0));
    expect(screen.getAllByTestId('signoff-record')[0]).toHaveTextContent('Approved by riley');
  });
});

describe('when Auto routing cannot resolve a request', () => {
  it('explains an unresolved request and offers the actions this person has', async () => {
    renderApp(HELP);
    const card = await screen.findByLabelText('AI-DLC needs more information');
    expect(within(card).getByText(/could not tell which action fits/)).toBeInTheDocument();
    expect(within(card).getByText('Needs clarification')).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('button', { name: 'Investigate' }));
    expect(screen.getByRole('button', { name: 'Advanced' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByLabelText('Investigate')).toBeChecked();
    expect(screen.getByLabelText('Message AI-DLC')).toHaveValue('help');
  });

  it('records the message without a task, and says why, when a new request is unresolved', async () => {
    const { runtime, count } = recording();
    renderApp(NEW_CHAT, { runtime });
    await send('hello');
    expect(await screen.findByLabelText('AI-DLC needs more information')).toBeInTheDocument();
    expect(count('task.create')).toBe(0);
    expect(count('session.append_event')).toBe(1);
    expect(screen.getByLabelText('You')).toHaveTextContent('hello');
  });

  it('asks for the missing input, then runs the task with exactly what was supplied', async () => {
    const { runtime, sent } = recording();
    renderApp(NEW_CHAT, { runtime });
    await send('Implement the consent check');
    const card = await screen.findByLabelText('AI-DLC needs more information');
    expect(within(card).getByText(/I need a little more/)).toBeInTheDocument();
    const continueButton = within(card).getByRole('button', { name: 'Continue' });
    expect(continueButton).toBeDisabled();
    await userEvent.selectOptions(
      await within(card).findByRole('combobox', { name: 'Repository' }),
      'atlas-travel-api',
    );
    await userEvent.click(continueButton);
    const progress = await screen.findByRole('list', { name: 'Progress' });
    expect(progress).toHaveTextContent('Implement');
    const plan = sent.find((item) => item.operation === 'task.submit_plan')!;
    expect(
      (plan.request as { steps: { invocation: { input: unknown } }[] }).steps[0].invocation.input,
    ).toEqual({ objective: 'Implement the consent check', repository_id: 'atlas-travel-api' });
    // The user's answer is part of the conversation.
    expect(await screen.findAllByLabelText('You')).toHaveLength(2);
    expect(screen.queryByLabelText('AI-DLC needs more information')).not.toBeInTheDocument();
  });

  it.each<[RouteOutcome['outcome'], RegExp, boolean]>([
    ['unavailable', /No available service/, true],
    ['denied', /does not allow this request/, false],
    ['invalid', /was not accepted as written/, true],
  ])('reports %s in plain words', async (outcome, message, offersActions) => {
    const { runtime } = recording(undefined, {
      async resolve() {
        return {
          outcome: outcome as 'denied',
          reason: 'some_reason',
          capability: null,
          workflow: null,
          missing_inputs: [],
        };
      },
    });
    renderApp(NEW_CHAT, { runtime });
    await send('Please do something');
    const card = await screen.findByLabelText('AI-DLC needs more information');
    expect(within(card).getByText(message)).toBeInTheDocument();
    expect(!!within(card).queryByRole('list', { name: 'Choose an action' })).toBe(offersActions);
    expect(within(card).getByText('some_reason')).toBeInTheDocument();
  });
});

describe('who may start work', () => {
  it('does not offer a read-only member a prompt that would be refused', async () => {
    renderApp(NEW_CHAT, { persona: 'vic' });
    const box = await screen.findByLabelText('Message AI-DLC');
    expect(box).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(screen.getAllByText(/can read work but not start it/).length).toBeGreaterThan(0);
  });
});

describe('frame', () => {
  it('collapses and reopens the sidebar', async () => {
    renderApp(NEW_CHAT);
    const toggle = await screen.findByRole('button', { name: 'Collapse sidebar' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(toggle);
    expect(screen.queryByRole('navigation', { name: 'Primary' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open sidebar' }));
    expect(await screen.findByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
    localStorage.clear();
  });

  it('switches between light and dark from settings and remembers it', async () => {
    renderApp(NEW_CHAT);
    await userEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    const dialog = await screen.findByRole('dialog', { name: 'Settings' });
    await userEvent.click(within(dialog).getByLabelText(/Dark/));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem('aidlc.theme')).toBe('dark');
    await userEvent.click(within(dialog).getByLabelText(/Light/));
    expect(document.documentElement.dataset.theme).toBe('light');
    localStorage.clear();
  });

  it('keeps administration out of the sidebar unless the server permits it', async () => {
    renderApp(NEW_CHAT, { persona: 'dana' });
    const nav = await screen.findByRole('navigation', { name: 'Primary' });
    expect(within(nav).getByRole('link', { name: 'Approvals' })).toBeInTheDocument();
    expect(within(nav).queryByText('Administration')).not.toBeInTheDocument();
  });

  it('offers to create a workspace when there is none, then opens a conversation in it', async () => {
    let created = false;
    const { runtime } = recording(async (envelope, next) => {
      if (envelope.operation === 'workspace.list' && !created) {
        return { status: 200, body: { items: [], next_cursor: null } };
      }
      if (envelope.operation === 'workspace.create') created = true;
      return next();
    });
    const { router } = renderApp(`${BASE}/chat`, { runtime });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Create a workspace first' }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Message AI-DLC')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New workspace' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'First workspace');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create workspace' }));
    await waitFor(() => expect(router.state.location.search).toContain('workspace='));
    expect(await screen.findByLabelText('Message AI-DLC')).toBeInTheDocument();
  });
});
