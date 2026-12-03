# Screen to platform contract map

Checked against `ai-dlc-platform` `develop` at `89b3c7d` (Epic AIDLC-8 PR #48 and Epic AIDLC-9
PR #49 merged). The platform is a reference only; this repository does not change it.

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
| Initiative access check | `workspace.list`                                                                           | `limit: 1`                                                                                 | `Page<Workspace>`                  | enabled members                                                  |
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

## Not available over HTTP (backend dependencies)

In platform mode the UI shows each of these as unavailable and performs no substitute write. The
demo build supplies clearly labelled fixtures for some of them.

| Need                                  | What exists in the platform                                                       | Missing                                                                                                                                                 |
| ------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser sign-in                       | `AuthenticationService` and a provider port                                       | A deployed identity provider and a production `AuthenticationProvider` adapter                                                                          |
| Who am I, my roles                    | `MembershipRepository`, role policy                                               | An operation returning the principal and permissions for an initiative                                                                                  |
| List my initiatives                   | `MembershipRepository.list_memberships`, `InitiativeRegistry.list`                | `initiative.list` filtered by membership. Until then users enter an initiative ID, which the server verifies                                            |
| Auto routing                          | `DeterministicRouter`, classifier fallback                                        | An operation that routes or plans from free text and returns the selected capability or workflow                                                        |
| Pending tool approvals                | `ApprovalRepository.list_pending/get`, `ApprovalService.approve/reject`           | `approval.list`, `approval.get`, `approval.approve`, `approval.reject`. The record has no reason or diff/evidence reference; both are needed for review |
| Reject an artifact                    | `artifact.approve` only                                                           | A recorded rejection                                                                                                                                    |
| Initiative configuration              | `InitiativeRegistry` (update, revisions, rollback), `InitiativeValidationService` | `initiative.get`, `initiative.validate`, `initiative.activate` with `expected_revision`, `initiative.revisions`, `initiative.rollback`                  |
| Memberships                           | Read-only `MembershipRepository`                                                  | A membership mutation service and its operations                                                                                                        |
| Repository and artifact store choices | Initiative Profile                                                                | Readable through `initiative.get`; until then users type logical IDs                                                                                    |
| Workspace search                      | Cursor-paged listing                                                              | Server-side search. The UI filters only the workspaces it has loaded                                                                                    |
| Cross-workspace task history          | `task.list` per workspace                                                         | An initiative-wide task query                                                                                                                           |

## How the UI learns administration access

There is no operation that returns the caller's permissions, so the UI asks for one audit event
(`audit.list`, `limit: 1`) and shows administration only if the server answers. Every
administration request is still authorized by the server. For non-administrators the probe is a
refused request, and a deployment that records authorization denials will see it once per session
and initiative. A permissions operation would remove the probe.

## What has been verified

`npm run test:platform` drives the UI against the real platform host and services at the commit
above, with in-process AWS doubles, fixed test identities and a stub capability agent. It covers
workspaces, all five guided actions through the real capability input contracts, task status and
trace, artifact display and sign-off, audit history and denied roles. Not verified: a deployed
environment, a real identity provider, real capability agents and their output shapes.
