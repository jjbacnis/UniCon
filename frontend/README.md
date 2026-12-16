# UniCon frontend

## Current scope: FE-01 Technical Foundation

The owner authorized a fresh frontend in `feat/frontend`, superseding the earlier Part 1 parity-migration plan. The password/map UI, API wrapper, localStorage authentication and MapLibre dependency have been removed. Existing browser storage is not read, migrated or cleared by this application.

The application currently renders only an accessible Unicon heading and foundation message. There are no product screens, API calls, authentication, routing, design system or demo adapters. This is a runnable technical foundation, not presentation, production or academic functional acceptance.

React/React DOM 18.3.1, Vite 5.4.2 and the React Vite plugin 4.3.1 remain unchanged. Use repository `.nvmrc`: Node 22.19.0 and npm 10.9.3. Frontend and backend remain separate npm packages; frontend is ESM.

## Local commands

Run from `frontend/` after selecting the repository Node version:

```sh
npm ci
npm run dev
```

The minimal application runs without a backend. Vite retains `/api/` proxying to `http://localhost:3000`; the proxy is development-only. `.env.example` retains `VITE_API_URL`, an optional public backend origin without `/api`. No API client consumes it yet. A future accepted adapter will append `/api`; empty origin will use same-origin requests and the development proxy. Vite environment values are public build-time data, never secrets. Existing private `.env` files must not be committed or overwritten.

| Command                     | Purpose                                                                       |
| --------------------------- | ----------------------------------------------------------------------------- |
| `npm run typecheck`         | Strict app/test and tooling checks without emitting files                     |
| `npm run lint`              | JavaScript configuration and typed TypeScript/React/Hooks lint, zero warnings |
| `npm run format:check`      | Check the same explicit source/config/docs list as `format`                   |
| `npm run format`            | Format that list; excludes lockfiles, generated files and environments        |
| `npm test`                  | Run isolated Vitest/jsdom component tests once                                |
| `npm run test:watch`        | Watch component tests                                                         |
| `npm run build`             | Typecheck, then produce `dist/` using Vite                                    |
| `PORT=4173 npm run preview` | Serve the existing production bundle locally                                  |

Preview is a local verification server, not a production hosting plan. Build output and dependencies are ignored. Root CI remains unchanged: its existing frontend job runs install/lint/format/build; the newly added test command is currently a local acceptance check, not a claimed CI gate. Build now includes typechecking.

## Source and tooling

- `src/main.tsx`: guarded DOM mount with React StrictMode.
- `src/App.tsx`: minimal semantic content; no product behavior.
- `src/vite-env.d.ts`: Vite types and optional public API-origin declaration.
- `src/App.test.tsx`, `test/setup.ts`: isolated render/no-network regression and DOM cleanup.
- `tsconfig.json`: strict application/tests, Bundler resolution, automatic JSX, no emit or JS interoperability; unchecked indexing and exact optional properties enabled.
- `tsconfig.node.json`: Node tooling configuration, checked separately.
- `vite.config.ts`: React plugin, unchanged API proxy, Vitest/jsdom setup.
- `eslint.config.js`: TypeScript type-aware recommended rules, React/Hooks checks, browser/Node scopes and Prettier conflict suppression.

FE-01 dev dependencies are pinned in `package.json`: TypeScript 5.9.3; React types 18.3.18/React DOM types 18.3.5; Node types 22.15.32; typescript-eslint 8.48.1; Vitest 3.2.6; jsdom 26.1.0; Testing Library React 16.3.0, DOM 10.4.0 and user-event 14.6.1. user-event prepares interaction tests for subsequent screens; this static foundation has no artificial interactive test component. No test UI, coverage package, state manager or runtime framework was added. `skipLibCheck` skips external declaration checking because retained Vite 5.4.2 declarations conflict with Rollup under `exactOptionalPropertyTypes`; application, tests and tooling source still receive strict checking, including exact optional properties. This is a documented dependency-type limitation, not evidence that all dependency declarations are valid. The retained ESLint 9/Vite 5 baseline has tooling maintenance limitations; FE-01 does not assert current security or production readiness.

## Next steps and boundaries

See [frontend roadmap](FRONTEND_IMPLEMENTATION_PLAN.md). FE-02 Design System is next and requires its own implementation approval. Design originals remain under `../design/`; runtime copies belong to a later approved step.

A later separate demo composition will use synthetic fixtures and isolated mock adapters. The production entry/build must not import demo adapters or silently fall back to mocks when an API fails. Shared presentation components will support both compositions; no real-auth bypass is permitted.

Real API integration follows backend acceptance and confirmed activation, not merely the presence of an OpenAPI path. The target is institutional OTP, memory-only Access JWT, browser-owned HttpOnly refresh cookie and current-account/session enforcement. No password compatibility is planned. [Product](../docs/PRODUCT_SPEC.md), [architecture](../docs/ARCHITECTURE.md), [OpenAPI](../docs/openapi.yaml), [canonical delivery plan](../docs/IMPLEMENTATION_PLAN.md) and [academic gates](../docs/ACADEMIC_REQUIREMENTS.md) remain authoritative except for the owner's explicit fresh-frontend decision.

Both-app functionality, persisted Event lifecycle/history, guest privacy, responsive framework, deployment and final submission gates remain mandatory. FE-01 does not close P7/P9/P14. No backend/database verification, remote CI or deployment is implied by frontend checks.
