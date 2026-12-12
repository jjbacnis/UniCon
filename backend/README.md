# UniCon backend (current Part 1)

CommonJS Express API backed by MongoDB/Mongoose. Sessions 02A-02E complete the initial TypeScript migration for all backend application code, retaining CommonJS output. Tests remain JavaScript and import compiled modules. Current behavior is still Part 1, not the planned Part 2 API. Read [root instructions](../AGENTS.md), [Architecture](../docs/ARCHITECTURE.md) and [academic gaps](../docs/ACADEMIC_REQUIREMENTS.md) before changes.

## Structure and initialization

```text
server.ts                   Loads app/config, awaits MongoDB, starts HTTP listener
config/db.ts                dotenv + mongoose.connect(ATLASDB)
config/environment.ts       Independent Zod parser and target guards (not wired yet)
config/express.ts           CORS, Morgan, parsers, /api router, 404/error handler
app/routers/index.ts        All API routes and route protection
app/controllers/auth.ts     Registration, login, JWT/admin middleware
app/types/auth.d.ts          Issued claims and optional Express request auth context
app/controllers/users.ts    User listing and self account operations
app/controllers/events.ts   Event CRUD and history reads/writes
app/models/users.ts         User, bcrypt password virtual and admin/status fields
app/models/events.ts        Event including required map coordinates
app/models/eventHistory.ts  Event/user references, action string and timestamps
test/events.test.js         Three database-free schema validation tests
test/startup.test.js        Three isolated compiled startup/import tests
test/db.test.js             Three mocked compiled connector tests
test/models.test.js         Ten compiled model/controller behavior regressions
test/auth.test.js           Sixteen legacy auth/middleware regressions
test/users.test.js          Eighteen User controller parity regressions
test/event-controller.test.js  Eighteen Event/history controller parity cases
test/routes.test.js         Seven real router/middleware dispatch cases
tsconfig.json               Strict TS, TS-only runtime sources, no JS interoperability
dist/                       Generated CommonJS runtime files (ignored)
```

Layer-based architecture; controllers directly call Mongoose. Importing compiled `dist/server.js` loads config but the `require.main` guard prevents startup/database connection; its direct CommonJS export remains the Express app. Compiled `dist/config/express.js` can be imported directly for future API tests. Startup waits for MongoDB before listening. There is no graceful shutdown handler or validated central configuration.

## Installation and running

From `backend/`, use `npm ci`, privately create `.env` from `.env.example` if absent, and run `npm run dev`. Do not overwrite an existing environment file. Use the following scripts; lint is not configured yet.

| Script | Current behavior |
| --- | --- |
| `npm run build` | `tsc -p tsconfig.json`, emits runtime files into dist |
| `npm run typecheck` | `tsc -p tsconfig.json --noEmit` |
| `npm start` | `node dist/server.js`; run build first |
| `npm run dev` | nodemon watches server.ts/config/app (ts/js), runs build then start |
| `npm test` | pretest builds, then `node --test` runs 89 database-free tests |

Production-style local startup: `npm run build` followed by `npm start`. Keep the working directory at backend/; .env is not copied into dist. Development builds require development dependencies installed. Current local runtime observed: Node 22.19.0; Mongoose lockfile engine minimum is 20.19.0.

| Current variable | Behavior |
| --- | --- |
| `ATLASDB` | Required URI passed directly to Mongoose; current example is blank |
| `JWT_SECRET` | Preferred JWT signing/verification secret; current example blank |
| `SECRETKEY` | Legacy fallback accepted by code, absent from example; avoid new usage |
| `PORT` | Listener port, defaults to 3000; example uses 3000 |

No `NODE_ENV` guard, explicit database-name option, URI consistency check, secret-strength validation or CORS origin allowlist currently exists. Never display real values. The database mapping and proposed replacement variables are documented in the [root README](../README.md#database-separation) and Architecture. Do not rename `ATLASDB` before a separate migration.

### P2 configuration transition

Session 03A adds pure parseEnvironment(variables) in config/environment.ts and 11 database-free tests. Startup does not use it yet; the variables above remain the current runtime contract. New runtime dependencies: Zod and mongodb-connection-string-url (already transitive through MongoDB, now declared directly). Existing dependency versions and scripts are unchanged.

The parser requires NODE_ENV (development/test/production), MONGODB_URI, MONGODB_DATABASE_NAME and JWT_SECRET. PORT is an integer string from 1 to 65535, defaulting to 3000 only when absent. JWT_SECRET requires at least 32 UTF-8 bytes. Provision cryptographically random secrets independently per environment, for example using Node crypto.randomBytes(32).toString('base64url'), saving the result privately without exposing it in logs or Git. Length validation cannot establish randomness or cross-environment uniqueness.

Both mongodb:// and mongodb+srv:// are supported, including seed lists and encoded database names. Target mapping: development -> unicon_dev, test -> unicon_test, production -> unicon. A URI database path, if present, must match MONGODB_DATABASE_NAME; authSource is separate. Errors omit raw input, URI and secret. Never log the returned frozen config.

Session 03B will supply validated config to startup, connector and auth; use explicit dbName; update examples and remove ATLASDB and SECRETKEY completely without fallbacks. The new parser already has no legacy fallbacks. Express app imports must work without valid config, a real .env or any database connection. Actual .env files/examples and runtime consumers remain untouched in 03A. Readiness/shutdown can be reviewed separately.

03A verification: backend typecheck and build pass; all 89 database-free tests pass; frontend production build passes with its existing large-chunk warning. App import is tested with empty configuration and stubbed dotenv/connection. No actual database connection, runtime startup smoke or browser review was performed in this parser-only session. Existing lockfile package entries/versions are unchanged; only Zod was newly installed.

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

`npm test` validates connector missing-URI rejection, awaited success/Mongoose return and error identity/message propagation, plus coordinate presence/bounds and compiled app/server import/export, database-before-listen ordering and startup failure exit. The three startup cases isolate mocks in child processes, disable real dotenv loading and stub connections/listeners. No database connection or writes occur in these tests. Do not run future integration suites against production; use a guarded isolated test database and synthetic identities. Session 01 only inspected tests; Session 02A ran all six tests successfully, plus typecheck and backend/frontend builds. Development-only runtime smoke checks verified npm start, npm run dev/restart, root/health/401/404 responses and the frontend Vite proxy. Automatic collection/index creation was disabled through a temporary preload outside the repository; no data mutation requests were sent. These runtime checks are not part of npm test, and no production database or browser visual review was used.

Session 02B additionally passed typecheck/build/all nine tests, frontend build and development-only backend/frontend startup/proxy checks. Existing services on ports 3000/5173 were preserved; temporary external configuration used 3100/5174 for the smoke check. Automatic MongoDB collection/index creation was disabled; no mutation requests were sent. The connector still loads dotenv at module import, requires ATLASDB, returns the Mongoose instance, logs the existing success/error messages and rethrows failures; caught values are narrowed without unchecked casts. No dependencies, compiler configuration, environment files, models or API contracts changed.

Proposed current-code Render configuration: root `backend`, build `npm ci && npm run build` with development dependencies available for compilation, start `npm start`, appropriate Node runtime and `PORT` supplied by hosting, private `ATLASDB` and `JWT_SECRET`, health path `/api/health`. No Render configuration file or verified live backend link exists in the inspected tree. Production CORS and database readiness need improvement before final release.

## TypeScript transition (Sessions 02A-02E)

TypeScript 5.9.3, strict checking, ES2022 target and Node16 module/resolution settings retain CommonJS output because package type remains commonjs. import-equals/export-equals preserve direct require/module.exports behavior. The temporary allowJs/checkJs false setup used during migration has been removed: allowJs is now false and compiler includes only server.ts/config/**/*.ts/app/**/*.ts. No application JavaScript sources remain. Tests remain JavaScript outside the compiler input. skipLibCheck skips dependency declaration checking, not migrated TS source checks. Tests and node_modules are excluded from emit; dist must not be a nodemon watch source. Reuse existing nodemon; no TS runtime loader was added.

All application modules (server/config/models/controllers/router) are migrated; app/types/auth.d.ts provides type-only context. Their headers use owner-provided Student ID; remaining team headers are still incomplete. Existing schema definitions, endpoint behavior/permissions, ATLASDB/JWT behavior and all runtime dependency versions are unchanged. Runtime upgrade, ESM, directory refactoring, validation/security fixes and API changes stay separate.

### Model migration (Session 02C)

User explicitly separates persisted fields, instance methods and virtuals through Mongoose Schema/Model generics. Event and EventHistory infer raw field/ObjectId/timestamp types from unchanged schemas; hydrated documents remain distinct (for example `ReturnType<typeof User.hydrate>`), and raw data can be obtained with `InferSchemaType<typeof User.schema>`. JSON transforms keep the same deletions; their parameter annotations describe only the fields being removed, not a public DTO or a guarantee about the entire serialized response. password remains a setter-only virtual; projected queries may omit fields such as hashed_password, which sign-in explicitly selects.

Compiler includes now cover app/**/*.ts. Tests import compiled models from dist. Ten added regressions cover bcrypt cost/authentication, password validation/hash exclusion, virtuals/defaults, User save hook, Event/history validation and timestamps using mocked insertions, and the unchanged JavaScript sign-in controller consuming the compiled User model. No tests connect to MongoDB; unique index declarations were preserved, but database uniqueness enforcement was not integration-tested.

Session 02C passed backend typecheck/build/all nineteen tests and frontend build. A separate local comparison confirmed model/collection names, schema options, paths and index declarations match the pre-migration HEAD; a temporary compile-time check confirmed User raw/document separation and ObjectId/Date/method types. Development-only backend/frontend startup and proxy checks passed with automatic collection/index creation disabled and no mutation requests. No browser visual review or production access was performed. The existing MapLibre bundle-size warning remains.

### Authentication migration (Session 02D.1)

Auth keeps its four direct CommonJS exports: signin, register, validateToken and requireAdmin. Expected request bodies, successful response/user document, issued claims and local HTTP error metadata are typed. `@types/jsonwebtoken` is the only added development dependency; no runtime library or compiler configuration changed. All endpoints, password behavior, 20-minute HS256 JWT, JWT_SECRET/SECRETKEY fallback, error messages/statuses, logging and serialized user responses retain existing behavior.

AuthClaims describes tokens issued by this app. Optional Express Request.auth deliberately uses AuthContext: a decoded string or object with unknown application claim values. jwt.verify validates signature/expiry/algorithm but does not validate id/email/admin shape. No unchecked assertion upgrades it to AuthClaims. The string guard in requireAdmin makes the legacy denial explicit, and truthy admin values retain their existing behavior; current account/session status is still not rechecked. Strong claims/request validation and authorization hardening belong to P3/P5, not this mechanical migration. Future typed controllers must narrow context values instead of assuming authentication has proved their shape.

Sixteen new tests use synthetic secrets/users, stub dotenv/persistence and cover registration/sign-in, duplicate/missing credentials, lookup errors, HS256 claims/expiry, secret fallback, malformed/expired/wrong-signature/wrong-algorithm tokens, admin access and the legacy acceptance of signed string/incomplete payloads. All thirty-five tests, backend typecheck/build and frontend build pass. The sixteen-test auth suite also passes against the pre-migration HEAD controller loaded temporarily outside the repo; a one-off type check verifies optional/unknown context and Express handler compatibility. Development backend/frontend HTTP/proxy startup passed without database writes or automatic collection/index creation; no browser visual review. The subsequent 02D.2 migration is recorded below; 02E Event/history/router remains planned.

### User controller migration (Session 02D.2)

users.ts retains usersList/me/updateMe/softDeleteMe as direct CommonJS exports. Types cover hydrated User response data, expected profile-update body, editable-field allowlist and local HTTP error metadata. No compiler/dependency/auth-context changes were required. currentUserId narrows the legacy context without an AuthClaims assertion: string payloads yield undefined IDs, object IDs remain unknown and are passed unchanged to Mongoose; a missing context keeps the prior TypeError instead of silently querying another account. Route-level authentication/admin checks remain in the unchanged router.

Preserved: list and self-profile response shapes/messages, missing/deleted self-profile 404, current suspended-account behavior, firstName/lastName/email-only updates, query options, optional password save before the separate profile update and soft deletion through status/time only. The two-step password/profile operation is still not atomic, and existing token/account/privacy restrictions have not been strengthened in this mechanical migration.

Eighteen tests mock all database operations and cover listing/serialization, owned context ID, missing/deleted/suspended users, ignored update fields, empty/null/falsy inputs, password hashing/order/failure, soft delete, raw database error propagation and legacy context edge cases. All 53 backend tests/typecheck/build and frontend build pass; the eighteen-test suite also passes against HEAD's original users.js controller loaded outside the repo. A temporary tsc check confirms Express handler compatibility and unchanged optional/unknown auth context. Development-only startup/proxy passed with automatic collection/index creation disabled and no mutation requests. Browser visual behavior remains unverified. The subsequent 02E completion is recorded below.

### Event/router migration and P1 completion (Session 02E)

Event/history handlers and router now use TypeScript and direct CommonJS exports. Handler types describe expected params/body and the existing success/error response variants, not new DTO filtering or runtime request validation. Legacy raw creation/history input remains Record<string, unknown> at the Mongoose casting boundary, so unvalidated decoded actor IDs are not asserted to be valid ObjectIds. Application claim validation remains future work.

Paths, methods, middleware order, owner/admin checks, broad Event update assignment, physical admin deletion, raw public serialization and separate audit writes retain existing behavior. Missing Event details still forward the old null-title TypeError (500 through existing error middleware); strict null handling makes this explicit instead of silently changing it to 404. These are known P3/P8 fixes, not desired Part 2 behavior. Parity tests must change alongside each approved fix rather than be treated as permanent requirements.

Added eighteen mocked Event-controller tests and seven socket-free real router dispatch tests. All 78 tests pass after typecheck and a build from an absent dist; the old generated output was preserved outside the repository. Clean output contains exactly ten runtime JS files, with no stale JS, tests or .env copied. The new suites also pass against HEAD's former controller/router. Backend/frontend development startup and proxy pass with no mutation endpoints/automatic MongoDB collection or index creation. Frontend build passes with its existing bundle-size warning; no browser visual review.

P1 application migration is complete; frontend migration and test-source typing are separate work. Next: P2 environment configuration/database safety. No dependencies, scripts, Node runtime, schemas, auth/User modules, actual environment files or frontend configuration changed in 02E.

## Planned Part 2 changes

Incremental TypeScript conversion preserving behavior first; validated environment; feature modules; Zod request schemas; safe errors; ownership/account policies; public allowlist DTOs; no user Event deletion; complete lifecycle/history GUI; selected institutional OTP and rotating refresh/server sessions; onboarding/User foundation before new Event business logic; separate posts/events with optional Post.eventId and read-only Feed composition. Instructor OTP approval is not a blocking dependency; password auth stays until the planned cutover. Initial strict TypeScript migration preserves CommonJS and existing behavior; feature moves, API/business changes and Node runtime upgrade occur separately. Preserve useful startup separation, JWT algorithm restriction, bcrypt during transition and existing test intent. Audit unused uuid (code uses built-in crypto), dependency placement of nodemon, and future bcrypt removal only in the approved auth replacement. Do not remove packages now.
