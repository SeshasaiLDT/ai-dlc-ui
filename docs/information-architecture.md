# Information architecture (AIDLC-76)

People think in initiatives, workspaces, tasks and outcomes. Agent topology, protocols and
execution internals are never part of navigation.

## Hierarchy

```text
Sign in
└── Choose initiative                    /initiatives
    └── Initiative (always shown in the header)      /i/:initiativeId
        ├── Workspaces                   /workspaces
        │   └── Workspace                /workspaces/:workspaceId
        │       ├── Task                 /workspaces/:workspaceId/tasks/:taskId
        │       └── Artifact             /workspaces/:workspaceId/artifacts/:artifactId
        ├── Ask AI-DLC (guided actions)  /ask
        ├── Task history                 /tasks
        ├── Approvals                    /approvals
        └── Administration (separate group, shown only when the server permits)
            ├── Configuration            /admin
            └── Audit history            /admin/audit
```

Every protected URL carries the initiative ID, so reloads and shared links keep their context.
The header states the active initiative and, inside a workspace, the workspace.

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

Administration is a separate navigation group. It is listed only after a server response shows the
caller may read initiative administration data. Hiding it is a convenience; the platform enforces
authorization on every request.
