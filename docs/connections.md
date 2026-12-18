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
   hold and the permissions the credential needs.
2. Create that secret in AWS Secrets Manager.
3. Press **Test**. The result is one of Healthy or Unhealthy with a sentence saying what is wrong
   and what to do (no secret with that name, the provider rejected the credential, and so on).
   Provider error text is never shown.
4. To rotate, store a new version of the secret in AWS Secrets Manager, then press **Rotate
   credentials**: the platform reads the secret again and validates. The version in use and when
   it was read are shown.

## Connections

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

## Onboard initiative

A platform administrator gives the new initiative an ID, a name and its first administrator, and a
configuration as JSON (from a minimal template, or a copy of the configuration of the initiative
being viewed). **Validate** asks the platform to check it without creating anything and lists the
findings; **Create initiative** is available only after a passing validation of exactly what is
shown. The first administrator manages the initiative from then on.

## Demo

`npm run demo` implements all of this in the browser with fixtures: sign in as **Pat Platform**
(platform administrator) or **Riley Admin** (initiative administrator only). The seeded Jira
connection is unhealthy until its credentials are "rotated".
