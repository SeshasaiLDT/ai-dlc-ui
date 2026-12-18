# Full-stack browser suite

`npm run test:fullstack` drives this UI in a real browser against the platform composed as it would
be deployed, except for the edges that need cloud accounts or paid services. It runs in about ten
seconds, offline.

## Run it from clean checkouts

```sh
git clone https://github.com/SeshasaiLDT/ai-dlc-ui && cd ai-dlc-ui
git clone https://github.com/SeshasaiLDT/ai-dlc-platform ../ai-dlc-platform
git -C ../ai-dlc-platform checkout "$(cat .platform-revision)"   # the revision this UI is pinned to
python3.12 -m venv ../ai-dlc-platform/.venv
../ai-dlc-platform/.venv/bin/pip install -e "../ai-dlc-platform[runtime,dev]"

npm ci && npx playwright install chromium
AIDLC_PLATFORM_DIR=../ai-dlc-platform npm run test:fullstack
```

CI does the same on every pull request (`fullstack` job in `.github/workflows/ci.yml`), so a
platform change that breaks the console is found when `.platform-revision` is advanced.

`AIDLC_PYTHON` overrides the interpreter (default `$AIDLC_PLATFORM_DIR/.venv/bin/python`). The
config starts `scripts/fullstack_server.py` from the platform checkout on port 8090 and the UI dev
server on 4319, both on loopback. The platform's own version of the same composition is tested
without a browser by `tests/test_fullstack_world.py`.

## What runs for real

| Layer             | Real                                                                                                                                                                                                                                                                                                                                     |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser and UI    | Chromium, the production code of this repository in platform mode                                                                                                                                                                                                                                                                        |
| Platform host     | The ASGI `RuntimeApp`, bearer authentication service, error mapping, audit                                                                                                                                                                                                                                                               |
| Authorization     | Initiative registry and validation, memberships, role policy, tool policy, approval service                                                                                                                                                                                                                                              |
| Console services  | `initiative.list`, `access.get`, `route.resolve`, approvals, configuration and membership operations, and the connection, assignment, model and onboarding operations: their authorization (platform administrator against initiative administrator), settings validation, secret naming and reference checks, revision checks and audit |
| Persistence       | The connection, Resource Binding and model registry adapters over the in-process DynamoDB double                                                                                                                                                                                                                                         |
| Task flow         | Workspace, task, planning, recovery and orchestrator services over the DynamoDB and S3 adapters                                                                                                                                                                                                                                          |
| Agent hop         | The official A2A SDK client, the HTTP wire, the capability host's bearer authentication and ownership                                                                                                                                                                                                                                    |
| Capability agents | The real `CapabilityHost`s for Investigation and Change Impact: agent classes, governed gateway, knowledge and model services, tool policy, output contracts and result rendering                                                                                                                                                        |

The orchestrator calls each hosted agent with the authenticated user's own credential, so the agent
authorizes the same principal the browser signed in as.

## What uses doubles (and only these)

| Edge                  | Double                                                                                                                                                                                                          |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity provider     | A fixed token table (`token-dana`, `token-casey`, ...) instead of signature checks                                                                                                                              |
| DynamoDB and S3       | The platform's in-process doubles behind the real adapters                                                                                                                                                      |
| Model provider        | Queued replies. A control endpoint can queue failures. The classifier is a keyword stand-in                                                                                                                     |
| Enterprise connectors | The platform's in-memory Jira, ServiceNow and knowledge rows                                                                                                                                                    |
| AWS Secrets Manager   | An in-memory secret store. `POST /__control/secret {name, document}` stores a new version                                                                                                                       |
| Provider endpoints    | Scripted live checks and discovery for GitHub, GitLab, Bitbucket, Jira, ServiceNow, pgvector. `POST /__control/provider {provider_id, failure}` makes one fail with a validation code until cleared with `null` |
| Model inventory       | A fixed list standing in for the Bedrock inventory                                                                                                                                                              |
| Scenario control      | `/__control/*` on the test server only: seed an approval, queue model replies, and `reset-connections` (no connections; initial assignments, secrets and provider behaviour)                                    |

The seeded approval goes through the real `ApprovalService` and is linked to a real task. No agent
in the suite proposes a write, so nothing else creates one yet.

## What the suite covers

1. Sign in as a developer, see only authorized initiatives (`field-operations` is hidden), create a
   workspace, submit a guided action to the hosted Investigation agent, read its attributed result.
2. Auto: the platform router and classifier choose a capability; the task page shows the selection;
   reload shows the persisted result.
3. A two-step plan (Investigation then Change Impact) runs through both hosted agents. The planner
   does not produce multi-step plans from free text, so the plan is submitted through the platform
   API and inspected in the UI.
4. A reviewer approves a real pending approval. The requester, a viewer and a non-member are
   refused (`403`), a viewer cannot read it (`404`), the task link and audit trail agree, and a
   second decision is refused (`409`).
5. An administrator validates and activates a configuration change and sees the new revision in the
   history. A developer and a viewer are refused.
6. A failing second step is reported plainly while the completed first step stays visible.
7. Switching initiatives leaves nothing from the previous one, and a non-member is refused.

`e2e-fullstack/connections.spec.ts` (shares the platform process; it resets connections before and
after itself):

8. A platform administrator (`token-pat`) adds a GitHub connection whose secret was stored through
   the control endpoint under the name the catalog describes, tests it, assigns it read-only to a
   repository, and finds the assignment after a reload.
9. Read and write is not offered, and is refused by the platform (`write_policy_disabled`), where
   the configuration disables writes.
10. Two knowledge sources are each bound to a table of a pgvector connection.
11. A rejected credential and a missing secret each produce their own sentence; after the secret
    is stored, Rotate credentials restores the connection.
12. An edit based on an older revision is refused (`stale_connection`), keeps what was typed and
    can be reloaded.
13. A developer has no entry, sees the no-access message on the direct link and gets `403`. An
    initiative administrator (`token-ada`) sees, tests and assigns, has no add or edit controls
    and gets `403` for every platform-only operation. A member of another initiative gets `403`.
14. Audit history lists the creation and validation of a connection and the assignment.
15. Models are listed by role; a platform administrator registers, enables and disables a
    deployment. Onboarding is validated (`dry_run`) without creating an initiative.

16. With the first connection's target listing held back (`page.route`), the administrator
    switches connection in the assignment dialog: nothing of the first connection is shown when its
    answer arrives late, nothing can be saved until a target of the chosen connection is picked,
    the assignment carries that connection's ID and revision, and the platform refuses an older
    `connection_revision` (`stale_connection`).

The first test also checks that a new connection shows **Test required** until its test succeeds,
and that the deployment status counts it.

Secret documents sent to the control endpoint carry `allowed_initiatives` as well as the provider's
fields, and for HTTP providers `allowed_hosts` with the exact host of the connection's URL
(`["api.github.com"]`); the pgvector secret needs none. Target names are never written in the spec: it reads them from the console.

## Provisioning for staging

To run the same flows against a deployed platform, replace the doubles and keep the specs:

- An identity provider with test users in these roles (developer, reviewer, initiative admin,
  viewer, and one user of another initiative) and a platform `AuthenticationProvider` for it.
- DynamoDB single table and S3 payload bucket; a durable membership store (the platform has only an
  in-memory one today, so `membership.set` is not durable).
- Two initiatives with Resource Bindings, the Investigation and Change Impact hosts registered and
  healthy, and Auto routing configured (capabilities, a workflow, classifier enabled).
- A model deployment per role and a knowledge source with at least one document about the test
  topic. Spec assertions on agent wording would need to follow the real model's output.
- A way to create a pending approval (an agent run that proposes a write, or a seeding script).
