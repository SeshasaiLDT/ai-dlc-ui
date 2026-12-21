import type { Capability } from '../app/capabilities';
import type { AuthAdapter, AuthSession } from '../auth/types';
import { PlatformError } from '../platform/errors';
import type { Transport } from '../platform/client';
import type { Runtime } from '../runtime';
import { emptyForm, stepFor } from '../features/chat/actions';
import { INITIATIVES, PERSONAS } from './data';
import { demoAdmin, onboardOperations } from './admin';
import { demoApprovals, signOffOperations } from './approvals';
import { artifactOperations } from './artifacts';
import { connectionOperations } from './connections';
import { modelOperations } from './models';
import { workspaceOperations } from './operations';
import { taskOperations } from './tasks';
import { DEMO_EXPIRED_KEY, grantFor, load, personaFor, save } from './store';

const SESSION_KEY = 'aidlc.demo.persona';

/** The test sign-in boundary: choose a fixture identity. It grants nothing outside the demo. */
function demoAuth(): AuthAdapter {
  const session = (id: string): AuthSession | null => {
    const persona = PERSONAS.find((item) => item.id === id);
    return persona
      ? { token: `demo:${persona.id}`, subject: persona.id, displayName: persona.name }
      : null;
  };
  return {
    kind: 'demo',
    choices: PERSONAS.map(({ id, name, description }) => ({ id, label: name, description })),
    restore: async () => session(sessionStorage.getItem(SESSION_KEY) ?? ''),
    async signIn({ credential }) {
      const next = session(credential ?? '');
      if (next) {
        sessionStorage.setItem(SESSION_KEY, credential!);
        sessionStorage.removeItem(DEMO_EXPIRED_KEY);
      }
      return next;
    },
    async signOut() {
      sessionStorage.removeItem(SESSION_KEY);
    },
  };
}

const operations = {
  ...workspaceOperations,
  ...taskOperations,
  ...artifactOperations,
  ...signOffOperations,
};

/** Not scoped to one initiative: each decides who may call it, as the platform does. */
const platformOperations = { ...connectionOperations, ...modelOperations, ...onboardOperations };

export const demoTransport: Transport = {
  async send({ operation, request }, token) {
    try {
      const persona = personaFor(token);
      const platformHandler = platformOperations[operation];
      if (platformHandler) {
        const state = load();
        const body = platformHandler({ state, persona }, request);
        save(state);
        return { status: 200, body: JSON.parse(JSON.stringify(body)) };
      }
      const initiativeId = (request as { initiative_id: string }).initiative_id;
      const grant = grantFor(persona, initiativeId);
      const handler = operations[operation];
      if (!handler) return { status: 400, body: { error: 'invalid_request' } };
      const state = load();
      const body = handler({ state, persona, grant, initiativeId }, request);
      save(state);
      // Serialized and parsed, so callers can never share objects with fixture state.
      return { status: 200, body: JSON.parse(JSON.stringify(body)) };
    } catch (error) {
      if (error instanceof PlatformError) {
        return { status: error.status, body: { error: error.code } };
      }
      throw error;
    }
  },
};

export function createDemoRuntime(): Runtime {
  return {
    mode: 'demo',
    auth: demoAuth(),
    transport: demoTransport,
    ext: {
      admin: demoAdmin,
      approvals: demoApprovals,
      // Fixed rules, not a router: the demo does not interpret meaning. It exists so every
      // outcome the platform can answer is reachable without a platform.
      routing: {
        async resolve(token, { initiative_id, content, known_inputs }) {
          grantFor(personaFor(token), initiative_id);
          const objective = content.trim();
          const unrouted = (
            outcome: 'needs_input' | 'unresolved',
            reason: string,
            capability: Capability | null,
            missing: string[] = [],
          ) => ({ outcome, reason, capability, workflow: null, missing_inputs: missing });
          if (objective.split(/\s+/).filter(Boolean).length < 2) {
            return unrouted('unresolved', 'no_matching_rule', null);
          }
          if (/\b(implement|build)\b/i.test(objective)) {
            const repositoryId = known_inputs?.repository_id?.trim();
            if (!repositoryId) {
              return unrouted('needs_input', 'missing_required_input', 'implementation', [
                'repository_id',
              ]);
            }
            return {
              outcome: 'routed' as const,
              workflow: null,
              capability: 'implementation' as const,
              steps: [stepFor('implementation', { ...emptyForm, objective, repositoryId })],
            };
          }
          const step = (capability: Capability, dependencies: string[], input: object) => ({
            step_id: capability,
            capability,
            dependencies,
            invocation: { input: { objective, ...input } },
            expected_output: { type: 'object' },
          });
          return {
            outcome: 'routed' as const,
            workflow: 'demo-investigate-then-assess',
            capability: 'investigation' as const,
            steps: [
              step('investigation', [], {}),
              step('change_impact', ['investigation'], { change_description: objective }),
            ],
          };
        },
      },
      options: {
        async get(token, { initiative_id }) {
          const persona = personaFor(token);
          const grant = grantFor(persona, initiative_id);
          return {
            repositories: [
              { id: 'atlas-travel-api', name: 'atlas-travel-api', access: 'read_write' },
            ],
            jira_projects: ['DEMO'],
            workflows: ['demo-investigate-then-assess'],
            capabilities: grant.capabilities,
          };
        },
      },
      initiatives: {
        async list(token) {
          const persona = personaFor(token);
          const state = load();
          return [
            ...INITIATIVES.filter((item) => persona.memberships[item.initiative_id]),
            ...state.onboarded
              .filter((item) => item.administrator_id === persona.id)
              .map(({ initiative_id, name }) => ({ initiative_id, name, description: '' })),
          ]
            .filter((item) => !state.disabledInitiatives?.includes(item.initiative_id))
            .map((item) => {
              const identity = state.revisions[item.initiative_id]?.at(-1)?.profile.initiative;
              return {
                ...item,
                name: identity?.name ?? item.name,
                description: identity?.description ?? item.description,
              };
            });
        },
      },
    },
  };
}
