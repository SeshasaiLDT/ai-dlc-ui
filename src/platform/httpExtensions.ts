/**
 * Adapters from the platform's console operations (docs/api-contracts.md) to the shapes the
 * screens use. The server's answers are authoritative: nothing here decides who may do what, and
 * a failure is raised as the platform's own error rather than replaced by a substitute.
 */
import { stepFor, emptyForm } from '../features/chat/actions';
import { CAPABILITIES, type Capability } from '../app/capabilities';
import type { Transport } from './client';
import { PlatformError } from './errors';
import type {
  Configuration,
  Extensions,
  HistoryEntry,
  InitiativeProfile,
  InitiativeSummary,
  Revision,
  ToolApproval,
  ValidationReport,
} from './extensions';

interface ApprovalDto {
  approval_id: string;
  version: number;
  status: ToolApproval['status'];
  tool: string;
  operation: string;
  risk: string;
  target: Record<string, string>;
  requested_by: string;
  requested_at: string;
  reason: string;
  decided_by: string | null;
  decided_at: string | null;
  task: { task_id: string; workspace_id: string } | null;
  effect: string;
  evidence: { artifact_id: string }[];
  can_decide: boolean;
}

interface RevisionDto {
  revision: number;
  reason: Revision['reason'];
  created_at: string;
  source_revision: number | null;
}

interface RouteDto {
  outcome: 'routed' | 'needs_input' | 'unresolved' | 'unavailable' | 'denied' | 'invalid';
  reason: string;
  capability: string | null;
  workflow_id: string | null;
  invocation_input: Record<string, string> | null;
  missing_inputs: string[];
}

export function createHttpExtensions(transport: Transport): Extensions {
  async function call<T>(token: string, operation: string, request: object): Promise<T> {
    const { status, body } = await transport.send({ operation, request }, token);
    if (status === 200 && body && typeof body === 'object') return body as T;
    const code = (body as { error?: unknown } | null)?.error;
    throw new PlatformError(status, typeof code === 'string' ? code : 'unexpected_response');
  }

  const describeTarget = (target: Record<string, string>) =>
    Object.entries(target)
      .map(([key, value]) => `${key.replaceAll('_', ' ')} ${value}`)
      .join(', ');

  const toApproval = (dto: ApprovalDto): ToolApproval => ({
    approval_id: dto.approval_id,
    version: dto.version,
    status: dto.status,
    summary: `${dto.operation.replaceAll('_', ' ')} (${dto.tool}, ${dto.risk} risk)`,
    operation: dto.operation,
    target: describeTarget(dto.target),
    // The policy reason, plus what the decision means for the linked task right now.
    reason: `${dto.reason} ${dto.effect}`,
    risk: dto.risk,
    requested_by: dto.requested_by,
    requested_at: dto.requested_at,
    decided_by: dto.decided_by,
    decided_at: dto.decided_at,
    workspace_id: dto.task?.workspace_id ?? '',
    task_id: dto.task?.task_id ?? '',
    artifact_ids: dto.evidence.map((item) => item.artifact_id),
    can_decide: dto.can_decide,
  });

  return {
    initiatives: {
      async list(token) {
        const page = await call<{ items: (InitiativeSummary & { description: string | null })[] }>(
          token,
          'initiative.list',
          {},
        );
        return page.items.map((item) => ({
          initiative_id: item.initiative_id,
          name: item.name,
          description: item.description ?? '',
        }));
      },
    },

    routing: {
      async resolve(token, { initiative_id, content, known_inputs }) {
        const routed = await call<RouteDto>(token, 'route.resolve', {
          initiative_id,
          content,
          ...(known_inputs && Object.keys(known_inputs).length ? { known_inputs } : {}),
        });
        const capability = routed.capability as Capability | null;
        if (routed.outcome === 'routed') {
          if (!capability || !CAPABILITIES.includes(capability)) {
            // A capability this console does not know cannot be planned here.
            return {
              outcome: 'unavailable',
              reason: routed.reason,
              capability: routed.capability,
              workflow: routed.workflow_id,
              missing_inputs: [],
            };
          }
          const form = { ...emptyForm, objective: routed.invocation_input?.objective ?? content };
          const step = stepFor(capability, form);
          // The server named the inputs to submit; use exactly those.
          step.invocation.input = { ...routed.invocation_input };
          return { outcome: 'routed', workflow: routed.workflow_id, capability, steps: [step] };
        }
        // Not a platform failure: the router could not produce a plan. Say why, change nothing.
        return {
          outcome: routed.outcome,
          reason: routed.reason,
          capability: routed.capability,
          workflow: routed.workflow_id,
          missing_inputs: [...(routed.missing_inputs ?? [])],
        };
      },
    },

    options: {
      async get(token, request) {
        const dto = await call<{
          repositories: { id: string; name: string; access: string }[];
          jira_projects: string[];
          workflows: string[];
          capabilities: string[];
        }>(token, 'initiative.options', request);
        return {
          repositories: dto.repositories ?? [],
          jira_projects: dto.jira_projects ?? [],
          workflows: dto.workflows ?? [],
          capabilities: dto.capabilities ?? [],
        };
      },
    },

    approvals: {
      async list(token, request) {
        const page = await call<{ items: ApprovalDto[] }>(token, 'approval.list', request);
        return page.items.map(toApproval);
      },
      async get(token, request) {
        return toApproval(await call<ApprovalDto>(token, 'approval.get', request));
      },
      async decide(token, { initiative_id, approval_id, decision, expected_version }) {
        const dto = await call<ApprovalDto>(token, `approval.${decision}`, {
          initiative_id,
          approval_id,
          expected_version,
        });
        return toApproval(dto);
      },
    },

    admin: {
      async get(token, request): Promise<Configuration> {
        const [config, history] = await Promise.all([
          call<{ revision: number; profile: InitiativeProfile }>(token, 'initiative.get', request),
          call<{ current_revision: number; items: RevisionDto[] }>(
            token,
            'initiative.revisions',
            request,
          ),
        ]);
        // Membership administration is a separate permission; without it the list is withheld.
        let memberships: Configuration['memberships'] = [];
        let managesMembers = true;
        try {
          memberships = (
            await call<{ items: Configuration['memberships'] }>(token, 'membership.list', request)
          ).items;
        } catch (error) {
          if (!(error instanceof PlatformError && error.status === 403)) throw error;
          managesMembers = false;
        }
        const revisions: HistoryEntry[] = [...history.items].reverse().map((item) => ({
          ...item,
          profile: item.revision === config.revision ? config.profile : undefined,
        }));
        const current = revisions.find((item) => item.revision === config.revision)!;
        return {
          current: { ...current, profile: config.profile },
          revisions,
          memberships,
          managesMembers,
        };
      },
      async validate(token, request): Promise<ValidationReport> {
        const result = await call<{
          findings: ValidationReport['findings'];
        }>(token, 'initiative.validate', request);
        return { findings: result.findings, validated_at: new Date().toISOString() };
      },
      async activate(token, request) {
        const result = await call<{
          revision: number;
          profile: InitiativeProfile;
          audit_recorded?: boolean;
        }>(token, 'initiative.activate', request);
        return {
          revision: result.revision,
          reason: 'updated',
          source_revision: null,
          created_at: new Date().toISOString(),
          profile: result.profile,
          audit_recorded: result.audit_recorded,
        };
      },
      async setMember(token, request) {
        return call<{ audit_recorded?: boolean }>(token, 'membership.set', request);
      },
      // The platform has no rollback operation, so none is offered.
    },
  };
}
