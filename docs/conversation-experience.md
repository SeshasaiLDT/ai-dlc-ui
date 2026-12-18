# Conversation-first console

The console's home is a conversation. People describe what they need in their own words; AI-DLC
routes it, shows what the platform is doing, and asks before anything governed changes. Choosing a
capability by hand still exists, as an advanced option.

Everything shown comes from the platform's responses. The console adds layout and wording, never
results, progress or capabilities of its own. In demo mode (`npm run demo`) responses are labelled
fixtures.

## Where things are

| Place                                     | What it is                                                             |
| ----------------------------------------- | ---------------------------------------------------------------------- |
| `/i/:initiative/chat`                     | A new conversation in the chosen workspace (`?workspace=`)             |
| `/i/:initiative/chat/:workspace/:session` | An existing conversation, reopened from the platform                   |
| `/i/:initiative/ask`                      | Old address. Redirects to `chat`, keeping `?workspace=`                |
| Workspaces, Task history, Approvals       | Unchanged pages, reached from the sidebar                              |
| Configuration, Audit history              | Unchanged. Listed only when the server says the caller may manage them |

Choosing an initiative now lands on a new conversation, not the workspace list.

## Frame

- **Sidebar** (collapsible): New chat, the initiative (with Switch initiative) and workspace
  selectors, conversation search and history for the selected workspace grouped by day, the rest of
  the console, and Settings and Sign out. On a narrow screen it is a drawer, closed by default,
  closed by Escape, the close button, a tap outside or any navigation. On a wide screen the choice
  to collapse it is remembered in this browser.
- **Top bar**: the sidebar toggle and the always-visible statement of the active initiative and
  workspace (`active-initiative`, `active-workspace`).
- **Settings**: appearance (System, Light, Dark), kept in this browser, not in the account.
- **Identity**: the lifecycle-loop mark, indigo for action and teal for progress, on quiet neutral
  surfaces. Both themes are checked against WCAG 2.2 AA (see [accessibility.md](accessibility.md)).

## A turn

```text
message ──► Auto: route.resolve ──► routed ─────────► session? ► task.create ► append_event
   │                  │                                            task.submit_plan ► task.start ► task.resume
   │                  └─► needs_input / unresolved / unavailable / denied / invalid
   │                          └─► message recorded, no task; clarification shown (see below)
   └─► Advanced: chosen action ► same submission, no routing
```

- The first turn starts a platform session (`session.start`, titled from the message). Later
  turns reuse it, so a conversation is one session and each request is one task in it.
- `task.create` is not idempotent, so the existing recovery rules apply unchanged: a submission
  is recorded per account, workspace and initiative; an unknown outcome is never retried silently;
  an interrupted one is offered to the account that started it as **Continue this task**.
- A submission belongs to the sign-in that started it. Nothing is sent after that sign-in ends.

## What a response contains

Read from `task.status` (polled while running), `artifact.*`, `task.approvals`, `approval.get`:

| Element             | Source and behaviour                                                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Status and progress | The task state and each step's state, as the platform reports them. Nothing is inferred                                                                                              |
| Agent response      | Each succeeded step's `summary` as Markdown, its findings, proposed diff and verdict                                                                                                 |
| Citations           | Evidence IDs on findings, and `[ev-1]`-style markers in the summary, that name evidence the step returned. A citation opens and focuses that source. Unknown markers stay plain text |
| Full result         | The existing structured result view, behind a disclosure                                                                                                                             |
| Artifacts           | `artifact.list_task`: title, kind, lazy preview, link to the artifact page, human sign-off                                                                                           |
| Approvals           | The platform's request (action, target, risk, reason, requester, evidence), decided in place                                                                                         |
| Failure             | The step's reported error code and message; blocked steps and the unknown-outcome and partial notices                                                                                |
| Cancel              | Confirmation, then `task.cancel`. Shown only to the task owner while the task is live                                                                                                |
| Continue            | `task.resume` for a waiting task the owner may continue                                                                                                                              |
| Try again           | Sends the request again as a **new turn**. The platform has no retry for a finished task (see backend list)                                                                          |
| Agent activity      | Collapsed: attempts, agent IDs, execution ID, and the trace for the owner                                                                                                            |

Message text and agent output are untrusted. Markdown is rendered by a small renderer that never
parses HTML, limits links to http, https and mailto, and shows code in keyboard-reachable regions
([Markdown.tsx](../src/components/Markdown.tsx)).

## When Auto routing cannot resolve a request

The message is recorded and no task is created. The clarification card reads the platform's own
`route.resolve` answer, and re-asks it whenever the conversation is reopened:

| Outcome       | What the person sees                                                                                                                                                                                                                                                                                           |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `needs_input` | The inputs the platform named. Text inputs are answered in the card (repositories come from `initiative.options`). Answering re-resolves with `known_inputs`; only a routed answer creates the task, and the answer becomes the user's next message. Inputs that cannot be typed in one line point to Advanced |
| `unresolved`  | An explanation and the actions this person has, to choose by hand                                                                                                                                                                                                                                              |
| `unavailable` | An explanation and the same choices                                                                                                                                                                                                                                                                            |
| `denied`      | An explanation. No choices are offered                                                                                                                                                                                                                                                                         |
| `invalid`     | An explanation and the same choices                                                                                                                                                                                                                                                                            |

The platform's reason code is under **Why**.

## Advanced

**Advanced** under the prompt opens the action choice: Auto (default), Investigate, Analyze Impact,
Analyze Code, Implement, Verify, with each action's extra fields. A chosen action skips routing.
The list is the capabilities the server granted. If the deployment has no routing operation, Auto is
disabled and says so.

## What is not here

- Streaming. Progress is polled (3 s while running, 5 s while waiting).
- Server-side conversation search and an initiative-wide history. History is the selected
  workspace's sessions; search filters the ones loaded.

Both, and the other missing conversational operations, are specified in
[conversation-backend-contracts.md](conversation-backend-contracts.md).
