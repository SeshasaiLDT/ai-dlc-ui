# Conversational backend operations that are missing

The conversation uses only operations the platform has today (see
[api-contracts.md](api-contracts.md)): `session.*`, `task.*`, `artifact.*`, `approval.*`,
`route.resolve`, `initiative.options`, `access.get`. The gaps below make it work around a
limitation; each lists the behaviour today and a proposed contract. None of this is implemented
here, and the console offers no substitute write for any of it.

Proposals follow the platform's conventions: one `POST /invocations` envelope, initiative-scoped,
authorized by the server on every call, errors as `{"error": "<code>"}`.

## 1. Idempotent conversation turn

**Today.** A turn is `session.start` (first turn), `task.create`, `session.append_event`,
`task.submit_plan`, `task.start`, then `task.resume`. `task.create` is not idempotent, so the
console keeps a recovery record and never retries an unknown outcome.

**Proposed** `conversation.send`

```json
{
  "initiative_id": "…",
  "workspace_id": "…",
  "session_id": "… | null",
  "idempotency_key": "<client uuid>",
  "text": "…",
  "action": null,
  "route": { "known_inputs": { "repository_id": "…" } }
}
```

Returns `{session, event, outcome: "routed" | "needs_input" | …, task?: TaskView, clarification?}`.
Creates the session if `null`, records the user's message, routes (or uses `action`), and when
routed creates, plans and admits the task, all under the key. Repeating a key returns the first
answer. It also removes the console's recovery record.

## 2. Server-recorded assistant events

**Today.** A clarification exists only as the answer to `route.resolve`. The console re-asks on
reopen, which costs a router (and possibly classifier) call each time and can change over time.
`session.append_event` accepts `assistant_message` from the session owner, so a client could write
text that looks like an agent said it.

**Proposed.** The platform writes `assistant_message` events itself: the routing outcome (with
`outcome`, `reason`, `missing_inputs`) and a completion record per task. `session.append_event`
rejects `assistant_message` from callers. `SessionEvent` gains an optional structured `payload`.

## 3. Conversation index

**Today.** `session.list` is per workspace. The sidebar lists the selected workspace's sessions,
newest first, by `started_at`. A session has only a title. Search filters titles already loaded.

**Proposed** `conversation.list` (initiative-wide)

```json
{
  "initiative_id": "…",
  "workspace_id": "… (optional)",
  "owner": "me | any",
  "q": "… (optional, title and message text)",
  "limit": 50,
  "cursor": "…"
}
```

Items add `last_activity_at`, `message_count`, `latest_task_state` and `workspace_name`, so the
sidebar can sort by activity, show state, and search the whole initiative. Titles generated or
editable through `session.rename`.

## 4. Progress without polling

**Today.** `task.status` is polled every 3 s while running and 5 s while waiting.

**Proposed** `task.events`: a cursor-paged feed of execution events (`step_started`,
`step_output`, `step_failed`, `approval_requested`, …) with a long-poll or Server-Sent-Events
variant. It would also let the console show a step's partial output as it arrives.

## 5. Retry a finished task

**Today.** `task.resume` continues waiting work only. "Try again" on a failed or cancelled task
sends the request as a new turn, which routes again and may choose differently.

**Proposed** `task.retry` `{workspace_id, task_id, expected_revision}`: a new attempt of the same
plan for a failed, partial or cancelled task, with the same authorization and approval gates as
`task.start`, and an audit record. `task.get_plan` to read the accepted plan.

## 6. Routing

- `route.resolve` takes `known_inputs` as strings only, so Verify's `acceptance_criteria`
  cannot be supplied from the conversation. **Proposed:** `known_inputs: dict[str, JSON]`.
- Auto always proposes one step; the planner accepts caller-built graphs only. **Proposed:** a
  planner that returns a multi-step plan from free text, returned by `route.resolve` as `steps[]`.
- The router's reason codes are machine names. **Proposed:** a stable catalogue with a plain
  `message` per code, so the console shows the platform's wording instead of its own.
- `session_id` on `route.resolve` so routing can use earlier turns (follow-ups such as "and what
  would that change?").

## 7. Citations in agent output

**Today.** Citations are the `evidence_ids` on findings, and `[evidence-id]` markers in a
`summary` where the agent wrote them. Nothing guarantees a summary is Markdown or carries markers.

**Proposed.** An output contract field `summary_format: "markdown"` and `citations[]`
(`{evidence_id, span: [start, end]}`) against the summary, so every claim can link to its source
without relying on agent formatting.

## 8. Governed operations

- **Rejecting an artifact.** Only `artifact.approve` exists (design and document sign-off). A
  recorded rejection with a reason is needed to review a design without approving it.
- **Diff attached to an approval.** The implementation agent should publish a `diff` artifact and
  link it as approval evidence, so the code change is in the request (the console already renders
  one when present).
- **Approvals for other members.** `approval.get` is readable by approval managers and the
  requester. Other conversation participants see that a decision is pending, not what it is.
  **Proposed:** a redacted `approval.summary` readable with workspace access.
- **Initiative-wide task query**, for the Task history page and conversation state in the sidebar.

## 9. Remaining dependencies carried over

From [api-contracts.md](api-contracts.md): browser sign-in provider, durable memberships,
configuration rollback and older revision content, and server-side workspace search.
