# Information architecture (AIDLC-76)

People think in initiatives, workspaces, tasks and outcomes. Agent topology, protocols and
execution internals are never part of navigation.

## Hierarchy

```text
Sign in
├── Admin portal                         /admin/initiatives (platform administrators)
│   ├── Create initiative                /admin/initiatives/new
│   └── Edit initiative                  /admin/initiatives/:initiativeId
└── Choose initiative                    /initiatives
    └── Initiative (always shown in the header)      /i/:initiativeId
        ├── Workspaces                   /workspaces
        │   └── Workspace                /workspaces/:workspaceId
        │       ├── Task                 /workspaces/:workspaceId/tasks/:taskId
        │       └── Artifact             /workspaces/:workspaceId/artifacts/:artifactId
        ├── Conversation                 /chat            (home: a new conversation)
        │   └── Conversation             /chat/:workspaceId/:sessionId
        ├── Task history                 /tasks
        ├── Approvals                    /approvals
        └── Administration (separate group, shown only when the server permits)
            ├── Configuration            /admin
            ├── Connections              /admin/connections   (may manage connections)
            ├── Models                   /admin/models        (may manage connections)
            ├── Audit history            /admin/audit
            └── Manage initiatives       /admin/initiatives   (global platform administration)
```

Initiative-scoped URLs carry the initiative ID, so reloads and shared links keep their context.
The global admin portal is available before selecting an initiative.
The header states the active initiative and, inside a workspace, the workspace.

## Conversation first

Free text is the main way in. The sidebar holds New chat, the initiative and workspace in use, the
workspace's conversation history, and the rest of the hierarchy above. Choosing an action by hand
(the five names below) is under **Advanced** beside the prompt. Details of a response (steps,
attempts, trace, raw result) stay collapsed. See [conversation-experience.md](conversation-experience.md).

## Names people see

| Platform capability | UI name        |
| ------------------- | -------------- |
| `investigation`     | Investigate    |
| `change_impact`     | Analyze Impact |
| `code_analysis`     | Analyze Code   |
| `implementation`    | Implement      |
| `verification`      | Verify         |

## Progressive disclosure

Default views show the outcome, the steps and what needs attention. Identifiers, trace spans,
attempts, agent IDs and raw output sit behind **Technical details** disclosures.

## Everyday and administration

Administration is a separate navigation group in the sidebar, below Work, and behaves like the
rest of it: it collapses with the sidebar on wide screens and sits in the drawer on narrow ones,
which closes after a choice. Each entry is listed only when the platform's `access.get` answer
grants it: Configuration and Audit history for `can_manage_configuration`, Connections and Models
for `can_manage_connections`, Manage initiatives for `platform_admin`. The initiative chooser
also links to the global admin portal when `platform.access` grants access. A platform that does not
answer the newer flags is treated as not granting them. The entry for the page being shown is
marked as current, and only that one. Hiding an entry is a convenience; the platform enforces
authorization on every request, and a refused request shows the no-access message, never an empty
page.

Within Connections and Models, a platform administrator sees every connection and deployment and
may change them. An initiative administrator sees what is available to the initiative read-only,
and may test connections, choose which connection serves each of the initiative's resources, and
change the initiative's budgets and escalation rules. See [connections.md](connections.md).
