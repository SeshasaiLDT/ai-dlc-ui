# Connections, models and onboarding

What administrators do under **Administration** in the sidebar. The platform's side is specified in
`docs/architecture/connections.md` of ai-dlc-platform; the operations are summarised in
[api-contracts.md](api-contracts.md#connections-models-and-onboarding).

![Connections](screenshots/connections-desktop.png)

## Who sees what

|                                       | Platform administrator    | Initiative administrator        | Everyone else |
| ------------------------------------- | ------------------------- | ------------------------------- | ------------- |
| Connections and Models in the sidebar | yes                       | yes                             | no            |
| Connections listed                    | all                       | those offered to the initiative | none          |
| Add, edit, enable, disable, rotate    | yes                       | no                              | no            |
| Test a connection                     | yes                       | yes                             | no            |
| Assign connections to the initiative  | yes                       | yes                             | no            |
| Register, edit, enable a deployment   | yes                       | no (read-only list)             | no            |
| Budgets and escalation                | if also its administrator | yes                             | no            |
| Onboard an initiative                 | yes                       | no                              | no            |

This table describes what the console shows. The platform decides every request; a refused one
shows "You do not have administration access to this initiative."

## Credentials never pass through the console

A connection names a secret in AWS Secrets Manager; it does not hold one. There is no field
anywhere that takes a token or password.

1. In **Add connection**, choose the provider and type a connection ID. The secret's name is
   derived from the ID and shown read-only with a copy button, with the JSON fields the secret must
   hold and the permissions the credential needs. Adding a connection reads no secret and contacts
   nobody.
2. Create that secret in AWS Secrets Manager. Besides the credential's own fields, the secret says
   where it may be used:
   - `allowed_initiatives`: the IDs of every initiative the connection is offered to.
   - `allowed_hosts`: the exact host of the connection's URL, for example `["api.github.com"]`.
     Needed for every provider reached over HTTP (GitHub, GitLab, Bitbucket, Jira, ServiceNow); a
     pgvector secret needs none.

   ```json
   { "token": "...", "allowed_initiatives": ["atlas-travel"], "allowed_hosts": ["api.github.com"] }
   ```

   The platform refuses to send a credential to a host its secret does not list, so editing a
   connection's URL can never carry an existing credential somewhere its owner did not approve.

3. Press **Test**. The result is one of Healthy or Unhealthy with a sentence saying what is wrong
   and what to do (no secret with that name, the provider rejected the credential, the secret does
   not list this host or these initiatives, and so on). Provider error text is never shown.
4. To rotate, store a new version of the secret in AWS Secrets Manager, then press **Rotate
   credentials**: the platform reads the secret again and validates. The version in use and when
   it was read are shown.

## Deployment status

The top of the page shows what the platform reports about this deployment (`platform.status`):

- How many connections there are, and how many are enabled, disabled, healthy, unhealthy, not
  tested, and waiting for a test before they are used. An initiative administrator is told about
  the connections offered to their initiative only.
- One line for each capability, in words ("Available" or "Not available" and what that means, for
  example "Agents cannot call Jira, ServiceNow or Git tools in this deployment yet"), with the
  reason code the platform gave and, for the gateway, which targets are configured. The mark beside
  each line is decoration; nothing is said by colour alone.
- Where configuration is kept.

When connections cannot be tested in the deployment, **Test**, **Rotate credentials** and listing
targets say so (`validation_unavailable`) rather than reporting a result.

## Connections

A connection that is new, or whose provider settings (URL, owner and so on) were changed, shows
**Test required**: the platform does not use it until a test succeeds, and **Test** is its primary
action. The edit dialog warns about this as soon as one of those settings is changed. If the
connection is changed by someone else while it is being tested, the result is discarded and the
console says so and reloads the list.

Each connection shows its provider, ID, access (read only, or read and write), whether it is
enabled, its health, when it was last validated (relative, with the exact time on hover), and for
platform administrators which initiatives may use it and its audit history.

Editing sends the revision the form was loaded from. If someone else changed the connection
meanwhile, nothing is saved, what you typed stays on screen, and you can load the latest version.
Disabling takes effect at once, even while an initiative uses the connection. Removing an
initiative that still uses the connection, or lowering its access below an existing assignment, is
refused.

## What this initiative uses

The initiative's configuration declares its repositories, Jira, ServiceNow and knowledge sources.
Each can be served by one connection:

- **Assign / Change** chooses a connection of the right kind that is offered to the initiative, the
  access, and the target. Repositories are searched as you type. Jira shows which of the
  configured projects the credential can reach. A knowledge source takes a table and an isolation
  choice, each explained in one line. Several knowledge sources can each have their own binding.
- A target belongs to the connection that listed it. Choosing another connection clears the list
  and the choice at once; nothing can be saved until the newly chosen connection has answered and
  a target from its list is chosen. An answer that arrives late for a connection no longer chosen
  is never shown. The saved target is kept as the choice only if its connection still lists it.
  The assignment is sent with the connection revision the target was listed with: if the
  connection has changed since (`stale_connection`), nothing is saved and **Reload repositories**
  (or tables) lists them again for a fresh choice.
- **Read and write** is unavailable, with the reason, when the initiative's configuration disables
  writes to that system or the connection is read-only. Knowledge is only ever read.
- **Remove** asks first. Each row has its own audit history.
- How knowledge is searched (mode, reranking, embedding profile, candidate counts) is shown
  read-only: it is set for the deployment.

## Models

![Models](screenshots/models-desktop.png)

Registered deployments are grouped by the role they serve: Routing (Haiku-class, first tier),
Standard reasoning (Sonnet-class), Deep reasoning (Opus-class) and Independent review. A platform
administrator registers a deployment from a starting point (roles and capabilities only), picks
the model and inference profile from the available models or types them where the inventory
cannot be read, and enables it; a deployment is registered disabled.

**Budgets and escalation** belong to the initiative's configuration and are saved the same way:
Validate, then Activate. The console raises the budget revision when the budget changes. The page
explains the ladder as the platform implements it: the routing model classifies; work starts on
standard reasoning and moves to deep reasoning on the configured triggers, never back; independent
review uses a deployment that differs as the review rules require.

## Initiative management

The global Admin portal is available to platform administrators at `/admin/initiatives`, even
without membership in any initiative. A platform administrator can create an initiative with
an ID, name, description and first administrator, using a minimal default profile. Advanced
configuration is available as JSON. The older initiative-scoped onboarding screen also supports
copying the currently selected initiative as a starting point. **Validate** asks the platform to check it without creating anything and lists the
findings; **Create initiative** is available only after a passing validation of exactly what is
shown. The first administrator manages its memberships. The global platform administrator can
edit profiles through validated revision changes and delete initiatives from active use while
retaining their history.

## Demo

`npm run demo` implements all of this in the browser with fixtures: sign in as **Pat Platform**
(platform administrator) or **Riley Admin** (initiative administrator only). The seeded Jira
connection is unhealthy until its credentials are "rotated". Each simulated repository host lists
repositories under its own owner setting, and the demo refuses a target that the assigned
connection does not list, as the platform does.
