/** Fixture state, kept per browser tab so a reload reopens the same demo data. */
import type {
  ArtifactApproval,
  ArtifactRecord,
  AuditEvent,
  Execution,
  PlanStep,
  Session,
  SessionEvent,
  TaskRecord,
  Workspace,
} from '../platform/types';
import type { Revision, ToolApproval } from '../platform/extensions';
import { seedRevision } from './seed';
import { PlatformError } from '../platform/errors';
import { GRANTS, PERSONAS, type Persona } from './data';
import { seedApproval, seedTasks } from './seed';
import { seedConnections, type ConnectionState } from './connections';
import { seedModels, type StoredModel } from './models';

export interface StoredArtifact {
  record: ArtifactRecord;
  content: string;
  approval: ArtifactApproval | null;
}

export type StoredApproval = Omit<ToolApproval, 'can_decide'> & { initiative_id: string };

export interface DemoState extends ConnectionState {
  models: StoredModel[];
  revisions: Record<string, Revision[]>;
  disabledInitiatives?: string[];
  approvals: StoredApproval[];
  artifacts: StoredArtifact[];
  sequence: number;
  audit: (AuditEvent & { initiative_id: string })[];
  workspaces: Workspace[];
  sessions: Session[];
  events: SessionEvent[];
  tasks: TaskRecord[];
  plans: Record<string, PlanStep[]>;
  executions: Record<string, Execution>;
}

export const DEMO_STATE_KEY = 'aidlc.demo.state';
/** Setting this makes the next request answer 401, as an expired credential would. */
export const DEMO_EXPIRED_KEY = 'aidlc.demo.expired';

const seededAt = '2026-12-01T09:00:00.000Z';

function seedWorkspace(initiativeId: string, id: string, name: string, owner: string): Workspace {
  return {
    workspace_id: id,
    initiative_id: initiativeId,
    name,
    description: 'Seeded demo workspace.',
    owner_id: owner,
    owner_provider: 'demo',
    visibility: 'initiative',
    status: 'active',
    created_at: seededAt,
    updated_at: seededAt,
    archived_at: null,
    revision: 1,
  };
}

function initial(): DemoState {
  const state: DemoState = {
    ...seedConnections(),
    models: seedModels(),
    sequence: 1,
    audit: [],
    artifacts: [],
    approvals: [seedApproval()],
    disabledInitiatives: [],
    revisions: {
      'atlas-travel': [seedRevision('atlas-travel', 'Atlas Travel')],
      'field-operations': [seedRevision('field-operations', 'Field Operations')],
    },
    sessions: [],
    events: [],
    tasks: [],
    plans: {},
    executions: {},
    workspaces: [
      seedWorkspace('atlas-travel', 'ws-release', 'Itinerary sharing release', 'dana'),
      seedWorkspace('field-operations', 'ws-dispatch', 'Dispatch reliability', 'dana'),
    ],
  };
  seedTasks(state);
  return state;
}

export function load(): DemoState {
  const saved = sessionStorage.getItem(DEMO_STATE_KEY);
  if (!saved) return initial();
  const state = JSON.parse(saved) as DemoState;
  // A tab opened before connections existed keeps its data and gains the new fixtures.
  return state.onboarded ? state : { ...state, ...seedConnections(), models: seedModels() };
}

export function save(state: DemoState): void {
  sessionStorage.setItem(DEMO_STATE_KEY, JSON.stringify(state));
}

export const nextId = (state: DemoState, prefix: string) => `${prefix}-${state.sequence++}`;
export const now = () => new Date().toISOString();
export const fail = (status: number, code: string): never => {
  throw new PlatformError(status, code);
};

export function personaFor(token: string): Persona {
  if (sessionStorage.getItem(DEMO_EXPIRED_KEY)) fail(401, 'authentication_failed');
  return (
    PERSONAS.find((persona) => `demo:${persona.id}` === token) ?? fail(401, 'authentication_failed')
  );
}

export function grantFor(persona: Persona, initiativeId: unknown) {
  const id = String(initiativeId);
  if (load().disabledInitiatives?.includes(id)) fail(403, 'authorization_failed');
  const role =
    persona.memberships[id] ??
    (load().onboarded.some(
      (item) => item.initiative_id === id && item.administrator_id === persona.id,
    )
      ? ('initiative_admin' as const)
      : undefined);
  return role ? { role, ...GRANTS[role] } : fail(403, 'authorization_failed');
}

export function record(
  state: DemoState,
  persona: Persona,
  initiativeId: string,
  action: string,
  targetType: string,
  targetId: string,
): void {
  state.audit.unshift({
    initiative_id: initiativeId,
    event_id: nextId(state, 'ev'),
    occurred_at: now(),
    actor: { type: 'user', id: persona.id },
    action,
    target_type: targetType,
    target_id: targetId,
    result: 'success',
    reason_code: null,
    details: {},
  });
}
