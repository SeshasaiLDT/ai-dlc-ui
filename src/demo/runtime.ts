import type { Capability } from '../app/capabilities';
import type { AuthAdapter, AuthSession } from '../auth/types';
import { PlatformError } from '../platform/errors';
import type { Transport } from '../platform/client';
import type { Runtime } from '../runtime';
import { INITIATIVES, PERSONAS } from './data';
import { demoAdmin } from './admin';
import { demoApprovals, signOffOperations } from './approvals';
import { artifactOperations } from './artifacts';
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

export const demoTransport: Transport = {
  async send({ operation, request }, token) {
    try {
      const persona = personaFor(token);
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
      // A fixed plan, not a router: the demo does not interpret the words it is given.
      routing: {
        async plan(token, { initiative_id, objective }) {
          grantFor(personaFor(token), initiative_id);
          const step = (capability: Capability, dependencies: string[], input: object) => ({
            step_id: capability,
            capability,
            dependencies,
            invocation: { input: { objective, ...input } },
            expected_output: { type: 'object' },
          });
          return {
            workflow: 'demo-investigate-then-assess',
            steps: [
              step('investigation', [], {}),
              step('change_impact', ['investigation'], { change_description: objective }),
            ],
          };
        },
      },
      initiatives: {
        async list(token) {
          const persona = personaFor(token);
          return INITIATIVES.filter((item) => persona.memberships[item.initiative_id]);
        },
      },
    },
  };
}
