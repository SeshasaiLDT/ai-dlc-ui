# AI-DLC UI

Frontend for the AI-DLC enterprise agent platform.

## Responsibilities

- authentication/session UX
- initiative selection
- workspace management
- conversational interaction
- explicit guided actions
- task progress
- artifact viewing
- approval flows
- initiative administration

## Architectural boundary

The UI does not contain agent logic, model-provider logic, Jira/ServiceNow credentials, or authorization authority.

The backend is the source of truth for:

- identity authorization decisions
- initiative membership
- capability availability
- tool permissions
- task state
- approval enforcement

## Planned stack

- React
- TypeScript
- Vite
- lightweight component dependencies
- generated or typed API client
