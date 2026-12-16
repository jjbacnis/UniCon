# UniCon frontend

## Current P5 backend transition

06G.1 Step 2B mounts backend OTP/Session authentication and removes password routes. Frontend source is unchanged: its legacy login/localStorage flow cannot authenticate against the new backend. Frontend builds remain required; P7 owns the complete frontend cutover. No temporary bypass or production-ready claim. The planning/checkpoint notes below are historical.

## Session 06 planning history

P4 is closed: [Actions run 49045805392](https://github.com/jjbacnis/UniCon/actions/runs/49045805392), commit `b78c09101816cab5a101f8734df5e3c4cec4042d`, succeeded in all three jobs. Owner-reported totals are 219/219 backend database-free tests and 4/4 integration scenarios; Session 06 checked remote job summaries and changed documentation only. Scripts and current API below remain descriptions of implemented code; P5 is not implemented.

See [P5 architecture/review register](../docs/ARCHITECTURE.md#p5-architecture-session-06-planned) and [implementation iterations](../docs/IMPLEMENTATION_PLAN.md#p5---institutions-otp-authentication-jwt-and-sessions-planned). P5 selects institutional OTP, Resend through a small adapter, persistent MongoDB admission limits and JWT/refresh/server sessions. Final owner review approves D01-D18 targets; Institution provisioning is operator-only with no P5 Admin HTTP API. D12 selects hardened C in the [refresh architecture decision](../docs/D12_REFRESH_TOKEN_REVIEW.md): constant-size Session state, no refreshTokens history collection, post-commit HMAC signing, eight-entry grace ring and bounded key lifecycle. D18 retains GET me, schedules PATCH in P6 and removes legacy PUT/DELETE self at cutover. These are approved future contracts, not implemented routes; 06A.1 is ready for a separate coding session. P6 owns completion/profile APIs; P7 owns frontend auth; P13 owns Sessions UI/in-app notifications; P14 owns remote loads/deployment acceptance.

The reviewed P5 backend cutover removes passwords/legacy JWTs with no compatibility/data migration. Until P7, backend must run/tests pass and frontend must build, while legacy frontend authentication may fail. No temporary authentication UI or bypass; P7 removes localStorage credentials and restores the complete in-memory-JWT/browser session flow. Do not treat the intermediate state as public-production/submission ready.

## Current Part 1 application

React 18.3.1, Vite 5.4.2 and JavaScript ES modules. The existing map-oriented interface will be substantially rewritten for Part 2; social feed, profiles, OTP and messaging are design/planning material, not current functionality.

Use Node 22.19.0 from the repository-root .nvmrc and its bundled npm 10.9.3; run nvm install/nvm use from the root before entering frontend/. Session 05C retains this runtime and adds a separate GitHub Actions frontend job (ubuntu-24.04, 10-minute limit): npm ci, lint, explicit format check, production build and a tracked-file cleanliness check. Its npm cache uses frontend/package-lock.json. Frontend typecheck/component tests remain P7; a Vite build is not presented as type checking. Application secrets/deployment are not part of CI; remote acceptance is complete as recorded above.

Files: `main.jsx` mounts `App.jsx` with StrictMode and global `styles.css`; `index.html` contains page metadata and an external Google Fonts link. `App.jsx` contains authentication, navigation state, map, location picker, forms and event cards in one file. `api.js` wraps fetch and localStorage. No router, server cache, responsive framework, frontend tests or TypeScript setup is installed.

## Run locally

```sh
npm ci
# Create .env from .env.example privately only if it does not already exist.
npm run dev
```

Run in `frontend/`; backend must run separately. Vite proxies `/api/` requests to `http://localhost:3000`. Current example contains empty `VITE_API_URL`, so requests use the proxy. Use the printed Vite URL (usually port 5173). Non-default backend ports require a future proxy change; none was made here.

`VITE_API_URL` may instead be set to the public backend origin, without `/api`; the client appends `/api` and removes one trailing slash. Vite variables are build-time public data. Never put credentials or signing keys in them. Changing production API URL requires rebuilding.

## Scripts and deployment

- `npm run dev`: Vite development server.
- `npm run build`: production bundle in `dist`.
- `npm run preview`: `vite preview --host --port $PORT`; requires a valid shell `PORT`. For local explicit use, `PORT=4173 npm run preview` after building. This is a preview server, not the production hosting plan.
- `npm run lint`: ESLint checks JavaScript/JSX and its configuration, with zero warnings allowed.
- `npm run format:check`: Prettier checks exactly `eslint.config.js`, `.prettierrc.json` and `package.json` without writing.
- `npm run format`: formats only that same explicit list. Both scripts are independent of Git status/diff; expand their lists together in small reviewed changes.

Session 05A.2 adds @eslint/js recommended, React recommended/automatic JSX runtime and React Hooks rules. Browser and Node configuration globals are separate; generated dist, node_modules and coverage are ignored. Legacy prop-types are disabled pending static prop typing in P7. One line-level exhaustive-deps exception preserves LocationPicker's existing mount-only map/click-handler lifecycle; adding the listed dependencies would recreate the map and change behavior. Other Hooks checks stay enabled. No application code is reformatted; the only App.jsx change documents that exception. Frontend TypeScript, component tests and a test runner remain P7 work.

Exact development versions: ESLint/@eslint/js 9.39.5, eslint-plugin-react 7.37.5, eslint-plugin-react-hooks 5.2.0, Prettier 3.7.4, eslint-config-prettier 10.1.8 and globals 16.5.0. These satisfy the declared Node/plugin peer ranges on Node 22.19.0/npm 10.9.3. ESLint 9 is retained because the current React plugin does not declare ESLint 10 compatibility; npm marks 9.39.5 unsupported, a documented tooling maintenance limitation. ESLint and Prettier run separately; eslint-config-prettier avoids style-rule conflicts. .prettierignore excludes dependencies, generated output, coverage, lockfiles and environment files. Existing JSX/JS/CSS/HTML and Markdown are outside the initial formatting baseline. Runtime dependencies and Vite/module configuration are unchanged.

Static cloud hosting: root `frontend`, build `npm ci && npm run build`, publish `dist`, set `VITE_API_URL` to backend origin and configure backend CORS for frontend origin. This preserves useful existing deployment guidance while using lockfile installation. No deployment was performed or verified. Add SPA fallback to index.html when real routes are introduced. Current development proxy is not included in production output.

## Current API and authentication

| Client helper | Backend call |
| --- | --- |
| register | `POST /api/auth/register` with firstName, lastName, email, password |
| login | `POST /api/auth/login` with email, password |
| me | `GET /api/users/me` |
| events | `GET /api/events` (current-account authenticated DTO list) |
| createEvent | `POST /api/events` |
| updateEvent | `PATCH /api/events/:id` |

Authentication stores JWT and serialized user in localStorage (`token`, `user`), attaches Bearer token when present and reloads self profile at application mount. Logout clears local values; it does not revoke JWT. There is no refresh flow or global 401 handling. Backend 04I now rejects missing/deleted accounts with 401, suspended/unknown states with 403 and uses current DB roles on protected requests. Cached profile presentation may lag behind backend decisions; each Event DTO supplies server-computed canEdit. A saved user can remain displayed after a non-401/non-404 me failure; expiration during normal requests does not centrally reset auth. LocalStorage increases token exposure to XSS and is not the recommended future storage choice.

Unauthenticated UI renders login/register with no Guest entry. Public reads now use /api/public/events; this frontend uses authenticated /api/events. Registration UI requires both names, whereas backend does not. No profile editor or history interface exists in this branch despite references to profile work elsewhere in Git history.

Events send ISO dates and required lat/lng chosen with the map. Existing events without coordinates stay in lists but cannot have markers. MapLibre GL uses OpenFreeMap Positron/OpenStreetMap attribution and an explicit worker asset. Client search filters the already downloaded full event list by title, location and description. Navigation is component state (Map / Explore events), not URL routing. Edit is shown only when server DTO canEdit is strictly true; backend ownership remains authoritative. Delete UI/API helpers are removed. The status form offers only published/cancelled; cancellation uses the existing update flow and keeps the event in the list. Event status badges and responsive CSS exist, but this does not prove final responsive compliance.

## Reuse and rewrite

Session 04K switches all Event entity keys/update arguments to string id and Edit visibility to server canEdit === true. SelfUserDTO from login/register/me no longer includes admin/status/qrToken or raw document fields. The current UI keeps authenticated /api/events; separate /api/public/events routes are not a Guest UI implementation. Existing envelopes remain, while entity field sets are documented in Backend README. No _id/createdBy compatibility fallback is retained. Backend sensitive routes return private, no-store. Build and SSR rendering with synthetic id-only Event DTOs, canEdit true/false and the two-status form pass; no browser interaction/responsive verification is claimed. Public APIs must use safe synthetic test data only until visibility policies are implemented.

Session 04J removes the Event Delete button/handler/client helper and admin edit override. Owner edits include published/cancelled status changes; cancellation keeps the record in the list with its updated status. Deleted status options/styles are removed without a legacy-data fallback or migration. Build and SSR checks of actual form/card markup pass (two allowed status options, edit visibility, no delete button). SSR uses Vite with HTTP/WebSocket listeners disabled; no browser/interactive/responsive verification is claimed. The existing MapLibre bundle warning remains.

Preserve the separate frontend/backend deployment boundary, public build-time API origin convention, clear loading/error states, accessible labels, date conversion intent and HTTP error status propagation. Replace the monolithic screen/navigation/auth storage and map components in small stages. Remove MapLibre and map-only coordinate UI only after a working event alternative exists and backend contracts are coordinated.

Planned foundation: React/Vite TypeScript, actual routing, shared auth forms for AuthPage/AuthModal, feature folders, publication/event cards with distinct public/authenticated data, reusable layouts and avatar cropper, server cache and explicit privacy states. React Router, TanStack Query and Bootstrap grid/responsive utilities with custom UI are approved target choices, still uninstalled. Selected auth uses access JWT in memory and rotating HttpOnly refresh/server sessions to restore login after reload; Session 06 selects the same-site Strict-cookie profile and fixed product session parameters; implementation review items remain in Architecture. Posts and Events retain separate backend identities/DTOs while sharing card components. See [Architecture](../docs/ARCHITECTURE.md), [Product specification](../docs/PRODUCT_SPEC.md) and [Implementation plan](../docs/IMPLEMENTATION_PLAN.md).

Session 01 inspected source and lockfiles; no dependency installation, build, tests, application startup or backend/database requests were performed.
