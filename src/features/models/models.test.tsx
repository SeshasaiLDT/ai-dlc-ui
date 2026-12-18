import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { demoAdmin } from '../../demo/admin';
import { demoControl } from '../../demo/connections';
import { createDemoRuntime, demoTransport } from '../../demo/runtime';
import type { ModelView } from '../../platform/types';
import type { Runtime } from '../../runtime';
import { renderApp } from '../../test/render';

const PAGE = '/i/atlas-travel/admin/models';
const scope = { initiative_id: 'atlas-travel' };

const platform = (persona: string, operation: string, request: object) =>
  demoTransport.send({ operation, request }, `demo:${persona}`);
const open = async (persona = 'pat', runtime?: Runtime) => {
  renderApp(PAGE, { persona, runtime });
  await screen.findByRole('heading', { name: 'haiku-primary' });
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const dialog = () => within(screen.getByRole('dialog'));
const tier = (name: string) => within(screen.getByRole('region', { name }));
const card = (id: string) =>
  within(screen.getByRole('heading', { name: id }).closest('li') as HTMLElement);
const budget = async () =>
  (await demoAdmin.get('demo:riley', scope)).current.profile.inference_controls!.budget!;

function runtimeWith(operation: string, answer: { status: number; body: unknown }): Runtime {
  const base = createDemoRuntime();
  return {
    ...base,
    transport: {
      send: (envelope, token) =>
        envelope.operation === operation
          ? Promise.resolve(answer)
          : base.transport.send(envelope, token),
    },
  };
}

describe('registered deployments', () => {
  it('groups deployments by the role they serve, with what an administrator needs to know', async () => {
    await open();
    expect(tier('Routing').getByText(/Haiku-class, the first tier/)).toBeInTheDocument();
    expect(tier('Routing').getByRole('heading', { name: 'haiku-primary' })).toBeInTheDocument();
    expect(tier('Standard reasoning').getByText(/Sonnet-class/)).toBeInTheDocument();
    expect(
      tier('Standard reasoning').getByRole('heading', { name: 'sonnet-primary' }),
    ).toBeInTheDocument();
    expect(tier('Deep reasoning').getByText(/Opus-class/)).toBeInTheDocument();
    expect(
      tier('Deep reasoning').getByRole('heading', { name: 'opus-primary' }),
    ).toBeInTheDocument();
    expect(
      tier('Independent review').getByRole('heading', { name: 'reviewer-primary' }),
    ).toBeInTheDocument();

    const opus = card('opus-primary');
    expect(opus.getByText('anthropic.claude-opus-demo-v1:0')).toBeInTheDocument();
    expect(opus.getByText('us.anthropic.claude-opus-demo-v1:0')).toBeInTheDocument();
    expect(opus.getByText('us-east-1 · managed service')).toBeInTheDocument();
    expect(
      opus.getByText('200,000 tokens of context, 32,000 tokens of output'),
    ).toBeInTheDocument();
    expect(opus.getByText('15.00 in, 75.00 out (USD)')).toBeInTheDocument();
    expect(opus.getByText('Enabled')).toBeInTheDocument();
    expect(opus.getByText('Available')).toBeInTheDocument();
    expect(opus.getByText('Deep reasoning')).toBeInTheDocument();
    expect(opus.getByText('public, internal')).toBeInTheDocument();
    expect(
      opus.getByText('Extended reasoning, tool calling, structured output'),
    ).toBeInTheDocument();
  });

  it('registers a deployment from a preset and the inventory, then enables it', async () => {
    await open();
    await userEvent.click(button('Register deployment'));
    const form = dialog();

    await userEvent.selectOptions(form.getByLabelText('Start from'), 'opus');
    expect(form.getByRole('checkbox', { name: 'Deep reasoning' })).toBeChecked();
    expect(form.getByRole('checkbox', { name: 'Routing' })).not.toBeChecked();
    expect(form.getByLabelText('Reasoning level')).toHaveValue('3');
    expect(form.getByRole('checkbox', { name: 'Tool calling' })).toBeChecked();
    expect(form.getByRole('checkbox', { name: 'Structured output' })).toBeChecked();
    // A preset never names a model.
    expect(form.getByLabelText('Model identifier')).toHaveValue('');

    await userEvent.type(await form.findByLabelText('Search available models'), 'opus');
    expect(form.queryByRole('button', { name: /Haiku/ })).not.toBeInTheDocument();
    await userEvent.click(form.getByRole('button', { name: 'Use Claude Opus (demo)' }));
    await userEvent.click(form.getByRole('button', { name: 'Use US Claude Opus (demo)' }));
    expect(form.getByLabelText('Model identifier')).toHaveValue('anthropic.claude-opus-demo-v1:0');
    expect(form.getByLabelText('Inference profile ID (optional)')).toHaveValue(
      'us.anthropic.claude-opus-demo-v1:0',
    );
    expect(form.getByLabelText('Region')).toHaveValue('us-east-1');

    await userEvent.type(form.getByLabelText('Deployment ID'), 'opus-secondary');
    await userEvent.click(form.getByRole('checkbox', { name: 'confidential' }));
    await userEvent.type(form.getByLabelText('Input cost (optional)'), '15.00');
    await userEvent.type(form.getByLabelText('Output cost (optional)'), '75.00');
    await userEvent.clear(form.getByLabelText('Output limit (tokens)'));
    await userEvent.type(form.getByLabelText('Output limit (tokens)'), '32000');
    await userEvent.click(form.getByRole('button', { name: 'Register deployment' }));

    expect(await screen.findByText(/Deployment registered\. It is disabled/)).toBeInTheDocument();
    const added = await tier('Deep reasoning').findByRole('heading', { name: 'opus-secondary' });
    expect(within(added.closest('li')!).getByText('Disabled')).toBeInTheDocument();
    const list = await platform('pat', 'model.list', {});
    const stored = (list.body as { items: ModelView[] }).items.find(
      (item) => item.spec.deployment_id === 'opus-secondary',
    )!;
    expect(stored.enabled).toBe(false);
    expect(stored.spec).toMatchObject({
      provider_id: 'bedrock',
      model_family: 'claude-opus',
      capabilities: { reasoning: 3, tool_calling: true, structured_output: true },
      context: { max_context_tokens: 200000, max_output_tokens: 32000 },
      latency: { performance_class: 'relaxed' },
      pricing: { input_cost_per_million_tokens: '15.00', currency: 'USD' },
      governance: {
        eligible_roles: ['deep_reasoning'],
        supported_classifications: ['confidential'],
      },
    });

    await userEvent.click(button('Enable opus-secondary'));
    await userEvent.click(dialog().getByRole('button', { name: 'Enable deployment' }));
    expect(await screen.findByText('Deployment enabled.')).toBeInTheDocument();
    await waitFor(() => expect(card('opus-secondary').getByText('Enabled')).toBeInTheDocument());
    await userEvent.click(screen.getByText('Audit history for opus-secondary'));
    expect(await card('opus-secondary').findByText('model.enabled')).toBeInTheDocument();
  });

  it('edits against the loaded revision and recovers from a conflict', async () => {
    await open();
    await userEvent.click(button('Edit sonnet-primary'));
    const form = dialog();
    expect(form.queryByLabelText('Deployment ID')).not.toBeInTheDocument();
    await userEvent.click(form.getByRole('checkbox', { name: 'Independent review' }));

    await platform('pat', 'model.set_enabled', {
      deployment_id: 'sonnet-primary',
      enabled: false,
      expected_revision: 1,
    });
    await userEvent.click(form.getByRole('button', { name: 'Save deployment' }));
    expect(await form.findByRole('alert')).toHaveTextContent(
      'Someone else changed this deployment',
    );
    expect(form.getByRole('checkbox', { name: 'Independent review' })).toBeChecked();

    await userEvent.click(
      form.getByRole('button', { name: 'Discard my changes and load the latest' }),
    );
    await waitFor(() =>
      expect(form.getByRole('checkbox', { name: 'Independent review' })).not.toBeChecked(),
    );
    await userEvent.click(form.getByRole('checkbox', { name: 'Independent review' }));
    await userEvent.click(form.getByRole('button', { name: 'Save deployment' }));
    expect(await screen.findByText('Deployment saved.')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        card('sonnet-primary').getByText('Standard reasoning, Independent review'),
      ).toBeInTheDocument(),
    );
  });

  it('says when a change was saved but not audited', async () => {
    demoControl.auditRecording(false);
    await open();
    await userEvent.click(button('Disable haiku-primary'));
    await userEvent.click(dialog().getByRole('button', { name: 'Disable deployment' }));
    expect(await screen.findByText(/did not record the outcome/)).toBeInTheDocument();
  });

  it('explains a missing inventory and still accepts identifiers typed by hand', async () => {
    await open(
      'pat',
      runtimeWith('model.available', { status: 200, body: { available: false, items: [] } }),
    );
    await userEvent.click(button('Register deployment'));
    const form = dialog();
    expect(await form.findByText(/cannot list the models available/)).toBeInTheDocument();
    expect(form.queryByLabelText('Search available models')).not.toBeInTheDocument();
    await userEvent.type(form.getByLabelText('Deployment ID'), 'manual-entry');
    await userEvent.type(form.getByLabelText('Model identifier'), 'example.model-v1');
    await userEvent.type(form.getByLabelText('Region'), 'eu-west-1');
    // The platform requires a role and a classification; the form says so before sending.
    await userEvent.click(form.getByRole('button', { name: 'Register deployment' }));
    expect(form.getByRole('alert')).toHaveTextContent('Choose at least one eligible role');
    await userEvent.click(form.getByRole('checkbox', { name: 'Routing' }));
    await userEvent.click(form.getByRole('button', { name: 'Register deployment' }));
    expect(form.getByRole('alert')).toHaveTextContent('at least one data classification');
    await userEvent.click(form.getByRole('checkbox', { name: 'internal' }));
    await userEvent.click(form.getByRole('button', { name: 'Register deployment' }));
    expect(await screen.findByText(/Deployment registered/)).toBeInTheDocument();
  });

  it('shows deployments read-only to an initiative administrator', async () => {
    await open('riley');
    expect(screen.queryByRole('button', { name: 'Register deployment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Edit|Enable|Disable) / })).toBeNull();
    expect(screen.getByText(/managed by a platform administrator/)).toBeInTheDocument();
    expect(await screen.findByLabelText('Initiative limit')).toHaveValue('500.00');

    const forbidden = { status: 403, body: { error: 'authorization_failed' } };
    expect(await platform('riley', 'model.available', {})).toEqual(forbidden);
    expect(await platform('riley', 'model.list', {})).toEqual(forbidden);
    expect(
      await platform('riley', 'model.set_enabled', {
        deployment_id: 'haiku-primary',
        enabled: false,
        expected_revision: 1,
      }),
    ).toEqual(forbidden);
    expect(await platform('dana', 'model.list', scope)).toEqual(forbidden);
  });

  it('renders the no-access state when the list is refused', async () => {
    renderApp(PAGE, {
      persona: 'riley',
      runtime: runtimeWith('model.list', { status: 403, body: { error: 'authorization_failed' } }),
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('do not have administration access');
    expect(screen.getByRole('heading', { name: 'Models' })).toBeInTheDocument();
  });
});

describe('budgets and escalation', () => {
  it('explains the ladder and saves a budget through validation and activation', async () => {
    await open('riley');
    expect(screen.getByText(/The routing model classifies the request/)).toBeInTheDocument();
    expect(screen.getByText(/Work starts here/)).toBeInTheDocument();

    const limit = await screen.findByLabelText('Initiative limit');
    expect(screen.getByLabelText('Deep reasoning limit')).toHaveValue('200.00');
    expect(button('Activate')).toBeDisabled();
    await userEvent.clear(limit);
    await userEvent.type(limit, '750.00');
    await userEvent.type(screen.getByLabelText('Standard reasoning limit'), '300');
    await userEvent.selectOptions(
      screen.getByLabelText('When a limit is reached'),
      'require_approval',
    );
    await userEvent.click(screen.getByRole('checkbox', { name: 'A different model family' }));
    expect(button('Activate')).toBeDisabled();
    await userEvent.click(button('Validate'));
    expect(await screen.findByText('Validation passed.')).toBeInTheDocument();
    await userEvent.click(button('Activate'));
    expect(await screen.findByText('Activated.')).toBeInTheDocument();

    const { current } = await demoAdmin.get('demo:riley', scope);
    expect(current.revision).toBe(2);
    expect(current.profile.inference_controls!.budget).toMatchObject({
      initiative_limit: '750.00',
      role_limits: [
        { role: 'deep_reasoning', amount: '200.00' },
        { role: 'standard_reasoning', amount: '300' },
      ],
      on_exhausted: 'require_approval',
      // Incremented by the console because the budget changed.
      revision: 2,
    });
    expect(current.profile.review).toMatchObject({ require_different_family: true });
    // The rest of the profile is carried through untouched.
    expect(current.profile.integrations.git.repositories).toHaveLength(1);
    expect(current.profile.reasoning).toMatchObject({ max_escalations_per_task: 1 });
  });

  it('keeps the budget revision when only escalation changes, and restores it when a change is undone', async () => {
    await open('riley');
    const limit = await screen.findByLabelText('Initiative limit');
    await userEvent.type(limit, '1');
    expect(screen.getByText(/Budget revision 2/)).toBeInTheDocument();
    await userEvent.type(limit, '{Backspace}');
    expect(screen.getByText(/Budget revision 1/)).toBeInTheDocument();
    expect(button('Validate')).toBeDisabled();

    const context = screen.getByLabelText('Context size (tokens)');
    await userEvent.clear(context);
    await userEvent.click(button('Validate'));
    await screen.findByText('Validation passed.');
    await userEvent.click(button('Activate'));
    await screen.findByText('Activated.');
    const { current } = await demoAdmin.get('demo:riley', scope);
    expect(current.profile.reasoning).toMatchObject({ context_size_threshold_tokens: null });
    expect((await budget()).revision).toBe(1);
  });

  it('shows the platform’s validation findings and does not activate', async () => {
    await open('riley');
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Deep reasoning allowed' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Always start on deep reasoning' }));
    await userEvent.click(button('Validate'));
    expect(await screen.findByText(/Validation failed/)).toBeInTheDocument();
    expect(screen.getByText(/needs deep reasoning to be allowed/)).toBeInTheDocument();
    expect(screen.getByText('reasoning.always_deep')).toBeInTheDocument();
    expect(button('Activate')).toBeDisabled();
    expect((await demoAdmin.get('demo:riley', scope)).current.revision).toBe(1);
  });

  it('refuses a draft based on a revision someone else replaced', async () => {
    await open('riley');
    const limit = await screen.findByLabelText('Initiative limit');
    await userEvent.clear(limit);
    await userEvent.type(limit, '900');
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
    await waitFor(() => expect(screen.getByLabelText('Initiative limit')).toHaveValue('500.00'));
    expect((await budget()).initiative_limit).toBe('500.00');
  });

  it('says so where the deployment offers no configuration operations', async () => {
    const base = createDemoRuntime();
    await open('riley', { ...base, mode: 'platform', ext: { initiatives: base.ext.initiatives } });
    expect(screen.getByTestId('unavailable')).toHaveTextContent('Budgets and escalation');
    expect(screen.queryByRole('button', { name: 'Activate' })).not.toBeInTheDocument();
  });
});
