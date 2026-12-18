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
        ├── Conversation                 /chat            (home: a new conversation)
        │   └── Conversation             /chat/:workspaceId/:sessionId
        ├── Task history                 /tasks
        ├── Approvals                    /approvals
        └── Administration (separate group, shown only when the server permits)
            ├── Configuration            /admin
            └── Audit history            /admin/audit
```

Every protected URL carries the initiative ID, so reloads and shared links keep their context.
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

Administration is a separate navigation group. It is listed only after a server response shows the
caller may read initiative administration data. Hiding it is a convenience; the platform enforces
authorization on every request.
