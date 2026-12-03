# AIDLC-10 progress

Branch `AIDLC-10-enterprise-ai-dlc-ui`, base `develop` (created from `main` at `2c46804`).

| Ticket                                   | State | Commits                                    |
| ---------------------------------------- | ----- | ------------------------------------------ |
| AIDLC-76 UX and information architecture | done  | `58d3821`                                  |
| AIDLC-77 Authenticated shell             | done  | `32d0758`, `74b4357`, `5083e17`            |
| AIDLC-78 Initiatives and workspaces      | done  | `8dec8fa`, `6a48c17`, `6075fd4`, `2c33f08` |
| AIDLC-79 Ask AI-DLC                      | done  | `dba76ce`, `7703814`, `e61bd2b`, `f66dd0a` |
| AIDLC-80 Task progress and artifacts     | done  | `686beb0`, `ece0c07`, `79b2973`            |
| AIDLC-81 Approvals                       | done  | `0054f6e`                                  |
| AIDLC-82 Administration                  | done  | `ebd0c70`                                  |
| AIDLC-83 Accessibility and responsive    | done  | `aa2bc23`, `b28ab3f`                       |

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
