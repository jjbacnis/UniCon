# UniCon backend (current Part 1)

JavaScript/CommonJS Express API backed by MongoDB/Mongoose. This document describes code present at Session 01, not the planned Part 2 API. Read [root instructions](../AGENTS.md), [Architecture](../docs/ARCHITECTURE.md) and [academic gaps](../docs/ACADEMIC_REQUIREMENTS.md) before changes.

## Structure and initialization

```text
server.js                   Loads app/config, awaits MongoDB, starts HTTP listener
config/db.js                dotenv + mongoose.connect(ATLASDB)
config/express.js           CORS, Morgan, parsers, /api router, 404/error handler
app/routers/index.js        All API routes and route protection
app/controllers/auth.js     Registration, login, JWT/admin middleware
app/controllers/users.js    User listing and self account operations
app/controllers/events.js   Event CRUD and history reads/writes
app/models/users.js         User, bcrypt password virtual and admin/status fields
app/models/events.js        Event including required map coordinates
app/models/eventHistory.js  Event/user references, action string and timestamps
test/events.test.js         Three database-free schema validation tests
```

Layer-based architecture; controllers directly call Mongoose. Importing `server.js` loads config but the `require.main` guard prevents startup/database connection; it exports the Express app. `config/express.js` can be imported directly for future API tests. Startup waits for MongoDB before listening. There is no graceful shutdown handler or validated central configuration.

## Installation and running

From `backend/`, use `npm ci`, privately create `.env` from `.env.example` if absent, and run `npm run dev`. Do not overwrite an existing environment file. `npm start` starts `node server.js`; `npm run dev` starts `nodemon server.js`; `npm test` runs `node --test`. No build, lint or typecheck script exists. Current local runtime observed: Node 22.19.0; Mongoose lockfile engine minimum is 20.19.0.

| Current variable | Behavior |
| --- | --- |
| `ATLASDB` | Required URI passed directly to Mongoose; current example is blank |
| `JWT_SECRET` | Preferred JWT signing/verification secret; current example blank |
| `SECRETKEY` | Legacy fallback accepted by code, absent from example; avoid new usage |
| `PORT` | Listener port, defaults to 3000; example uses 3000 |

No `NODE_ENV` guard, explicit database-name option, URI consistency check, secret-strength validation or CORS origin allowlist currently exists. Never display real values. The database mapping and proposed replacement variables are documented in the [root README](../README.md#database-separation) and Architecture. Do not rename `ATLASDB` before a separate migration.

## Actual API contract

Base `/api`; JSON successes generally contain `success: true`. Event reads use `events`/`event`; user routes use `data`; authentication returns `token` and `user`. Errors contain `{ success: false, message }`. Shapes are inconsistent; no formal DTO layer exists.

| Method and path | Access | Current behavior |
| --- | --- | --- |
| `GET /` (outside `/api`) | Public | API name/success |
| `GET /api/health` | Public | Static status `ok`, no DB check |
| `POST /api/auth/register` | Public | firstName, lastName, email, password; creates non-admin, 201 + token/user |
| `POST /api/auth/login` | Public | email/password; active account only, 200 + token/user |
| `GET /api/users` | JWT + admin | All users, no pagination |
| `GET /api/users/me` | JWT | Self profile; rejects missing/deleted user |
| `PATCH /api/users/me` | JWT | Allows firstName/lastName/email and optional password |
| `PUT /api/users/me` | JWT | Same partial-update implementation as PATCH |
| `DELETE /api/users/me` | JWT | Sets user status `deleted`, does not revoke existing JWT |
| `GET /api/events` | Public | Every event, no visibility/status filter or pagination |
| `GET /api/events/:id` | Public | Full serialized event; missing ID can trigger 500 before intended 404 |
| `POST /api/events` | JWT | Creates event using body, overrides createdBy from token; separate history write |
| `PATCH /api/events/:id` | JWT | Owner OR token admin; broad body assignment, separate history write |
| `DELETE /api/events/:id` | JWT + admin | Physical deletion, then separate history write; coursework conflict |
| `GET /api/events/:id/history` | JWT + admin | Unpaginated history documents; no GUI |

There is no API logout, participation, check-in, post, messaging, OTP or public DTO endpoint. Do not document planned routes as already available.

Event creation schema requires title (<=150), description (<=2000), date, createdBy and geographic lat/lng. Location text is optional (<=250). Status enum is `published`, `cancelled`, `deleted`, default `published`; createdAt/updatedAt are automatic. There is no end time, activation enforcement, attendance or capacity model. PATCH permits changing fields that should be immutable, including createdBy.

History stores eventId, userId, action and timestamps; generic action strings are not detailed diffs, and no actor-name snapshot is stored. Event and audit writes are not atomic.

## Authentication and security limitations

Passwords are synchronously hashed with bcrypt cost 12 (minimum six characters); password hash is excluded from queries by default and removed by serialization. Registration does not verify institutional email. JWT HS256 includes ID, email and admin, expires after 20 minutes; Bearer header required. Verification restricts HS256 but trusts claims without loading current account status. Admin privileges can remain stale; deleted/suspended accounts can continue protected actions until expiry. No server-side logout/session revocation, request rate limiting or OTP security exists.

Public events disclose createdBy. CORS is unrestricted. Raw error messages and auth logging can reveal account information; registration logs whole error objects. User serialization still includes internal qrToken/admin/status fields. Input validation is mostly schema-based; wrong input types can cause 500s. Ownership checks precede mass assignment, allowing an owner to alter ownership. These are findings to fix in scoped sessions, not changes made here.

## Tests and deployment

`npm test` validates coordinate presence, bounds and boundary values without database access. Do not run future integration suites against production; use a guarded isolated test database and synthetic identities. Tests were inspected, not executed in Session 01.

Proposed current-code Render configuration: root `backend`, install `npm ci`, start `npm start`, appropriate Node runtime and `PORT` supplied by hosting, private `ATLASDB` and `JWT_SECRET`, health path `/api/health`. No Render configuration file or verified live backend link exists in the inspected tree. Production CORS and database readiness need improvement before final release.

## Planned Part 2 changes

Incremental TypeScript conversion preserving behavior first; validated environment; feature modules; Zod request schemas; safe errors; ownership/account policies; public allowlist DTOs; no user Event deletion; complete lifecycle/history GUI; selected institutional OTP and rotating refresh/server sessions; onboarding/User foundation before new Event business logic; separate posts/events with optional Post.eventId and read-only Feed composition. Instructor OTP approval is not a blocking dependency; password auth stays until the planned cutover. Initial strict TypeScript migration preserves CommonJS and existing behavior; feature moves, API/business changes and Node runtime upgrade occur separately. Preserve useful startup separation, JWT algorithm restriction, bcrypt during transition and existing test intent. Audit unused uuid (code uses built-in crypto), dependency placement of nodemon, and future bcrypt removal only in the approved auth replacement. Do not remove packages now.
