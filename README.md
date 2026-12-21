# AI-DLC UI

Frontend for the AI-DLC enterprise agent platform.

## Responsibilities

- authentication/session UX
- team selection
- workspace management
- conversational interaction
- explicit guided actions
- task progress
- artifact viewing
- approval flows
- team administration

## Architectural boundary

The UI calls the ownership boundary a Team. Its existing platform API, configuration and stored
records use the `initiative` terminology. Team IDs are the existing initiative IDs.

The UI does not contain agent logic, model-provider logic, Jira/ServiceNow credentials, or authorization authority.

The backend is the source of truth for:

- identity authorization decisions
- initiative membership
- capability availability
- tool permissions
- task state
- approval enforcement

## Stack

React, TypeScript, Vite, React Router, TanStack Query and `oidc-client-ts`. The API client types in
`src/platform/types.ts` are written by hand from the platform source.

## Requirements

Node 22.22 or later.

```sh
npm ci
```

## Demo (no platform needed)

```sh
npm run demo
```

Open the printed URL and pick a person. Everything is a fixture kept in the browser tab, and a
banner says so. Nothing is sent anywhere.

| Person         | Roles in the demo                                     |
| -------------- | ----------------------------------------------------- |
| Dana Developer | developer in Atlas Travel and Field Operations        |
| Riley Admin    | initiative administrator and approver, Atlas Travel   |
| Pat Platform   | platform administrator; also administers Atlas Travel |
| Vic Viewer     | viewer                                                |

## Platform mode

```sh
AIDLC_PLATFORM_TARGET=https://platform.example.internal npm run dev
```

| Variable                | When       | Meaning                                                                 |
| ----------------------- | ---------- | ----------------------------------------------------------------------- |
| `VITE_OIDC_AUTHORITY`   | build      | Issuer URL of the identity provider                                     |
| `VITE_OIDC_CLIENT_ID`   | build      | Public client ID. Never configure a client secret                       |
| `VITE_OIDC_SCOPE`       | build      | Optional scope string                                                   |
| `VITE_PLATFORM_URL`     | build      | Invocation URL, default `/invocations`                                  |
| `VITE_AUTH_MODE`        | dev server | `dev-token` lets you paste a bearer token. Ignored in production builds |
| `AIDLC_PLATFORM_TARGET` | dev server | Where `npm run dev` and `npm run preview` proxy `/invocations`          |

Without OIDC settings a production build shows that sign-in is not configured and offers no way in.
Put local values in `.env.local`, which is not committed. `VITE_` values are public: they are
compiled into the browser bundle.

### Backend prerequisites

1. A deployment of the platform host composed with its operational services.
2. An identity provider (authorization code with PKCE) with the redirect URI
   `<ui origin>/signin/callback`, and a platform `AuthenticationProvider` that validates the access
   token. The platform ships only a test provider.
3. A reverse proxy that serves `dist/` and forwards `/invocations` on the same origin, because the
   platform sends no CORS headers. Unknown paths must fall back to `index.html`.

The initiative directory, caller access, Auto routing, tool approvals and initiative administration
come from the platform's console operations (Epic AIDLC-10), so the platform needs that change. A
screen whose operation a deployment lacks says so and writes nothing. See
[docs/api-contracts.md](docs/api-contracts.md).

## Checks

```sh
npm run check                     # lint, formatting, types, unit tests, production build
npx playwright install chromium   # once
npm run test:e2e                  # offline browser tests, desktop and mobile
```

`npm run test:e2e` uses demo fixtures, except `e2e/oidc.spec.ts`, which runs the platform-mode
sign-in against responses supplied by the test. `SCREENSHOTS=1 npx playwright test screenshots`
refreshes `docs/screenshots/`. The suite also checks light and dark themes (axe) and the
conversation, approval and clarification screens at 320 CSS pixels.

### Full-stack suite (real UI, real platform, hosted agents)

```sh
git clone <ai-dlc-platform> ../ai-dlc-platform && git -C ../ai-dlc-platform checkout AIDLC-10-platform-ui-integration
python3.12 -m venv ../ai-dlc-platform/.venv && ../ai-dlc-platform/.venv/bin/pip install -e "../ai-dlc-platform[runtime]"
npm ci && npx playwright install chromium
AIDLC_PLATFORM_DIR=../ai-dlc-platform npm run test:fullstack
```

Starts the platform host with the console services, the orchestrator and persisted task flow, and
the real hosted Investigation and Change Impact agents, plus this UI. What is real, what is a
double, and what to provision in staging: [docs/full-stack-e2e.md](docs/full-stack-e2e.md).

### Contract check against the real platform code

Runs the platform-mode UI against the real platform host and services, with AWS, identity and the
remote agents replaced by local stand-ins (`scripts/local-platform/serve.py`). Use a checkout of
`ai-dlc-platform` and a Python 3.12 environment.

```sh
python3.12 -m venv .venv-platform
.venv-platform/bin/pip install "/path/to/ai-dlc-platform[runtime]" pytest
AIDLC_PLATFORM_DIR=/path/to/ai-dlc-platform AIDLC_PYTHON=.venv-platform/bin/python npm run test:platform
```

It is not part of CI, which has no platform checkout.

## Documents

- [Information architecture](docs/information-architecture.md)
- [Screen to platform contract map](docs/api-contracts.md)
- [Accessibility](docs/accessibility.md)
- [Frontend principles](docs/frontend-principles.md)
- [Progress checklist](docs/progress.md)
- [Staging delivery: build, publish, roll back, first end-to-end run](docs/staging-delivery.md)
