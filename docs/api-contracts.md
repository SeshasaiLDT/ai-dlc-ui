# Screen to platform contract map

Checked against `ai-dlc-platform` branch `AIDLC-10-platform-ui-integration` (Epic AIDLC-10: the
console operations in `docs/architecture/console-operations.md`), on top of `develop` with Epic
AIDLC-8 and Epic AIDLC-9 merged. **The platform PR must land first**: without it the operations in
the second table answer `404`/`503` and those screens say so. This repository does not change the
platform.

## Transport

- One endpoint: `POST /invocations`, `Authorization: Bearer <credential>`,
  body `{"operation": "...", "request": {...}}`. Health: `GET /ping`.
- Success is `200` with the model as JSON. Failures are `{"error": "<code>"}`:
  `401 authentication_failed`, `403 authorization_failed`, `404 *_not_found`,
  `409` conflicts such as `stale_revision`, `400 invalid_*`, `503 *_not_configured`.
- Request models forbid unknown fields. Identity is never taken from the request.
- No CORS handling: the UI must be served on the same origin as `/invocations` (reverse proxy).
- Sign-in is not part of the platform. A deployment supplies the identity provider and a server-side
  `AuthenticationProvider` that validates the bearer credential.

## Available over HTTP today

| Screen                  | Operation                                                                                  | Request (besides `initiative_id`)                                                          | Response                           | Who the server allows                                            |
| ----------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | ---------------------------------- | ---------------------------------------------------------------- |
| Workspace list (access) | `workspace.list`                                                                           | `limit: 1`                                                                                 | `Page<Workspace>`                  | enabled members                                                  |
| Workspace list          | `workspace.list`                                                                           | `scope` mine/initiative, `status`, `limit`, `cursor`                                       | `Page<Workspace>`                  | members                                                          |
| Create workspace        | `workspace.create`                                                                         | `name`, `description`, `visibility`                                                        | `Workspace`                        | members with a capability                                        |
| Open workspace          | `workspace.open`                                                                           | `workspace_id`                                                                             | `{workspace, tasks, sessions}`     | owner, or members if shared                                      |
| Archive workspace       | `workspace.archive`                                                                        | `workspace_id`, `expected_revision`                                                        | `Workspace`                        | owner or initiative policy admin                                 |
| Conversation            | `session.start`, `session.append_event`, `session.list`, `session.events`                  | `workspace_id`, ...                                                                        | `Session`, `SessionEvent`          | workspace access; writes by session owner                        |
| Create task             | `task.create`                                                                              | `workspace_id`, `title`, `session_id`                                                      | `TaskRecord`                       | members with a capability. **Not idempotent**                    |
| Plan the task           | `task.submit_plan`                                                                         | `steps[]` (`step_id`, `capability`, `dependencies`, `invocation.input`, `expected_output`) | `TaskView`                         | task owner; idempotent per task                                  |
| Start / continue        | `task.start`, `task.resume`                                                                | `workspace_id`, `task_id`                                                                  | `TaskView`                         | task owner. `start` admits, `resume` dispatches one bounded pass |
| Task progress           | `task.status`, `task.list`                                                                 | `workspace_id`, `task_id`                                                                  | `TaskView {task, execution, view}` | owner sees execution; others see `view: "reader"`                |
| Cancel                  | `task.cancel`                                                                              | `workspace_id`, `task_id`                                                                  | `TaskView`                         | task owner                                                       |
| Technical details       | `task.trace`                                                                               | `workspace_id`, `task_id`                                                                  | `{trace_id, spans[], ...}`         | task owner                                                       |
| Linked approvals        | `task.approvals`                                                                           | `workspace_id`, `task_id`                                                                  | `Page<ApprovalLink>` (IDs only)    | workspace access                                                 |
| Artifacts               | `artifact.list`, `artifact.list_task`, `artifact.get`, `artifact.body`, `artifact.lineage` | `artifact_id` or workspace/task                                                            | links, `ArtifactView`, base64 body | `artifact.read`; restricted ones for creator/reviewers           |
| Sign off an artifact    | `artifact.approve`                                                                         | `artifact_id`                                                                              | `ArtifactView` with approval       | `initiative.approval.manage`, not the author                     |
| Audit history           | `audit.list`                                                                               | `day` or `target_type`+`target_id`                                                         | `Page<AuditEvent>`                 | `initiative.policy.manage`                                       |

## Capability inputs

All take `objective`. Extra required fields: Analyze Impact `change_description`; Implement
`repository_id`; Verify `subject_artifact_id` and `acceptance_criteria[{criterion_id, statement}]`.
Investigate accepts `symptom`.

## Console operations (Epic AIDLC-10)

Added by the platform for this UI. Each is authorized by the server on every call, scoped to
`initiative_id`, and answers `503 <service>_not_configured` where a deployment omits the service.
Adapters: `src/platform/httpExtensions.ts` and `src/app/useAccess.ts`.

| Ticket | Screen                     | Operation                                    | Request (besides `initiative_id`)                   | Notable errors                                                                                                                 |
| ------ | -------------------------- | -------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| 77     | Initiative directory       | `initiative.list`                            | none (the caller is the authenticated principal)    | none; non-members get an empty list                                                                                            |
| 78     | Navigation, screen guards  | `access.get`                                 | none                                                | `403` for a non-member. `can_*` flags decide what is shown; they are not the enforcement                                       |
| 79     | Conversation, Auto         | `route.resolve`                              | `content`, optional `workflow_ids`, `known_inputs`  | Outcomes `routed`, `needs_input`, `unresolved`, `unavailable`, `denied`, `invalid`                                             |
| 81     | Approvals                  | `approval.list`, `approval.get`              | `approval_id` for get                               | `404 approval_not_found` (also for another initiative's approval), `403`                                                       |
| 81     | Approvals                  | `approval.approve`, `approval.reject`        | `approval_id`, `expected_version`                   | `409 stale_approval`, `409 approval_already_decided`, `403`                                                                    |
| 82     | Configuration              | `initiative.get`, `initiative.revisions`     | none                                                | `403` without policy management                                                                                                |
| 82     | Conversation clarification | `initiative.options`                         | none                                                | Logical repositories, Jira projects, workflows and the caller's capabilities. Used to offer repositories when Auto needs one   |
| 82     | Configuration              | `initiative.validate`, `initiative.activate` | `profile`; `expected_revision` for activate         | `409 stale_revision`, `409 validation_failed`, `503 audit_unavailable`, `503 configuration_storage_failed`                     |
| 82     | Configuration              | `membership.list`, `membership.set`          | `principal_id`, `roles`, `enabled`, `expected_etag` | `409 stale_membership`, `400 invalid_role`, `409 cannot_modify_self`, `503 audit_unavailable`, `503 membership_storage_failed` |

Behaviours the screens rely on:

- **Auto** runs the platform's router (`route.resolve`). The UI never interprets the words. A
  `routed` answer becomes one plan step with the inputs the server named, and goes through the same
  `task.submit_plan` / `task.start` / `task.resume` path as an explicit action. Every other outcome
  becomes a clarification in the conversation: the message is recorded, no task is created, and the
  person can supply what `needs_input` named (sent back as `known_inputs`) or choose an action.
  Explicit actions skip routing. See [conversation-experience.md](conversation-experience.md).
- **Conversations** are platform sessions. A conversation is one session; each request in it is a
  task created with its `session_id`. The conversation is rebuilt from `session.events` and the
  workspace's `task.list`, so a task whose message could not be recorded still appears, under its
  title. History is `session.list` for the selected workspace.
- **Tool approvals** are separate from artifact sign-off (`artifact.approve`) and from verification
  verdicts. The queue lists what is pending; a decided request is read by ID so its record stays
  visible. The decision applies to the `version` the reviewer saw, or not at all.
- **Configuration**: activation is revalidated on the server. History lists revisions, newest first,
  and the content of the current one. There is no rollback operation, so the UI offers none.
- **Memberships**: a record changes only against the version (`etag`) loaded into the editor,
  enforced by the platform's write. The editor loads and sends the member's whole role set. After
  `stale_membership` or an unconfirmed write it must reload the member before saving again. A
  caller without membership management gets `403` for the list and the UI shows that plainly.
- **Audit outcome**: `initiative.activate` and `membership.set` answer `audit_recorded`. `false`
  means the change is saved but unrecorded; the UI says so and not to repeat it.
- Provider credentials and secret values are never returned and never entered. Connections show a
  provider's non-secret settings and the name of its secret in AWS Secrets Manager.

## Connections, models and onboarding

Specified by the platform in `docs/architecture/connections.md` (ai-dlc-platform). Typed in
`src/platform/types.ts` and called through the same `call(...)` as every other operation. A
**platform administrator** may do everything and may omit `initiative_id`; an **initiative
administrator** must send `initiative_id` and is answered only about that initiative. The console
sends `initiative_id` exactly when `access.get` did not say `platform_admin`.

| Screen                    | Operation                                                      | Notes                                                                                                                                                                                                                                                                                                                             |
| ------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Navigation, guards        | `access.get` gains `can_manage_connections`, `platform_admin`  | Absent on an older platform: treated as `false`, so nothing new is offered                                                                                                                                                                                                                                                        |
| Deployment status         | `platform.status`                                              | Either administrator, scoped like `connection.list`. `configuration_store`, `capabilities` (`id`, `available`, `detail_code`), `gateway_targets`, and connection counts including `validation_required`                                                                                                                           |
| Add / edit connection     | `connection.catalog`                                           | Providers with their settings, access modes, required secret fields, credential help and `secret_ref_template`                                                                                                                                                                                                                    |
| Connections list          | `connection.list`, `connection.get`                            | `ConnectionView`. Never a secret value: only the secret's name, version and when it was last read. `validation_required` means the endpoint is new or changed and is not used until a test succeeds                                                                                                                               |
| Add / edit                | `connection.create`, `connection.update`                       | Platform administrators. Creating reads no secret; the connection starts with `health: "unknown"` and `validation_required: true`. `expected_revision` on update. `409 stale_connection`, `409 connection_exists`, `409 connection_in_use`, `400 invalid_*`                                                                       |
| Enable / disable          | `connection.set_status`                                        | Platform administrators. Disabling is never refused because the connection is in use                                                                                                                                                                                                                                              |
| Test                      | `connection.test`                                              | A failed test is a `200` with `health: "unhealthy"` and a `last_error` code, which `describeValidation` turns into a sentence. `503 validation_unavailable`; `409 stale_connection` when the connection changed during the test (result discarded)                                                                                |
| Rotate credentials        | `connection.rotate`                                            | Platform administrators. The platform re-reads the secret and validates again; the value is rotated in AWS Secrets Manager, never here. `503 validation_unavailable`, `409 stale_connection`                                                                                                                                      |
| Assign: choose a target   | `connection.targets`                                           | `query` for searching. The answer names the `connection_id` and `connection_revision` the targets were listed with; the console discards an answer for another connection. `503 validation_unavailable`, `409 stale_connection`. `409 connection_test_failed` when discovery fails (the reason is on the connection after a test) |
| What this initiative uses | `connection.assignments`                                       | `slots` from the active profile, current `items`, and the deployment's read-only `retrieval` settings                                                                                                                                                                                                                             |
| Assign / change / remove  | `connection.assign`, `connection.unassign`                     | `expected_revision` (`null` creates). `connection_revision` is the revision the target was listed with: `409 stale_connection` when the connection changed since. `409 stale_assignment`, `connection_read_only`, `write_policy_disabled`, `connection_not_assigned`, `binding_isolation_conflict`                                |
| Audit panels              | `audit.platform`, `audit.list`                                 | Connections and models: `audit.platform` by `target_type`/`target_id` (platform administrators). Assignments: `audit.list` with `resource_binding`, `<resource_type>:<logical_resource_id>`                                                                                                                                       |
| Models                    | `model.list`, `model.available`                                | The list also carries the option lists the form offers. The inventory is for platform administrators; `available: false` means identifiers are typed by hand                                                                                                                                                                      |
| Register / edit / enable  | `model.register`, `model.update`, `model.set_enabled`          | Platform administrators. Registered disabled. `409 stale_model`, `409 model_exists`, `400 invalid_model`                                                                                                                                                                                                                          |
| Budgets and escalation    | `initiative.get`, `initiative.validate`, `initiative.activate` | The `inference_controls.budget`, `reasoning` and `review` sections of the profile. The console raises `budget.revision` when the budget changes                                                                                                                                                                                   |
| Onboard initiative        | `initiative.onboard`                                           | Platform administrators. `dry_run` validates only. Findings come back with `200`; `409 initiative_exists`                                                                                                                                                                                                                         |

Every change answers `audit_recorded`; `false` is shown as "saved, but not recorded".

## Still not available over HTTP (backend dependencies)

In platform mode the UI shows each of these as unavailable and performs no substitute write.

| Need                         | What exists in the platform                 | Missing                                                                                                                                                                                                                  |
| ---------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Browser sign-in              | `AuthenticationService` and a provider port | A deployed identity provider and a production `AuthenticationProvider`                                                                                                                                                   |
| Durable memberships          | In-memory `MembershipRepository` only       | A DynamoDB membership store; `membership.set` needs one in production                                                                                                                                                    |
| Configuration rollback       | `InitiativeRegistry.rollback`               | An operation with revision control and audit; the UI offers no button                                                                                                                                                    |
| Older revision content       | `InitiativeRegistry.list_revisions`         | `initiative.revisions` returns metadata only                                                                                                                                                                             |
| Reject an artifact           | `artifact.approve` only                     | A recorded rejection (Jira AIDLC-81 says it is not required)                                                                                                                                                             |
| Multi-step Auto plans        | The planner accepts caller-built plans      | A planner that produces several steps from free text                                                                                                                                                                     |
| Diff attached to an approval | Evidence through artifact references        | A diff artifact kind written by the implementation agent                                                                                                                                                                 |
| Workspace search             | Cursor-paged listing                        | Server-side search. The UI filters only the workspaces it has loaded                                                                                                                                                     |
| Conversational operations    | `session.*`, `task.*`, `route.resolve`      | Idempotent turn, server-written assistant events, an initiative-wide conversation index and search, progress events, task retry, citation fields: [conversation-backend-contracts.md](conversation-backend-contracts.md) |
| Cross-workspace task history | `task.list` per workspace                   | An initiative-wide task query                                                                                                                                                                                            |

## How the UI learns access

`access.get` returns the caller's roles, capabilities, the `can_*` flags and `platform_admin` for one initiative,
computed from the current membership on every call. The UI uses it to decide which screens to show
and caches it for a minute. Every request is still authorized by the server, so a stale answer can
hide or show a button but cannot grant anything. The earlier audit-list probe is gone.

## What has been verified

- `npm run check`: lint, format, types, unit tests (including the adapters in
  `src/platform/httpExtensions.test.ts`) and the production build.
- `npm run test:e2e`: offline browser tests with demo fixtures (labelled in the UI).
- `npm run test:platform`: the UI against the real platform host with a stub capability agent.
- `npm run test:fullstack`: the UI against the real host, orchestrator, persisted task flow and
  hosted capability agents, with doubles only at the edges. See `docs/full-stack-e2e.md`.

Not verified: a deployed environment, a real identity provider, real model providers and enterprise
connectors, and the three capability agents the suite does not host (Code Analysis, Implementation,
Verification).

## Global initiative management

The **Admin portal** link on the initiative chooser and **Manage initiatives** in the
administrator sidebar open `/admin/initiatives`. It is gated by `platform.access` and does
not require an existing initiative membership. The platform enforces the same global role
on every operation.

| Operation                   | Request                                                         | Result                                                 |
| --------------------------- | --------------------------------------------------------------- | ------------------------------------------------------ |
| `initiative.admin.list`     | `{}`                                                            | All registered initiatives, including disabled records |
| `initiative.admin.get`      | `initiative_id`                                                 | Profile, status and configuration revision             |
| `initiative.admin.validate` | `initiative_id`, `profile`                                      | Findings and validation result                         |
| `initiative.admin.activate` | `initiative_id`, `profile`, `expected_revision`                 | Updated configuration and revision                     |
| `initiative.admin.delete`   | `initiative_id`, `expected_revision`, `confirmation` (exact ID) | Disabled configuration                                 |

Creation reuses `initiative.onboard`, with a default profile and the signed-in administrator
as the initial administrator. An advanced editor is available for full profile configuration.
Deletion is logical: active member access is refused and the initiative disappears from members'
lists, while the ID, workspaces, revision history, memberships and audit data remain retained.
The global administrator directory displays the deleted status and read-only profile. It does
not cancel remote work already underway or delete external systems or data.
