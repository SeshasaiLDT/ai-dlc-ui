# AIDLC-10 progress

Branch `AIDLC-10-enterprise-ai-dlc-ui`, base `develop` (created from `main` at `2c46804`).

| Ticket                                   | State | Commits                                    |
| ---------------------------------------- | ----- | ------------------------------------------ |
| AIDLC-76 UX and information architecture | done  | `58d3821`                                  |
| AIDLC-77 Authenticated shell             | done  | `32d0758`, `74b4357`, `5083e17`            |
| AIDLC-78 Initiatives and workspaces      | done  | `8dec8fa`, `6a48c17`, `6075fd4`, `2c33f08` |
| AIDLC-79 Ask AI-DLC (now Conversation)   | done  | `dba76ce`, `7703814`, `e61bd2b`, `f66dd0a` |
| AIDLC-80 Task progress and artifacts     | done  | `686beb0`, `ece0c07`, `79b2973`            |
| AIDLC-81 Approvals                       | done  | `0054f6e`                                  |
| AIDLC-82 Administration                  | done  | `ebd0c70`, `b39118d`                       |
| AIDLC-83 Accessibility and responsive    | done  | `aa2bc23`, `b28ab3f`                       |

## Conversation-first redesign

Branch `feature/conversation-first-console` (from `develop`). The home is a conversation with a
collapsible sidebar, light and dark themes, inline approvals and clarifications; Ask is replaced by
Advanced controls under the prompt. See [conversation-experience.md](conversation-experience.md).
Missing platform operations: [conversation-backend-contracts.md](conversation-backend-contracts.md).

## Connections and model configuration

Branch `feature/connections-configuration` (from `develop`). Administration gains Connections
(add, edit, enable, test and rotate connections; assign them to an initiative's repositories,
trackers and knowledge sources), Models (registered deployments by role, registration, budgets and
escalation) and Onboard initiative. See [connections.md](connections.md) and
[api-contracts.md](api-contracts.md#connections-models-and-onboarding). The demo gains a platform
administrator persona (Pat Platform). Covered by unit tests, the demo browser suite and
`e2e-fullstack/connections.spec.ts`.

Review follow-up on the same branch: the assignment dialog binds a target to the connection and
revision that listed it (switching clears it, late answers are ignored, `connection_revision` is
sent); the page gains a Deployment status section (`platform.status`); connections show **Test
required** (`validation_required`) until a test succeeds; secrets name their `allowed_hosts`.

## Remaining

Nothing in the eight tickets. Open items are backend dependencies
([api-contracts.md](api-contracts.md#not-available-over-http-backend-dependencies)) and the checks
listed as not performed ([accessibility.md](accessibility.md#not-checked)).

## Validation

```sh
npm run check
npm run test:e2e
npm run test:platform   # needs a platform checkout, see README
git diff --check origin/develop...HEAD
```
