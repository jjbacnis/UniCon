# UniCon implementation plan

Status: Session 06 planning, December 12, 2026. P4 remote acceptance is complete at b78c09101816cab5a101f8734df5e3c4cec4042d. P5 foundations through 06E.1 are implemented unmounted, with per-iteration authorization/evidence below; this document does not automatically authorize subsequent work. Session 01B changed documentation only; Sessions 02A-02E now complete P1 initial backend application TS migration; milestone scopes and evidence are recorded below. Phase scopes describe future work, not permission to install dependencies, change branches, commit, push or deploy automatically. Each coding session has a bounded review surface, acceptance checks and an independent proposed commit.

References: [Product](PRODUCT_SPEC.md), [Architecture](ARCHITECTURE.md), [Academic matrix](ACADEMIC_REQUIREMENTS.md), [AGENTS](../AGENTS.md). G1-G7/T1-T3 refer to rubric categories. Priority labels are **Critical**, **Core**, **Secondary**; P0-P14 are phase IDs, not priority levels. Actual deadline/team capacity remain unknown, so no calendar estimates are promised.

## Delivery order and gates

Authentication and User foundation precede **new** Event business logic. This supersedes Session 01's password-first Event vertical-slice sequence. P5 removes password backend authentication at one reviewed backend cutover. The owner explicitly permits legacy frontend authentication to stop working until P7; backend startup/tests and frontend builds must continue to pass. No temporary frontend, compatibility layer or authentication bypass is allowed. This intermediate state is not ready for public production or academic submission. OTP instructor approval is not a blocking dependency. External-code interpretation and source-header requirements remain academic caveats, not invented OTP approval requirements.

P1 is mechanical TS conversion; P2 configuration; P3 structural/business boundary improvements. Do not combine these with ESM/API/runtime migration. Tests accompany each changed feature from P1 onward; P4 expands and automates infrastructure rather than postponing testing until then. P7 starts frontend foundations/auth before Events/Posts/messaging backend completion. Basic responsive layout starts there. P8 includes Event GUI sessions as backend contracts become ready; P9 closes the early end-to-end academic gate. Social breadth, Messaging and Notifications cannot displace this gate.

| Phase | Major scope | Main prerequisites |
| --- | --- | --- |
| P0 | Documentation and architecture decisions | Repository, PDFs, design and owner review |
| P1 | Incremental backend TypeScript, CommonJS parity | P0; retain current runtime initially |
| P2 | Central environment and database safety | P1 |
| P3 | Feature modules, validation, auth baseline, errors | P2 |
| P4 | Testing infrastructure, ESLint, Prettier and CI | P3; existing feature tests already present |
| P5 | Institutions, identity, OTP/email/rate limiting, restricted JWT/refresh sessions and backend management | Completed P4; reviewed D01-D18 mechanisms/configuration |
| P6 | Setup Profile, completion/profile/Education APIs and same-Session full-scope transition | P5 identity and restricted sessions |
| P7 | Frontend TS, routing/layouts and shared auth UI | P5-P6 for live integration; non-API shell tasks may begin after P4 |
| P8 | Independent Events and Event History, incremental GUI | P5-P7; Event/status/history contract review |
| P9 | Participation, Guest API and integrated academic workflow | P8; P7 frontend foundation |
| P10 | Social connections, blocking and privacy | P6-P9; reviewed privacy/block semantics |
| P11 | Posts, walls, shared interactions, Feed/discovery | P8-P10; Feed/interaction decisions |
| P12 | Messaging (time permitting) | P10, P7; P11 only for related links/UI, not a hard domain dependency |
| P13 | Sessions UI, Security in-app notifications and settings (time permitting) | P5 backend/event boundary, P7 UI, relevant P5-P11 operations and P10 policies; P12 not required |
| P14 | Remote loads, production/security acceptance, tuning, cloud and coursework | P9 minimum, selected P10-P13 scope |

```mermaid
flowchart TD
  P0[P0 Documentation] --> P1[P1 Backend TS parity]
  P1 --> P2[P2 Environment and DB safety]
  P2 --> P3[P3 Modules validation policies errors]
  P3 --> P4[P4 Tests lint format CI]
  P4 --> P5[P5 Institutions OTP sessions]
  P5 --> P6[P6 Onboarding and User foundation]
  P6 --> P7[P7 Frontend TS layouts auth]
  P7 --> P8[P8 Events and history plus GUI]
  P8 --> P9[P9 Participation guest and academic gate]
  P9 --> P10[P10 Social blocking privacy]
  P10 --> P11[P11 Posts walls interactions Feed]
  P10 --> P12[P12 Messaging optional]
  P10 --> P13[P13 Notifications settings optional]
  P11 --> P13
  P9 --> P14[P14 Integration responsive deployment submission]
  P11 --> P14
  P12 -.-> P14
  P13 -.-> P14
```

Dashed edges are selected optional scope, not mandatory release dependencies. P14 can close the academic release from P9 if social scope is deliberately reduced. Delivery order does not authorize parallel agents. Early P7 shell preparation may be moved before P6 completion without introducing new Event logic on old user models.

Release gates:

1. **Identity foundation (P7):** supported email -> OTP -> institution -> minimal onboarding -> session; reload restores valid session, logout revokes; both apps run. Password backend flow retires in P5; P7 removes localStorage token/user state and completes frontend authentication. The temporary exception ends at the P7 integrated gate.
2. **Academic Event slice (P9):** new authenticated user creates Event, guest sees permitted list/details, owner edits/cancels with status indicators, authorized user reads complete history GUI; persistence/participation and negative access checks verified. No Posts/Feed/social graph dependency for this journey.
3. **Core social expansion (P11):** follow/block/privacy, regular Posts and approved combined Feed; only after safe policy implementation. If schedule is tight, reduce this scope before compromising academic functionality.
4. **Submission (P14):** both applications live/runnable, responsive framework, documentation, Git evidence, separate ZIPs and links. Secondary features never block submission readiness.

## P0 - Documentation and architecture planning

- Objective / priority: establish trustworthy requirements and record approved decisions; **Critical**.
- Scope: original source/design/PDF analysis, Session 01B corrections and eight requested documents. Out of scope: code/config/dependencies/data changes.
- Dependencies: owner's current requirements and review. Expected changes: READMEs, AGENTS, Product/Academic/Architecture/Plan only.
- Acceptance: separate current/target behavior, selected posts/events architecture and auth/session direction consistent; open decisions explicit; exact next session scope.
- Verification: links, decision/phase cross-references, Git diff/check/status and non-document baseline hashes; no application/DB/email operations.
- Risks: stale discriminator/OTP approval statements, personal mockup data, incomplete team IDs/unknown deadline.
- Academic: all rubric categories mapped, without claiming application compliance.
- Sessions/commits: Session 01 foundation (already committed); Session 01B decision update. Proposed commit: `docs: record approved architecture and auth-first implementation plan`.

## P1 - Backend TypeScript migration with behavior parity (completed through 02E)

- Objective / priority: strict typed build foundation while preserving current CommonJS behavior; **Critical**.
- Scope: compiler/scripts/types, temporary allowJs interoperability, then bounded existing-file conversion. No feature-folder moves, ESM, Node upgrade, API/schema redesign, OTP or business fixes in mechanical migration commits.
- Dependencies: P0; CommonJS behavior is approved. Keep existing Node runtime initially; Node 24 LTS validation/pinning is a separate later scope. Use owner-provided `301468504 - Vadim Iskakov` in required touched-file headers for now; obtain remaining team IDs before final submission, never invent them.
- Expected changes: compiler config, development dependencies/lockfile, migrated TS files at existing locations, tests/docs; JS emit copied into dist for unmigrated modules.
- Acceptance: app/server exports/start guard, dotenv/ATLASDB loading order, response shapes, auth/models and default port preserved; strict checking for migrated TS; build artifact has complete runtime imports; no DB on app import.
- Tests: existing database-free model tests plus meaningful startup/export regression; backend typecheck/build, frontend build and safe startup smoke of both apps when authorized. Record unrun checks truthfully.
- Risks: strict Mongoose/Express types, CommonJS interop, duplicate/stale JS output, rootDir/output paths, hidden runtime changes. Do not use any/casts to disguise missing types.
- Academic: G7, T1-T2, both-app run gate.
- Small sessions / proposed commits: **02A** tooling/app/server only (`refactor(backend): add TypeScript startup and build foundation`); **02B** database configuration module conversion without environment redesign; **02C** models with parity; **02D.1** authentication controller and request context; **02D.2** User controller; **02E** Event/history/router/tests. Split further if necessary; each must remain runnable and avoid directory refactoring.

## P2 - Centralized environment and database safety

- Objective / priority: reject unsafe/mismatched config before connection; **Critical**.
- Scope: Zod config, NODE_ENV mapping, URI/dbName split, redacted startup errors, readiness and graceful shutdown in separate sessions. Out of scope: schema/data migration and feature creation.
- Dependencies: P1 and owner-reviewed environment transition. Expected changes: typed config/database modules, examples/docs and guard tests; intentional ATLASDB replacement only here.
- Acceptance: development -> unicon_dev, test -> unicon_test, production -> unicon; URI database/name conflicts rejected; explicit dbName; no business process.env reads after migration; secrets not logged. Separate-secret provisioning documented without pretending one parser can compare environments.
- Tests: pure invalid/missing/URI encoding/name mismatch cases, connector spy proving failure before connect, controlled shutdown/readiness; both builds. Any actual safe-development connection needs task authorization.
- Risks: authSource versus target DB, URI decoding, old env contract, credential privilege assumptions. Database grants are independent defense; config does not prove them.
- Academic: G7, T1, T3.
- Small sessions / commits: **03A** independent environment parser/guards (`feat(config): validate environment and database targets`); **03B** startup/connector/auth integration, examples and complete legacy-variable removal. These are the two main P2 stages. Readiness/shutdown may be a separately reviewed follow-up; Node 24 compatibility remains separate.
- **03A implemented:** pure parseEnvironment(variables), no process.env/dotenv/network access; required NODE_ENV (no default), PORT integer 1..65535 with absent-only default 3000, JWT_SECRET minimum 32 UTF-8 bytes, both MongoDB URI schemes, environment/name/path checks and safe errors. Zod plus a direct dependency on MongoDB's existing connection-string parser; 11 new database-free cases. Startup integration followed in 03B.
- **03B implemented:** dotenv and parse run only at explicit startup; app/router/auth factories receive a narrow JWT setting, connector receives URI/dbName. Imports and synthetic app construction need no real config or connection. ATLASDB/SECRETKEY support is completely removed without fallbacks. The example, private local environment, docs and regression tests are migrated; existing sufficiently long local JWT secret retained. Nine startup and three connector cases cover fail-closed initialization/redaction; all 95 database-free cases pass. No OTP, schema, dependency, runtime or API-contract changes. Readiness/shutdown and CORS remain separate reviewed work.

## P3 - Backend feature architecture, validation and authorization baseline

- Objective / priority: clear module boundaries and safe request handling before new auth/domain work; **Critical**.
- Scope: extract one existing feature at a time into approved modules; thin controllers/services; Zod body/query/params schemas, explicit update allowlists, reusable active-account/ownership checks and safe centralized errors/logs. Out of scope: new Event lifecycle/Post schemas, ESM and social graph.
- Dependencies: P2; old auth remains during transition. Expected changes: feature folders/policies/middleware/service boundaries, validation/error contracts coordinated with current client when changed, regression tests and docs.
- Acceptance: immutable ownership, owner-only edit/no user Event physical deletion as separately reviewed legacy fixes; missing Event 404 bug addressed; inactive accounts denied; controlled errors; no placeholder privacy allows. Refactor parity and behavior changes are different commits.
- Tests: API/validation/authorization and error/log-redaction tests alongside changes; safe DB only where persistence must be proven; both apps/builds. Do not wait for P4 to write tests.
- Risks: changing responses unnoticed, formatter-wide churn, old frontend delete controls, account status semantics. Any no-delete UI change coordinated without starting new Event domain redesign.
- Academic: G1, G4-G7, T1-T2.
- Small sessions / commits: 04A source-root move, 04B authentication, 04C User, 04D Event/history, 04E safe errors/logging, 04F password-auth validation, 04G User validation, 04H Event validation, 04I JWT claims/current-account policies, 04J Event fixes and 04K DTO/public-authenticated boundaries are implemented below. The scoped P3 acceptance review follows 04K. Keep each independently reviewed and do not merge validation with business/access changes.

### Session 04A - Backend source root (implemented)

Owner-approved adjustment: begin P3 with a mechanical source-root move before feature extraction. Move server.ts, config/ and app/ into backend/src/ without changing their contents. Set TypeScript rootDir to src and include src/**/*.ts, retain dist output and dist/server.js entry point, and watch src for TypeScript changes in nodemon. Environment files remain at the package root; existing test imports remain unchanged. No service extraction, validation/authorization/error fixes, model/API changes, dependencies, ESM or runtime upgrade belong to this iteration. Subsequent P3 feature extraction is separate work.

Verification: typecheck, build from an absent dist and all 95 database-free tests pass; frontend production build passes with its existing chunk warning. All twelve moved source files and all eleven emitted runtime files match their pre-move contents. Existing import/startup tests pass. npm run dev initial build/start and one source-watch rebuild/restart pass outside the filesystem sandbox with synthetic configuration and mocked MongoDB/HTTP; no real database connection, live HTTP/proxy or browser check. Previous generated output is preserved outside the repository. No commit or push performed.

Proposed commit: `refactor(backend): move application sources into src`.

### Session 04B - Legacy authentication module (implemented)

Extract the existing password API into src/modules/auth/auth.routes.ts, auth.controller.ts and auth.service.ts. The service receives explicit JWT settings and performs User/password/JWT operations without Express objects; the controller receives the service and preserves HTTP responses plus legacy logging/error mapping. Move token verification to src/middleware/authenticate.ts and the admin gate to require-admin.ts. The root router mounts /auth and reuses middleware for protected User/Event routes. Remove the old auth controller and update compiled test imports; no compatibility shim remains in application code.

Preserved: routes, response shapes/messages/statuses, middleware order, active-email lookup, forced non-admin registration, hashing, HS256/20-minute tokens, unvalidated req.auth and truthy-admin behavior. Runtime validation, active-account rechecks, safe errors/logging, DTOs and OTP/session work remain later tasks. No dependencies, scripts, compiler options, model schemas, environment files or frontend sources changed.

Verification: backend typecheck, build from an absent dist, all 102 database-free tests and frontend build pass (existing bundle warning). Seven new tests cover controller/service boundaries and successful mounted login/register. The sixteen existing auth cases also pass against the pre-extraction HEAD controller via a temporary external adapter. Existing isolated startup/import cases pass; clean output has fifteen runtime JS files and no stale auth controller/test/env copies. No real DB, live HTTP/proxy, browser or nodemon-watch check in this iteration. No commit or push performed.

Proposed commit: `refactor(auth): isolate legacy authentication module`. Next scoped iteration: User module extraction with behavior parity, to be reviewed separately.

### Session 04C - User module boundaries (implemented)

Move the User model into src/modules/users/users.model.ts and split existing account operations into users.service.ts, users.controller.ts and users.routes.ts. The controller receives the stateless service, narrows legacy req.auth and handles HTTP responses/errors/logging. The service receives an unknown actor ID and profile input, directly uses Mongoose, and has no Express/Auth dependency. The root router mounts /users with the existing token middleware passed to its route factory; token/admin gates remain route-specific. Auth and tests import the moved User model. Remove old User model/controller sources without compatibility shims.

Preserved: model name Users, collection users, schema/indexes/hooks/virtuals/hashing; API messages/envelopes; listing admin restriction; self actor selection; partial PATCH/PUT and update allowlist; separate password/profile writes; deleted/suspended account behavior; status-only soft deletion; raw errors and listing-error logging. No request validation, account-state hardening, DTO, atomic update or account-facts helper is introduced. Scripts/dependencies/compiler options/env/frontend remain unchanged.

Verification: typecheck, build from an absent dist and all 112 database-free tests pass; frontend build passes with the existing chunk warning. Ten new cases cover controller/service boundaries and mounted self routes, alongside existing guest/admin tests. All eighteen User regressions pass against the pre-extraction HEAD controller through an external adapter. User model source differs only in its filename header; clean output has seventeen runtime files with no stale User modules/test/env copies. Isolated startup/import tests pass. No real DB, live HTTP/proxy, browser or nodemon-watch check in this iteration. No commit or push performed.

Proposed commit: `refactor(users): extract account module boundaries`. Event/history module extraction is the next separately reviewed structural step.

### Session 04D - Event and Event History boundaries (implemented)

Move Event and EventHistory models into src/modules/events/events.model.ts and src/modules/event-history/event-history.model.ts. Extract Event routes/controller/service and a narrow append/read history service; no separate history controller/router is needed for the nested Event endpoint. The Event service owns operations and sequential history calls without HTTP objects. Its typed update outcomes preserve existing direct 404/403 responses through controller mapping. Optional actor context keeps unknown id/admin values; string payloads map to empty context and absent-context access retains its operation timing. History accepts explicit Event/actor/action metadata and never imports Event commands. The root router mounts /events with existing public/token/admin boundaries.

Preserved: model names/collections/schemas/references/indexes/timestamps/serialization; missing-detail TypeError; owner/admin update and broad assignment; physical admin deletion; admin-only history; raw errors/logging; independent Event/history writes. No lifecycle/schema redesign, transactions, validation/policies/DTOs or dependencies are introduced. Old controller/model paths are removed and test imports updated. App construction, startup config/guards, auth/User modules, middleware, scripts and frontend remain unchanged.

Verification: typecheck, build from an absent dist and all 126 database-free tests pass; frontend build passes with the existing bundle warning. Fourteen new cases cover controller/service/audit boundaries and mounted Event PATCH/DELETE. All eighteen existing Event cases also pass against the pre-extraction HEAD controller via an external adapter. Both model sources match except filename headers. Clean output has twenty runtime files, no stale layer controllers/models/test/env copies. Isolated startup/import checks pass; no real DB, live HTTP/proxy, browser or nodemon-watch check. No commit or push performed.

Proposed commit: `refactor(events): isolate event and audit services`. Safe centralized errors/logging are the next separately reviewed P3 step.

### Session 04E - Safe centralized errors and request logging (implemented)

Add a fixed ApplicationError catalog, actual-instance persistence-error classification, a parser-only boundary and final error handler. Preserve the current success:false/message envelope; known auth/User errors retain statuses/messages. Unknown/spoofed metadata becomes safe 500; actual Mongoose validation/cast becomes 400, MongoServerError 11000 becomes 409. Parser categories become safe 400/413/415 at the parser boundary. Wrap non-Error controller rejections so falsy values and Express route-control strings cannot bypass the error handler. No raw errors/stack/cause are written to responses/logs.

Remove Morgan middleware and per-controller account/content/error logs, retaining dependencies for P4 cleanup. Generate crypto.randomUUID on the server and return X-Request-ID. Context/logger precede CORS/parsers/routes. Emit one allowlisted JSON request record with monotonic hrtime.bigint duration, completed/aborted outcome, committed status (or null before headers), request ID, method and optional controlled errorCode. Finish/close/aborted share one guard and clean up listeners. After headersSent/abort/destruction, close without a second response or Express default stack logging. Late errors after finish do not amend or duplicate the emitted record.

Verification: typecheck, build from an absent dist and 142 database-free tests pass; frontend build passes with its existing bundle warning. Sixteen new HTTP/privacy/lifecycle cases use real Express/parser behavior over in-memory HTTP streams and mocked lifecycle events; no network listener or real DB is used. Regression expectations for duplicate-error mutation and controller logging are updated. Output contains twenty-four runtime files, no test/env copies. No live proxy/browser or watch verification. Models, routes, request validation, authorization decisions, DTOs, lifecycle, startup/env and dependencies/frontend remain unchanged. No commit/push or automatic continuation.

Proposed commit: `fix(api): centralize safe errors and request logging`.

### Session 04F - Auth request schemas and parsed input (implemented)

Add src/middleware/validate-request.ts and src/modules/auth/auth.validation.ts using the installed Zod. Parse body/params/query into typed res.locals.validated without modifying raw sources. Controllers consume parsed locals only and fail with INTERNAL_ERROR if validation is missing. Service input types derive from parsed schema outputs; defensive credential checks and forced non-admin registration remain.

Strict login/register allowlists reject unknown body fields and nonempty params/query. Email is trimmed/lowercased and checked for syntax without institution/domain or dot/plus rules. Registration password is a string with minimum length six; login password is a nonempty string without the registration minimum. Passwords are never trimmed/coerced. Names remain optional strings; login accepts the current frontend's name fields and removes them from service input. Invalid requests return safe 400 INVALID_INPUT before services/persistence; raw Zod inputs/issues/causes are discarded. Missing-credential HTTP errors now use the generic validation message, while direct service checks retain CREDENTIALS_REQUIRED. Success envelopes are unchanged.

Verification: typecheck, build from an absent dist and 155 database-free tests pass; frontend build passes with the existing chunk warning. Thirteen added cases cover schemas, typed parsed-data flow, service non-admin defense and in-memory HTTP validation/frontend compatibility; invalid requests cause no User lookup/save calls. Validation data does not leak into errors/logs. Clean output has twenty-six runtime files without tests/env. Existing regressions are updated for intentional validation changes. No real DB, network listener, live proxy/browser or watch check. No JWT/account/authorization, User/Event validation, DTO/schema/lifecycle, environment, dependency or frontend changes. No commit/push or automatic continuation.

Proposed commit: `feat(auth): validate legacy authentication requests`.

### Session 04G - User request schemas and parsed input (implemented)

Reuse validateRequest for all existing User routes after their current authentication/admin gates. List, self-read and soft-delete share a schema accepting body undefined or a strict empty object; PATCH and legacy-partial PUT share a strict schema for optional string names, normalized valid email and exact minimum-six password. Every schema rejects nonempty params/query and unknown/internal body fields. Invalid input returns safe INVALID_INPUT before service/database operations.

The update controller consumes parsed locals only and fails closed on missing validation. Its service type derives from schema output, while the service retains its defensive update allowlist and actor-scoped operations. Preserve empty update, partial PUT, email mutation, separate non-atomic password/profile writes, soft deletion, suspended/deleted behavior and existing success envelopes. Claims/account policies, DTOs, model changes, OTP, Event validation and frontend work remain out of scope.

Verification: typecheck, build from an absent output directory and all 165 database-free tests pass; frontend build passes with the existing chunk warning. Ten added cases cover schema/request-source boundaries, parsed-controller flow, access ordering, persistence short-circuiting, normalization, password bytes and safe logs. Clean output has twenty-seven runtime files without tests/env. No database, network listener, live proxy/browser or watch check. Proposed commit: `feat(users): validate legacy account requests`.

### Session 04H - Event request schemas and parsed input (implemented)

Reuse validateRequest across every existing Event route. List/detail/delete/history accept an absent or strict empty body; query is empty; routes with `:id` require an exact 24-character hexadecimal ObjectId string. Create/update use strict field allowlists with trimmed title/description/location bounds, a timezone-bearing ISO datetime, numeric coordinate bounds and the existing status enum. Create requires title, description, date, lat and lng; PATCH stays partial and permits an empty operation. Ownership, identifiers, timestamps, version and unknown fields are rejected.

Controllers consume parsed locals only and fail closed when validation is missing. Service inputs derive from schema outputs and pass through a separate writable-field allowlist; createdBy remains actor-derived. Preserve access-gate ordering, public reads, response envelopes, empty PATCH, status values, missing-detail 500, admin override/delete and sequential non-atomic audit behavior. Claims/current-account policy, Event behavior changes, DTOs, model/data migration, dependencies and frontend changes remain out of scope.

Verification: backend typecheck/build and all 176 database-free tests pass; frontend build passes with the existing chunk warning. Eleven added cases cover schema/source/ID/text/date/coordinate boundaries, frontend payload compatibility, parsed-only controller flow, fail-closed wiring, invalid-write persistence short-circuiting and the service allowlist. Generated output has twenty-eight runtime files. No database, network listener, live proxy/browser or watch check. Proposed commit: `feat(events): validate legacy event requests`.

### Session 04I - JWT claims, current account and authorization policies (implemented)

After HS256 signature/expiry verification, validate JWT id/email/admin and required finite integer iat/exp with exp > iat through Zod without coercion. Correct current login/register tokens remain compatible; malformed/string/incomplete claims fail as safe 401 INVALID_TOKEN before account lookup. Verified JWT snapshots live in req.auth and are separate from req.actor, whose id/email/boolean admin come from current DB account facts.

Users exposes a narrow getAccountFacts operation with inclusive _id/email/status/admin projection and lean(), excluding password/qrToken/profile fields and hydration defaults/casting. Authentication loads facts once and invokes pure shared policies. Missing/deleted accounts return 401; suspended/unknown states or malformed stored admin return 403. Role gates reuse the actor without an additional lookup. Mongo failures propagate outside the JWT catch. Controllers use the actor, services receive typed IDs/context, and Event updates retain owner-or-admin with strict boolean admin. Missing actor context is INTERNAL_ERROR.

Verification: backend typecheck, normal build, isolated clean-output build with 30 matching runtime files, all 190 database-free tests and frontend build pass (existing chunk warning). Fourteen added tests cover claims/NumericDates, verification and persistence short-circuiting, exact projection/lean, role grants/revocations, email changes, every protected route's inactive-account denial, owner/admin behavior, safe HTTP errors/logging and lookup counts/failures. Import/startup tests retain mocked DB/listener effects; no real DB, network listener, browser/proxy or watch check. Account state is checked per request, not atomically with subsequent writes. Session architecture/OTP/refresh/revocation remain P5, non-atomic legacy password/profile writes remain an accepted limitation until replacement, and Event behavior/DTO boundaries remain 04J/04K. Proposed commit: `feat(auth): validate claims and enforce current account policies`.

### Session 04J - Event behavior fixes (implemented)

Enforce owner-only Event editing in a shared policy called from the service; admin cannot edit foreign Events and missing/malformed owners deny access. Use catalog EVENT_NOT_FOUND (404) for missing detail/update and EVENT_FORBIDDEN (403) for denied edits while malformed IDs remain 400. Remove the Event DELETE route/controller/service and client Delete button/handler/helper; all DELETE calls fall through to safe 404 without database work. Keep current-account checks and admin-only history.

Owner-approved adjustment: remove deleted from the Mongoose enum, Zod schemas, inferred TypeScript types and frontend options/styles. Only published/cancelled remain until P8. This version will not import old Event records; no legacy handling, migration/backfill or compatibility layer is introduced and no existing MongoDB records are changed. Cancellation uses the existing PATCH path, retaining identity, ownership, details and history with one appended Event updated record. New lifecycle/transition rules, detailed/atomic history, history audiences and DTO/public boundaries remain separate work.

Verification: all 191 database-free tests, typecheck, backend normal and isolated clean-output build (30 matching runtime files), frontend build and actual Event form/card SSR checks pass. Four obsolete deletion cases are removed and five regressions added for invalid ownership, cancellation preservation, removed DELETE, controlled HTTP errors and rejected deleted status. Existing owner/admin/schema cases are updated for the intended rule changes. SSR checks have HTTP/WebSocket listeners disabled; no browser/responsive/live proxy/watch check or real DB/data migration was performed. Existing MapLibre warning remains. Proposed commit: `fix(events): enforce owner-only edits and remove deletion`.

### Session 04K - Feature DTOs and public/authenticated API boundary (implemented)

Add explicit types/mappers in users.dto.ts, events.dto.ts and event-history.dto.ts for SelfUserDTO, AdminUserDTO, PublicEventDTO, AuthenticatedEventDTO and EventHistoryDTO. Auth reuses SelfUserDTO with no duplicate auth representation. Map direct source allowlists only; safe DTO reuse/spread is allowed, document/full-serialization spreading is not. Entity id and reference IDs are strings; returned dates are ISO strings. Public Event DTOs exclude author identity, account facts, history and permissions. Authenticated DTOs add owner-policy canEdit and are used for list/detail/create/update. Admin-only history maps explicit authorized audit fields.

Mount public reads at /api/public/events and require current-account authentication for /api/events reads. Existing create/update/history paths and access rules remain. Sensitive credential/account/authenticated Event routes apply Cache-Control: private, no-store before route access/validation, including route errors. Preserve envelope names/statuses/messages while coordinating DTO field changes with frontend id/canEdit. No dependencies, generic mapper infrastructure, legacy aliases, data/model migrations, session changes or full visibility/lifecycle policies are added. Until actual visibility is implemented, public reads must use safe synthetic test data only; DTOs cannot remove personal data authored in allowed text/location fields.

Verification: all 214 database-free tests, backend typecheck/normal build, isolated clean-output build with 34 matching runtime files, frontend build and synthetic DTO-driven SSR rendering pass. Five mapper tests plus 18 HTTP cases verify exact fields for all 14 related endpoints, optional fields, string IDs/ISO dates, sensitive-field injection, no document serialization, owner/foreign-admin permissions, cache headers and public/authenticated denial boundaries. Existing schema/auth/account/error/logging/startup regressions pass with updated explicit DTO expectations. SSR tests synthetic initial state, id-only list rendering, canEdit true/false and two-status form output with HTTP/WebSocket listeners disabled. No real database/listener, data migration, browser/responsive/live proxy or watch check was used; existing MapLibre bundle warning remains. Proposed commit: `feat(api): add explicit DTOs and separate public event reads`.

### P3 acceptance review after 04K

All scoped P3 iterations 04A-04K are implemented. The following reviews the full P3 scope, not just the DTO work. Evidence is database-free unless stated otherwise; completion here is not full product/academic compliance or production readiness.

| P3 requirement | Evidence / result | Boundary of the evidence |
| --- | --- | --- |
| Feature modules, thin HTTP controllers/services, startup separated from construction | Auth, Users, Events and Event History modules; services have no Express objects; History has no reverse Event dependency. App/import/startup suites pass with explicit injected settings | Current config/express.ts remains the app factory; no unrelated app.ts/database path redesign |
| Runtime request schemas and parsed service inputs | Auth/User/Event body/params/query schemas reject extra keys/types and invalid IDs; typed parsed locals and schema-derived service inputs; validation fails before feature persistence | Runtime claims/account checks are separate; future feature schemas are not implemented |
| Immutable ownership and explicit update allowlists | Defensive Users/Event service allowlists and actor-scoped inputs; injection/regression tests preserve IDs/owners | Legacy password/profile writes remain non-atomic by approved 04G limitation until P5 replacement |
| Owner-only Event edits, no physical deletion, controlled missing-record behavior | Owner/foreign/admin/missing-owner policies and mounted-route tests; DELETE absent for every caller; 404 detail/update and 403 denied edit; cancellation preserves identity/history | Generic audit entries and non-atomic Event/history writes remain P8 work |
| Inactive accounts denied and current roles authoritative | Strict JWT/NumericDate validation; one lean projected account lookup; missing/deleted/inactive/unknown states denied; grants/revocations/email changes tested with unchanged JWT | Request-time account snapshots are not atomic authorization or server-session revocation; full sessions remain P5 |
| Safe centralized errors and redacted request logs | Genuine-library/catalog classification, parser boundaries, safe envelopes, server request IDs and one completion/abort record; HTTP/lifecycle/redaction regressions pass | Real proxy/abort/browser behavior beyond in-memory streams and mocked lifecycle is not independently verified |
| Explicit public/authenticated DTO boundaries and no placeholder privacy allows | Exact five DTO and 14 endpoint contracts, private no-store headers, guest/current-account/admin gates; no friends-only/privacy placeholder operations were introduced | Full visibility/blocking/status filtering is deliberately absent. Public reads use synthetic test data only; Guest UI remains P7 |
| Runnable builds and tests alongside each change | 214 database-free tests; strict backend typecheck, normal/clean builds, isolated startup/import tests, frontend production build and SSR render pass | No real DB/browser/live proxy/watch test, unique-index or transaction verification is claimed. Existing MapLibre warning remains |

Remaining accepted limits: password authentication/localStorage and client-only logout until P5/P7; no refresh/revocation/OTP; no full publication visibility/privacy, pagination or Guest UI; unrestricted CORS/rate limits pending; admin-only history with generic actions and no detailed actor snapshot/GUI/atomicity; full Event lifecycle remains P8. Old Event data compatibility is neither required nor added. These are recorded subsequent tasks, not permissive stubs. Historical 04K checkpoint: P4 was then next and separately authorized; P4 is now closed below; no automatic continuation, commit or push.

## P4 - Testing infrastructure, ESLint, Prettier and CI (completed)

- Objective / priority: automate existing quality checks and safe integration setup; **Critical**.
- Scope: preserve node:test, add selected API testing support, isolated replica-set test target and cleanup guards, ESLint/Prettier, GitHub Actions npm ci/typecheck/tests/builds. Frontend test tooling can be completed with P7. Out of scope: real email, production tests, whole-tree formatting or automatic deployment.
- Dependencies: P3 and approved database/test tooling setup; feature tests from P1-P3 already exist.
- Expected changes: test helpers/config/scripts, justified development dependencies, workflow/lint/format config and documentation; no real secrets in CI.
- Acceptance: invalid/production targets rejected before connection; unit jobs cannot connect accidentally; integration suite uses synthetic namespaced data and transaction-capable DB; CI verifies both apps. Typecheck remains separate from Vite transpilation.
- Tests: run existing regression suites, prove guard failure paths and test workflow equivalent commands. Fake email adapter contracts/tests start with the adapter in P5.
- Risks: .env import side effects, shared test cleanup, Mongo service without replica set, overlapping runners and unjustified dependencies.
- Academic: G7, T1-T3; supports every later phase.
- Owner-approved Session 05 sequence: **05A.1** clean build/dependency cleanup; **05A.2** ESLint/Prettier with explicit, reproducible formatting scope; **05B.1** guarded integration infrastructure; **05B.2** minimal persistence/transaction smoke tests; **05C** GitHub Actions. Five independently reviewable commits; no commit/push or advancement to the next step without owner authorization. Frontend test tooling and the fake email adapter remain P7 and P5 respectively.

### Session 05A.1 - Build and dependency cleanup

Implementation: backend scripts/clean.cjs removes only backend/dist using built-in node:fs and a script-relative path. Build runs clean before tsc, including pretest and nodemon rebuilds. CommonJS, strict TypeScript, compile-then-run, source structure and HTTP/security behavior remain unchanged. npm start still needs a successful build; failed compilation cannot leave an older dist to run.

Remove unused morgan, uuid and @types/morgan; move nodemon and the test-only direct http-errors dependency to devDependencies. Remove direct @types/http-errors while retaining the transitive Express type dependency. Debug remains used by startup; http-errors remains in the runtime tree through Express. No added packages or retained package version changes; lockfile package entries decrease from 153 to 145 (including the root entry).

Verification: backend npm ci, strict typecheck, clean builds and all 214 database-free tests pass; frontend production build passes with the existing MapLibre chunk-size warning. A synthetic obsolete nested dist file is removed before compilation; all 34 generated files match the TS runtime source paths, with no tests/env copies. Cleanup succeeds twice from an unrelated working directory, including absent output, without changing the startup source. Retained lockfile entries change only dev classification (26 entries); versions/resolved URLs/integrities remain unchanged. No database, live HTTP/proxy, browser or nodemon watch/restart check was performed. No commit/push or 05A.2 continuation.

Subsequent approved constraints: 05B uses one temporary Docker replica set per run with loopback/dynamic port, verified container ownership/mapping, bounded timeouts and no persistent volumes or application environment fallback. Each independent test owns a unique temporary database and its fixtures, uses before/after cleanup and independent process/connection/application context without concurrent default-connection switching. Temporary database names are allowed only within the confirmed run-owned container; verify isolation with identical unique fixture values in two contexts. Do not refactor all models or add an overlapping test framework. 05C pins the current runtime in .nvmrc, documents npm, pins actions to full commit SHAs, uses contents: read, persist-credentials: false and job timeouts. No pull_request_target, application secrets or deployment; closing P4 requires a successful real Actions run after an authorized push.

Proposed commit: `chore(backend): clean build output and remove unused dependencies`.

### Session 05A.2 - Scoped lint and formatting

Implementation: separate backend CommonJS and frontend ESM ESLint flat configs; @eslint/js recommended for JS, typescript-eslint recommended for backend TS and React/JSX-runtime/Hooks rules for frontend JSX. Lint checks all application source, backend tests/scripts and lint configs with zero warnings; generated output/dependencies/coverage are excluded. Strict tsc remains separate; no type-aware linting, new runner, root workspace, hooks, module conversion or structural moves. Prettier and ESLint run separately with eslint-config-prettier.

Formatting scope is a literal list in each package's format and format:check scripts: backend eslint.config.cjs/.prettierrc.json/package.json/scripts/clean.cjs; frontend eslint.config.js/.prettierrc.json/package.json. No Git-dependent file selection; lockfiles/env/generated output are ignored. Existing application sources/tests/docs are outside the initial formatting baseline. Extend both script lists together through small reviewed formatting changes.

Compatibility: pin new tools exactly to ESLint/@eslint/js 9.39.5, typescript-eslint 8.48.1, Prettier 3.7.4, eslint-config-prettier 10.1.8, globals 16.5.0, frontend eslint-plugin-react 7.37.5 and eslint-plugin-react-hooks 5.2.0. Node 22.19.0/npm 10.9.3/TypeScript 5.9.3 and existing runtime dependencies are retained. ESLint 9 satisfies the current React plugin's peer range but is marked unsupported by npm; document this maintenance limitation and revisit when the plugin declares the next major compatible. No current support/security guarantee is inferred.

Behavior preservation: keep import-equals, Express ambient namespace augmentation, two documented Mongoose empty query-helper type exceptions and disabled legacy React prop-types pending P7. One line-level LocationPicker exhaustive-deps exception retains the existing mount-only lifecycle until P7; no map/Hooks behavior fix is introduced. Rename the unused fourth Express error-handler argument to _next (retain handler arity), and change the never-reassigned splitName local to const. No business/API/security/schema changes or mass formatting.

Verification: fresh npm ci in both apps, lint with zero warnings and explicit format checks pass; backend strict typecheck, clean build and all 214 database-free tests pass; frontend production build passes with the existing MapLibre size warning. Temporary in-memory ESLint probes verify exact coverage (57 backend and 5 frontend files), TS/CommonJS/Hooks error detection, generated-output exclusion, Node/browser globals and four-argument Express error-handler arity. No permanent tests or fixtures added. Lockfiles add 110 backend and 202 frontend entries, all dev-only; every pre-existing non-root package entry is unchanged, including version/resolved/integrity/metadata. No real database, live HTTP/proxy, browser, watch/restart, integration or CI run performed. No commit/push or transition to 05B.

Proposed commit: `chore: add scoped lint and formatting checks`.

### Session 05B.1 - Guarded isolated integration infrastructure

Implemented: explicit node:test discovery for database-free versus Docker-backed suites. The ordinary runner selects test/*.test.js, strips application environment and preloads a real Mongoose/socket deny guard. Four added database-free tests validate temporary names, live-container inspection data, pre-connect/fixture rejection and the socket guard; the existing 214 tests are retained.

Integration runner owns one local MongoDB 8.0.17 replica set per run, pinned to official multi-platform image digest sha256:9814652e33f0cf8b9fddea8b46dfc9d8e19b130dcfdd7b510ca58bb0d40c8b71. Explicit prior image pull, no automatic pull, no remote daemon/application env/Atlas fallback. Random container name/label, loopback dynamic port, verified ID/image/mapping, tmpfs only (1 GiB data + 32 MiB config), 1 GiB container limit/256 MiB WiredTiger cache and bounded command/readiness/test/cleanup phases. directConnection=true handles the single published endpoint; production environment validation stays unchanged.

useTestDatabase registers before/after hooks owning one default Mongoose connection, createApplication and strict unicon_it_<runId>_<testId> database per isolated process. Cleanup revalidates the container, exact name and database ownership marker before dropping only its database and disconnecting. No model rewrites/new framework/dependencies or shared mutable test database. One infrastructure scenario runs two separate processes with identical unique email/qrToken fixtures, verifies uniqueness within each, then verifies mutation/drop in one cannot affect the other. Future standalone scenarios use separate node:test files/contexts and independent fixtures; persistence/transaction/HTTP smoke remains 05B.2.

Verification: all 218 database-free cases, backend lint/format/typecheck/clean build and real Docker isolation pass. Temporary intentional-failure probe proves after-hook database removal/disconnection and finally container removal; SIGTERM probe proves interrupted-run removal. No integration containers remain. Frontend lint/format/build pass with the existing MapLibre warning. No production/Atlas, real email, browser/live HTTP or transaction claims. No dependency/lockfile or application/model/config changes. New helper/runner/test files are added to the literal formatting lists; no existing-code reformat. SIGKILL/host/daemon failure remains a documented cleanup limitation. No commit/push or 05B.2 continuation.

Proposed commit: `test: add guarded isolated MongoDB test infrastructure`.

### Session 05B.2 - Minimal integration smoke suite

Three independently set up node:test files add Event persistence/fresh hydration, infrastructure-only commit/rollback and real loopback HTTP -> DB -> exact public DTO checks to the existing isolation scenario. Each owns its own process/database/fixtures and existing before/after cleanup. Transactions use only a temporary probe collection, rollback both insert/update on a synthetic error, retain committed data and close the session in finally. Existing Event/history services remain non-atomic. HTTP uses createApplication on an ephemeral loopback port, bounded native fetch and after-hook server cleanup; the public response excludes identity/internal fields, while authenticated detail rejects guests with private no-store. No password-auth expansion or new business functionality.

Runner adds allowlisted basename selection and --reverse. Unsafe selectors/Node options/duplicates are rejected before Docker; a new database-free CLI regression also proves missing Docker fails without an application environment fallback. Reverse mode runs one file per native CLI invocation to avoid its internal file sorting, retaining one container and one total 90-second subprocess budget. Default full-suite process concurrency remains. The three new tests join the explicit formatting lists; no dependencies/lockfiles, model, application source/config, module/runtime or frontend changes. CI remains 05C.

Verification: backend lint/format/typecheck/clean build and 219 database-free tests pass; four integration scenarios pass together, the three new scenarios individually, and all four in confirmed reverse order (transactions -> persistence -> isolation -> HTTP) on one container. The subsequent normal run on a fresh container passes again. Frontend lint/format/build pass with the existing MapLibre warning; no residual integration containers. Scope includes real local HTTP reads but no browser/proxy/watch, Atlas/production, real email or application-level transaction/audit claim. No commit/push or automatic 05C continuation; At this historical 05B.2 checkpoint remote acceptance was pending; the completed 05C/Session 06 evidence below closes P4.

Proposed commit: `test: verify persistence and transaction infrastructure`.

### Session 05C - Continuous integration (completed; remote acceptance recorded)

Root .nvmrc pins the retained Node 22.19.0; npm 10.9.3 is documented and checked in CI, with no runtime upgrade. The workflow has backend, frontend and integration jobs on ubuntu-24.04 with 10-minute limits. Official checkout v6.1.0/setup-node v7.1.0 use verified full SHAs, contents: read, persist-credentials: false and separate lockfile/cache paths. Backend lint/format/typecheck and pretest build/database-free tests; frontend lint/format/build without claiming TS/tests before P7. Integration follows backend checks and uses the existing one-container guarded runner/image pin, not a second Mongo service. Pull-step timeout is 3 minutes. Each job checks tracked/index cleanliness after npm ci/checks/builds. Push main/chore/project-setup and pull_request trigger both apps; same-ref concurrency cancels obsolete runs. No pull_request_target, application secrets, production/email, deployment or branch-protection changes.

Local verification: action tags/SHAs/manifests and Node's bundled npm verified; downloaded actionlint 1.7.12 checksum verified and workflow accepted. Clean npm ci in both apps, lint/format checks, backend strict typecheck/build/219 database-free tests, frontend production build and four real Docker integration scenarios pass. File-hash snapshots prove install/check/build does not alter tracked files or the new workflow/.nvmrc. No new dependencies/lockfiles or application source changes; explicit formatting lists add only the workflow. Existing ESLint support and MapLibre bundle warnings remain. This local macOS evidence is not an actual Ubuntu/GitHub Actions run.

Remote acceptance: [UniCon CI run 49045805392](https://github.com/jjbacnis/UniCon/actions/runs/49045805392), commit `b78c09101816cab5a101f8734df5e3c4cec4042d`, is completed/success. Session 06 independently read the commit-associated push runs and all three job/step summaries through GitHub: backend quality/types/tests, frontend quality/build and isolated MongoDB integration all succeeded. Owner-supplied totals are 219/219 database-free backend tests and 4/4 integration scenarios. P4 is closed; do not reopen it or repeat unrelated tooling work. No tests were rerun in this documentation-only session. Earlier local evidence above remains historical.

| P4 acceptance gate | Evidence at local 05C review |
| --- | --- |
| Explicit lint and reproducible formatting scope | Both app checks pass; new YAML included explicitly |
| Retained runtime/build architecture and clean installs | .nvmrc plus npm baseline; both installs/builds pass without file mutation |
| Database-free and isolated integration separation | 219 guarded tests and four real Docker scenarios pass |
| Safe temporary target/fixtures/cleanup | 05B guards, independent contexts and failure/signal evidence retained |
| CI workflow security and syntax | Read-only/full-SHA/no persisted credentials; actionlint passes |
| Both applications checked by CI definition | Separate frontend/backend jobs plus guarded integration job |
| Successful real GitHub Actions run on authorized pushed SHA | Accepted: b78c09101816cab5a101f8734df5e3c4cec4042d, run 49045805392; all three jobs successful |

Proposed commit: `ci: verify both applications with isolated MongoDB tests`.

## P5 - Institutions, OTP authentication, JWT and sessions (planned)

Original Session 06 architecture planning changed documentation only; later authorized implementation checkpoints are recorded below. Product behavior is normative in [Product](PRODUCT_SPEC.md#institutional-authentication-and-account-lifecycle-p5-p7-target); mechanisms, model proposals, API contracts and unresolved choices are in [Architecture](ARCHITECTURE.md#p5-architecture-session-06-planned). All D01-D18 targets are owner-approved, including D01 operator-only provisioning, D12 hardened C and D18 User-route cutover. Approval status and concrete remaining details are recorded in Architecture; the original planning session authorized no implementation. Subsequent checkpoints distinguish internal foundations from mounted behavior and retain the reviewed cutover boundaries.

P5 owns Institution identity/domain ownership and guarded operator create/admin-promotion commands (no Institution Admin HTTP API), identity, OTP/email/rate limiting, restricted onboarding sessions, JWT/refresh/server-session middleware, session management backend, security email/integration boundary, HTTP protections, OpenAPI and legacy backend removal. P6 owns profile completion and scope elevation. P7 owns frontend authentication/modernization. P13 owns Sessions UI and in-app notifications. P14 owns remote load testing, production topology/configuration acceptance, security review and policy tuning.

Default review order preserves the existing slices, adding only small operator-tool reviews: **06A.1 → 06A.2 → 06B.1 → 06B.1.1 → 06B.2 → 06C.1 → 06C.2 → 06D.1 → 06D.2 → 06E.1 → 06E.2 → 06E.3 → 06F.1 → 06F.2 → 06G.1 → 06G.1.1 → 06G.2**. These are 17 reviewable iterations; dependency edges, not this list alone, define ordinary implementation prerequisites. D12/D18 architecture review gates are closed. No parallel-agent authorization is implied.

```mermaid
flowchart TD
  P4[Completed P4] --> A1[06A.1 Stable contracts and configuration]
  A1 --> A2[06A.2 Browser security]
  A1 --> B1[06B.1 Institution identity]
  B1 --> OP[06B.1.1 Institution operator command]
  A1 --> B2[06B.2 Rate limiting]
  B1 --> B2
  B2 --> C1[06C.1 OTP lifecycle]
  C1 --> C2[06C.2 Email adapters and budgets]
  C2 --> F1[06F.1 Unmounted request and resend]
  A2 --> F1
  C1 --> D1[06D.1 Session and hardened-C refresh-state contract]
  B1 --> D1
  D1 --> D2[06D.2 JWT and current state]
  D2 --> E1[06E.1 Hardened-C rotation]
  C2 --> E1
  E1 --> E2[06E.2 Logout and revocation]
  A2 --> E2
  E2 --> E3[06E.3 Session management]
  F1 --> F2[06F.2 Atomic verification integration]
  E3 --> F2
  F2 --> G1[06G.1 Reviewed backend cutover]
  OP --> G1
  G1 --> ADMIN[06G.1.1 Admin promotion command]
  ADMIN --> G2[06G.2 Acceptance and local load]
```

06A.1 implements approved HTTP/error/security/policy surfaces and independent JWT/OTP/rate/Resend/refresh key settings; 06A.2 implements the HTTP security foundation below. It does not implement credential parsing/rotation or models. 06A.2/06B.1/06B.1.1/06B.2/06C.1/06C.2 and unmounted 06F.1 retain their existing prerequisites. 06D.1 implements the approved Session-contained C contract after identity/OTP foundations; 06D.2 follows Session state, and 06E.1 follows Session/JWT/email foundations. No unresolved A/B/C selection or provisional history store is allowed. Full middleware, integration and cutover still require their preceding implementation/tests; architectural approval does not waive those dependencies.

Foundations are tested without mounting OTP routes. Cutover stays 06G.1: bounded composition/removal after prerequisite reviews, not one implementation commit for the phase. No unsafe public feature flag or mixed password/OTP compatibility layer. Institution HTTP creation is excluded from P5 OpenAPI and acceptance; future Admin API belongs with Admin Panel. Operator commands are a separate interface documented in the operator runbook, not OpenAPI. No data migration/reset/drop. Actual first admin promotion waits for P6 completion, which is an operational dependency rather than a circular P5 implementation dependency.

### Shared iteration Definition of Done

Every iteration below has the same mandatory baseline: reviewed dependent decisions, strict/CommonJS/import-safe factories and narrow settings, parsed Zod locals, explicit DTOs, catalog errors/redacted logs, meaningful tests with synthetic fixtures/Fake Email, documentation and OpenAPI updated with the implemented contract. Run backend lint/format/typecheck/tests/build and frontend lint/format/build using existing scripts; run relevant guarded Docker integration scenarios when persistence/concurrency changes, then the full correctness suite at cutover. Explicitly extend literal formatting lists for new files only when needed. Verify startup/import behavior with synthetic configuration and guarded local HTTP integration where relevant; no production or automatic real-email smoke. Report actual commands/results and remaining limits, inspect diff/check/status, propose one commit; never commit/push automatically. Frontend functional-auth exception above applies. No unrelated source relocation, runtime upgrade, Event redesign, queue/cache/broker or future-phase UI.

Each iteration specifies its objective, scope, dependencies, expected files, decisions/tasks, exclusions, unit/integration tests, acceptance, security, commit scope and additional DoD. Paths below are planned, relative to backend/ unless prefixed docs/; create files only as justified.

### 06A.1 - Contracts and security configuration foundation (implemented)

- Objective: freeze the first reviewed contracts and typed policy/configuration surface before building dependent services.
- Scope: stable auth browser DTO/schema/OpenAPI skeleton; approved JWT/OTP/pseudonym/Resend and independent versioned refresh signing-key settings, initial policy constants, origin/proxy/email settings and safe error-code mapping. No Institution HTTP operation or refresh model/rotation implementation.
- Dependencies: completed P4; approved D03/D05/D09/D12/D15-D16/D18; no open architecture prerequisite.
- Files/modules: src/config/environment.ts, shared/errors.ts, middleware/error-handler.ts, modules/auth/auth.validation.ts (future schemas separate from live legacy schemas), docs/openapi.yaml, environment example and READMEs; matching existing test suites.
- Architectural decisions: keep startup-only env parsing; add narrow factory inputs and finite validated defaults; expose safe code in error envelopes; choose one validation code; separate expired JWT classification; document no-body and retry semantics. OpenAPI is versioned in-repo without requiring Swagger UI/runtime tooling.
- Implementation tasks: Implement narrow settings/error contract/schema definitions and update OpenAPI and configuration documentation; mount no new endpoint.
- Out of scope: new models/routes, real provider calls, legacy removal, source-root redesign, refresh token format/parser/store/history, refresh signing/rotation implementation or any RefreshToken model/history collection.
- Unit tests: invalid origin/secret/policy combinations, no import side effects, safe error/code/parser mapping and log redaction.
- Integration tests: guarded app construction/error HTTP contract; no new persistence invariant yet.
- Acceptance: valid current app remains constructible, production-invalid combinations fail before connect, no secret/raw error exposure; future API definitions are clearly unavailable; configuration/factories respect approved C key separation/lifecycle without implementing token issuance or storage; no historical refreshTokens surface.
- Security: independent JWT/OTP/pseudonym/refresh signing secrets; production cannot select Fake; no environment reads in services.
- Commit scope: `feat(config): define reviewed authentication security contracts`.
- DoD: shared baseline plus reviewed OpenAPI/error migration; no P5 route is mounted.

06A.1 implementation evidence: pure config/authentication.ts and authentication-policies.ts extend startup validation without global env reads or import side effects; missing required keys fail before DB/HTTP setup. Immutable typed settings retain approved defaults and reject unsafe key/origin/proxy/policy combinations. Future OTP schemas/DTOs are separate/unmounted; OpenAPI marks all P5 contracts planned. Error responses expose safe code, use canonical VALIDATION_ERROR and distinguish malformed/invalid/genuine-expired legacy tokens without changing legacy claims/issuance. Existing factories still capture only needed legacy JWT settings; P5 consumers arrive in their own iterations. No models, handlers/routes, provider calls, CORS/cookie enforcement, Helmet or legacy removal. Package changes only extend both literal formatting lists; dependencies/lockfiles/CI unchanged.

Verification: backend lint/format/typecheck/clean build and 235 database-free tests, frontend lint/format/build; isolated startup tests prove configuration failure before mocked connector/listener and module imports without env/DB access. All four existing guarded Docker replica-set integration scenarios pass, including real HTTP guest denial with the new code envelope; only that expectation changes, with safety guards/cleanup unchanged. Existing private .env is not rewritten: populate new OTP_KEYS_JSON/REFRESH_KEYS_JSON/RATE_LIMIT_KEY privately before real startup. No actual Atlas/production, real email, browser/watch or live-development startup claim. Suggested commit remains `feat(config): define reviewed authentication security contracts`; no automatic commit/push or 06A.2 continuation.

### 06A.2 - Browser security boundary (implemented)

- Objective: provide HTTP protections before cookie/OTP handlers can be mounted.
- Scope: explicit CORS, Origin/custom-header/JSON policy, cookies helper, body limits, justified Helmet integration and proxy validation.
- Dependencies: 06A.1; approved D15-D16. Helmet is approved for this implementation iteration; native fetch handles Resend, native crypto handles credentials.
- Files/modules: config/express.ts, middleware/browser-security.ts, modules/auth/auth.cookies.ts, configuration, docs/openapi.yaml and HTTP tests; manifest/lockfile change only for approved Helmet 9.0.0 addition.
- Architectural decisions: strict production/development cookie profiles, exact origin matching, preflight allowlist without auth, allow/expose required headers, fail closed missing/null/untrusted origins on browser auth mutations; avoid applying browser-CSRF rules to ordinary Bearer-only resource requests.
- Implementation tasks: Wire CORS/body/Helmet boundaries and reusable cookie/browser guards; before cutover, attach P5-specific Origin/client-header guards only in the unmounted P5 composition, preserving live legacy behavior until 06G.1.
- Out of scope: CSP frontend/P7, DNS, new auth routes or trust proxy true.
- Unit tests: cookie set/clear equivalence, origin parser and bounded proxy settings.
- Integration tests: allowed/denied preflight, same-site untrusted subdomain, missing custom header, media type/body limit, localhost and production cookie attributes.
- Acceptance: no arbitrary Origin reflection; no credentialed wildcard; authenticated responses private/no-store, including auth CORS/parser failures; 8 KiB auth and 100 KiB general parsing limits; explicit proxy trust; existing frontend builds despite stricter planned auth boundary.
- Security: cookie values never logged; Secure host-only production cookie, HttpOnly and SameSite Strict; development protection remains on.
- Commit scope: `feat(security): establish authentication browser request protections`.
- DoD: shared baseline plus complete HTTP rejection matrix, with no new public auth endpoint.

06A.2 implementation evidence: explicit startup injection into the app factory; exact-origin CORS with checked preflights; Helmet 9.0.0 only, with production-only HSTS/HTTPS upgrades; explicit trusted IP/CIDR proxy chain; 8 KiB auth/100 KiB resource parsing and pre-parser auth no-store. Browser-auth guard/cookie transport helpers remain unmounted on production routes; private test fixtures verify their rejection and set/clear behavior. No OTP/refresh endpoints, models, email calls or token issuance added. Legacy JSON/urlencoded password flow and legacy JWTs remain until 06G.1. No new env variables or private .env edits; configure the existing frontend/API origin and proxy settings appropriately.

Verification: backend lint/format/typecheck/build and 253 database-free tests; guarded local Docker replica-set suite 5/5, including the new real-loopback HTTP browser security scenario. Production Set-Cookie attributes are asserted over HTTP, not claimed as a real HTTPS browser persistence test. Frontend lint/format/build pass (existing Vite large-chunk advisory remains). Baseline 06A.1 remote CI success independently checked at [run 49084249933](https://github.com/jjbacnis/UniCon/actions/runs/49084249933) for a2e63d8b25e11660f9fdd211a05b142372462494; 06A.2 was subsequently committed as e33ff85bc18679eaa0744753275a46bac37dd030; [CI run 49158008481](https://github.com/jjbacnis/UniCon/actions/runs/49158008481) completed successfully (independently checked during 06B.1). Database guards and existing integration ownership/cleanup are preserved. No production DB, real email, public browser smoke, commit/push or automatic 06B.1 continuation.

### 06B.1 - Institution and User identity primitives (implemented)

- Objective: define curated institution ownership and immutable verified identity without changing live legacy storage yet.
- Scope: Institution model/domain service/validation/DTO; pure identity normalization and future User contract/schema proposal.
- Dependencies: 06A.1; approved D01-D04; model/identity surface is independent of refresh implementation and has no admin HTTP bootstrap.
- Files/modules: modules/institutions/institutions.{model,service,validation,dto}.ts, modules/users/users.identity.ts, docs/openapi.yaml and tests. User password field removal is reserved for cutover. Inventory created/updated→createdAt/updatedAt, fullName and qrToken consumers now; retain useful fields/references and explicitly review unused qrToken removal rather than treating it as authentication identity.
- Architectural decisions: unique slug/multikey domain ownership; reject intra-array duplicates and empty domain list; exact matching; curatable name/shortName; backend-derived institution; approved operator-only provisioning boundary and proposed concrete command runbook. Do not create an alternative active User model.
- Implementation tasks: Add curated Institution schema/indexes/normalization/DTO and verify the domain and bootstrap runbook against D01-D04. Share users.identity.ts across future OTP/lookup/rate keys; accept optional caller-owned ClientSession for creation and lookup; retain qrToken and the live User schema.
- Out of scope: public catalog/CRUD/campus, admin UI, actual bootstrap/data writes.
- Unit tests: casing/control/Unicode/plus/dot policy, exact domains, array duplicates and DTO keys.
- Integration tests: await collection/index creation and verify actual unconditional unique indexes before concurrent slug/domain inserts; disabled ownership, exact lookup, transaction commit/rollback/session read-your-writes and no implicit subdomains.
- Acceptance: unconditional indexes enforce inter-Institution ownership regardless of registrationEnabled, validation enforces intra-array uniqueness; only the two approved Centennial domains enter the reviewed operator input; real production activation still requires controlled delivery smoke.
- Security: bootstrap has no public registration or bypass; email ownership is distinct from enrollment/role.
- Commit scope: `feat(institutions): define curated institutional identity primitives`.
- DoD: shared baseline plus documented bootstrap procedure and domain evidence; no Institution admin HTTP creation route is created; operator implementation is reviewed separately in 06B.1.1.

06B.1 implementation evidence: internal Institution model/strict validation/creation/exact lookup/DTO; unique slug and unconditional domain ownership even when registration is disabled, with post-normalization intra-array uniqueness. Both service operations accept an optional caller-owned ClientSession and preserve transaction errors; duplicate keys map to existing DUPLICATE_RESOURCE. Future OTP schema aliases the shared users.identity.ts primitive without changing the contract. Raw bounds 320/normalized email 254, institution name/shortName/slug bounds 200/50/100 and at most 20 domains are pinned in validation. Model autoCreate/autoIndex are disabled; guarded test setup awaits and verifies real indexes before competing inserts. No startup seed, operator runner, Institution HTTP route or actual provisioning. Existing User model/legacy authentication remain unchanged; the Architecture inventory records timestamp/fullName/qrToken/password consumers and future field/cutover work. qrToken remains; removal is only a proposed later review detail.

Verification: backend lint/typecheck/clean build and 263 database-free tests; 11/11 guarded Docker replica-set scenarios, including six new Institution scenarios. Actual unique indexes are fully built and verified before both 20-way races, each with exactly one winner; disabled ownership persists, exact resolution excludes arbitrary subdomains, and caller-session commit/rollback/read-your-writes are proven. Frontend production build passes with the existing large-chunk advisory; no frontend source changes. Formatting and git diff checks pass. Only format-script file lists change in package.json; runtime/dev dependencies, lockfiles and CI are unchanged. No real development/production DB operation, email, provisioning, commit/push or automatic 06B.1.1 continuation. Remaining review: later qrToken removal recommendation and explicit index establishment/verification in the future guarded operator apply; no operator command is implemented here.

### 06B.1.1 - Guarded Institution operator command (implemented)

- Objective: provision the first and subsequent Institutions without any administrative HTTP API.
- Scope: explicit operator process entrypoint, strict command/target validation, plan/apply modes and Institution create idempotence.
- Dependencies: 06A.1 narrow validated settings, 06B.1 Institution service/indexes; approved D01-D04/D16. Independent of refresh implementation, User onboarding and HTTP auth.
- Files/modules: src/operator/{run,operator.validation,operator-target,operator-error}.ts, src/operator/institutions-create.ts, config/database-settings.ts, narrow Institution creation service, docs/OPERATOR_RUNBOOK.md and test suites. No new public route/OpenAPI operation.
- Architectural decisions: explicit node dist/operator/run.js institutions:create invocation, no startup seed; default offline plan, --apply plus expected env/database/target pin required for DB access; stronger production flags and grants. Reuse pure database-target guards and narrow operator settings/connector; never require unrelated auth/provider keys or start Express.
- Implementation tasks: implement strict input-file/flag validation, credential-free target fingerprint/pin comparison, normalized create or identical no-op, explicit required-index establishment/verification before insert, bounded unique-index race resolution, allowlisted audit result and disconnect/exit. Document reviewed Centennial input and subsequent-Institution procedure.
- Out of scope: actual provisioning, domain updates/retirement/CRUD, User admin promotion, public Institution catalog/API or any production test.
- Unit tests: reject unknown flags/oversized files/invalid domains/IDs/environment/target mismatch before connect, no import-time env reads, plan mode no connection, redacted output and safe exit codes.
- Integration tests: run-owned synthetic replica-set target only; same input twice/concurrently creates one Institution, differing fields/domain ownership conflict, no implicit updates; existing guards/cleanup retained.
- Acceptance: operation requires explicit guarded invocation, correct config/target before connect, no duplicates, no credential/PII output, no startup provisioning or POST /api/institutions route.
- Security: DB-name guard alone is insufficient; require independently reviewed target binding and production opt-in, bounded execution, scoped grants; test injection cannot bypass test ownership guards.
- Commit scope: `feat(operator): provision institutions through guarded one-shot commands`.
- DoD: shared baseline plus reviewed command/runbook and idempotence/target/redaction evidence; no command executed against development/production as part of automated acceptance.

06B.1.1 implementation evidence: explicit import-safe dist/operator/run.js institutions:create entrypoint, strict flags and bounded regular-file JSON, offline plan with zero DB I/O, separate reviewed OPERATOR_TARGETS_JSON plus invocation fingerprint and production opt-ins. Pure config/database-settings.ts extracts the existing target guards without weakening HTTP startup/auth settings; operator needs only NODE_ENV/MongoDB/registry settings. Credential-free v1 target hashing includes environment, scheme, normalized hosts/database and a documented narrow safe URI option set. Apply explicitly establishes/verifies required unconditional unique indexes, reuses Institution creation and resolves identical normalized input (domain-set order independent) as noop; conflicting fields/domains never update. Audits/exit codes, deadlines, majority acknowledgment/read and uncertainty/cleanup behavior are specified in [Operator runbook](OPERATOR_RUNBOOK.md). No actual provisioning, Admin HTTP API, admin promotion, migration, new dependency or legacy/User change.

Verification: backend lint/format/typecheck/clean build and 278 database-free tests pass; 15/15 guarded Docker replica-set scenarios pass, including four new operator-apply scenarios. Tests prove one created + 19 noop for identical concurrent inputs, nine conflicts + one owner for ten competing Institutions, immutable existing fields/timestamps, disabled domain ownership and actual required indexes. CLI entrypoint/connector/production opt-ins and timeouts are tested with mocked I/O; integration runs the same apply code only inside the unchanged run-owned connection/cleanup boundary, not through a relaxed test URI mapping. Default connector ownership and refusal of invalid/partial/sparse/nonunique indexes are covered. Frontend lint/format/build pass (existing Vite chunk-size advisory remains); git diff checks pass. No actual development/production provisioning or real email, commit/push, admin promotion or automatic 06B.2 continuation. Dependencies/lockfiles/CI remain unchanged; package scripts only add explicit formatting paths. Before a separately authorized actual apply, prepare independently reviewed pins/input and scoped operator credentials per runbook. Stdout capture and an uncertain/cold-index outcome may require operator inspection; no durable audit/rollback guarantee is claimed.

### 06B.2 - Persistent rate limiting algorithms and storage (implemented)

- Objective: implement endpoint-independent atomic reservation primitives.
- Scope: GCRA math, Mongo store, bounded strict rolling windows, cooldown/quota support and pseudonymous keys.
- Dependencies: 06A.1, 06B.1 normalization; approved D05-D06/D16; no dependency on refresh-state implementation.
- Files/modules: shared/rate-limit/{gcra,rate-limit.algorithms,rate-limit.keys,rate-limit.service,mongo-rate-limit.store,rate-limit.policies,rate-limit.model}.ts, unit/integration tests and docs/RATE_LIMITING.md.
- Architectural decisions: Theoretical Arrival Time, unique-key creation collision retries, server time, TTL horizons; expose atomic policy-bundle transaction input without HTTP dependencies. No read/calculate/save path.
- Implementation tasks: Implement Mongo admission pipelines/predicates, bounded duplicate-key retries, policy-bundle transactions, cleanup horizons and safe retry results.
- Out of scope: OTP endpoints, in-memory production fallback, Redis or generic repository framework.
- Unit tests: exact GCRA boundaries/bursts, ceil Retry-After, rolling cutoff/clock changes, key domain separation.
- Integration tests: 100 simultaneous reservations at frozen time with B=5 admit exactly five; concurrent first-key insertion; restart persistence, TTL-delayed state, all-or-none multi-policy rejection and quota rollover.
- Acceptance: constant-size GCRA state, bounded rolling state; no budget bypass/new-key race; rejection leaves transactional bundle unchanged.
- Security: retain pseudonym key across live windows; cleanup cannot reset a live restriction; safe IP extraction.
- Commit scope: `feat(rate-limit): add atomic MongoDB admission primitives`.
- DoD: shared baseline plus mathematical and real-database concurrency evidence.

06B.2 implementation evidence: pure exact BigInt GCRA arithmetic (integral Decimal128 state; fractional intervals supported), strict rolling/cooldown/UTC quota algorithms, HMAC keys using the shared email primitive/canonical IP, policy adapter and unmounted service APIs. Guarded Mongo transaction write fences/conditional pipelines admit; read-only snapshot checks can only deny, reducing exhausted-key contention. Shared DB time, bounded clock clamp and debt-safe TTL horizons remain independent of application time/TTL deletion. Stable current-period quota keys prevent historical-period reopening. Non-TTL per-environment key commitments block accidental pseudonym-secret replacement; numerical policy changes cannot reset live buckets. Binding rotation/algorithm/namespace migration is explicitly not an automatic bypass. Caller sessions abort on failure/denial; callback work commits with all inner reservations, independent outer IP admission stays charged. Unknown commit retries only commit with bounded attempts; unresolved outcomes return safe 503, never success/refund. See [RATE_LIMITING.md](RATE_LIMITING.md) for API and invariants. No mounted endpoints, email/Challenge/Session implementation, new dependency, legacy/User change or actual development/production database operation. Explicit rate-collection/index setup and HTTP/business orchestration remain their reviewed integration prerequisites.

Verification: backend lint/format/typecheck/clean build and 293 database-free tests pass; 27/27 guarded Docker replica-set scenarios pass. Fifteen new unit tests and twelve new DB scenarios cover fractional/rational boundaries, unlabelled duplicate retries, commit uncertainty without callback replay, strict rolling/cooldown/UTC rollover, exactly five admissions and 95 throttle decisions among 100 concurrent first-key requests at frozen time, bundle/business rollback and retained outer spending, key/policy continuity, TTL-delayed state, actual server time, safe storage/corruption failure and Security quota headroom. A fresh Node worker revalidates Docker target/ownership and observes the persisted exhausted key; it never owns cleanup. Test context now exposes a readiness barrier after existing guarded setup/ownership assignment so limiter index setup cannot race it; safety guards/cleanup are unchanged. Frontend lint/format/build pass with the existing Vite large-chunk advisory; git diff checks pass. No actual development/production collections, provider calls, commit/push or automatic 06C.1 continuation. Package changes only add explicit formatting paths; dependencies/lockfiles/CI and active routes/User/auth configuration remain unchanged. No capacity, deployment readiness or perfect clock-monotonicity claim; integration prerequisites and key-rotation limitations are documented in RATE_LIMITING.md.

### 06C.1 - Deterministic OTP challenge lifecycle (implemented; awaiting owner review)

- Objective: enforce same-code resend and single-use state transitions independently of HTTP/email.
- Scope: challenge slot/model, HMAC derivation/key IDs, guarded lifecycle/resend reservations and challenge attempt/cooldown handling.
- Dependencies: 06B.1-06B.2; approved D07/D10 transaction interface; no dependency on refresh-state implementation.
- Files/modules: modules/auth/otp-challenge.{model,service}.ts, otp-code.ts, otp-auth.validation.ts, shared/rate-limit transaction/check-only extensions and tests; existing injected configuration is reused.
- Architectural decisions: serialize one current challenge per email; preserve original expiry and attempts on repeat request/resend; commit incorrect-attempt increments separately from success outcomes; reject consumed/locked/expired handles.
- Implementation tasks: Implement deterministic code derivation, slot replacement/reuse, guarded resend/attempt transitions and explicit expiry/cleanup.
- Out of scope: mounting endpoints, creating User/Session or sending email.
- Unit tests: six digits/unbiased rejection sampling, known deterministic vectors, constant-time comparator length guards, old-key handling, all lifecycle/time/resend boundaries.
- Integration tests: real unique indexes ready before concurrency; one current handle, bounded resend, exactly five wrong attempts, concurrent correct verification, correct versus fifth failure, resend versus consumption, replacement versus stale snapshot, missing/retired keys, rolling failure budget continuity, expiry/TTL lag and subsequent business-mutation rollback.
- Acceptance: no plaintext code/digest brute-force exposure; new challenge gets new random handle/code derivation input; same active challenge always regenerates the same code, max three resends.
- Security: independent key/domain separation, explicit expiry independent of TTL, failed attempt not rolled back by a thrown API error.
- Commit scope: `feat(auth): implement atomic OTP challenge lifecycle`.
- DoD: shared baseline plus transaction-outcome contract for later verification integration.

Implementation checkpoint: internal lifecycle only, with no mounted endpoints, delivery, User/Session mutation or credential issuance. One stable pseudonymous email slot is replaced without challenge history; the previous handle becomes invalid. Owner-approved cleanup is max(expiresAt, lockedUntil) + 24 hours; replacement may occur earlier when eligible. Resend derives the same code without extending expiry or resetting attempts. Missing derivation keys fail before failure charging. Correct proof takes the same rolling-key write fence in check-only mode without spending/resetting capacity. Incorrect proof returns a committed rejection outcome; API mapping must happen after commit. Success consumption and an injected business callback share the same transaction and roll back together. Every retry reloads current challenge state. See [OTP lifecycle contracts](OTP_CHALLENGES.md).

Verification: 302/302 backend database-free tests and 40/40 guarded Docker replica-set scenarios pass, including the requested races and both owned/caller-owned business rollback. Backend lint/format/typecheck/build and frontend lint/format/build pass (existing Vite chunk-size advisory). git diff --check passes. No real email or development/production provisioning; legacy User/authentication and limiter policies remain intact. Package script changes only add formatter paths; no dependencies, lockfiles or CI changes. 06C.2 is not started.

### 06C.2 - Email adapters and delivery reservations (implemented; awaiting owner review)

- Objective: send controlled transactional attempts without coupling Auth to Resend.
- Scope: small EmailAdapter, Fake/Resend implementations via HTTP, HTML/text OTP/sign-in/compromise templates and delivery-attempt ledger.
- Dependencies: 06C.1, 06B.2; approved D08-D09/D17, including 30-day operational event/ledger retention; independent of refresh-state implementation.
- Files/modules: shared/email/{email-adapter,fake-email-adapter,resend-email-adapter,email-delivery.model,email.service,email.templates,email.layout}.ts, modules/auth/otp-email.service.ts, dedicated email logo asset, local preview script, configuration/tests and sender runbook. Keep template variants small and share the base layout; no template engine dependency.
- Architectural decisions: atomically reserve per-email/global budgets and attempt IDs; provider send outside transaction; bounded timeout/idempotent retry with same payload; deliberate resend gets another ID; disable tracking; persist accepted/failed/unknown/suppressed outcomes.
- Implementation tasks: Implement Fake/native-HTTP Resend adapters, versioned templates using the visual contract below, attempt ledger/reservations and bounded post-reservation delivery handling.
- Out of scope: SDK/template framework, queue/worker/webhook infrastructure, DNS provisioning or real delivery tests.
- Unit tests: escaped HTML/plain text, shared layout across OTP/New Sign-in/Security Alert, exact OTP validity copy, contiguous six-digit dynamic text (including leading zero), safe logo URL/alt text and equivalent plain-text content; identical retry payload/key, provider timeout/redaction/429, fake-only automated mode. No OTP content in ledger/logs.
- Integration tests: concurrent budget reservations cannot exceed caps; failure counts, unknown acceptance retry dedupe and no challenge replacement; security reservation protected from OTP exhaustion.
- Acceptance: one reserved attempt per intended send; no duplicate delivery claim after transaction retry; security failure cannot roll back authentication. HTML/plain-text templates and local preview satisfy the visual/compatibility contract below, with no real email sent.
- Security: no raw provider errors/API key/code logs or plaintext OTP persistence; ledger has finite reviewed retention.
- Commit scope: `feat(email): add budgeted transactional delivery adapters`.
- DoD: shared baseline plus failure matrix, template previews/review and sender verification checklist; no real email sent by automated checks. Controlled real-client delivery/rendering smoke remains a separate authorized production-activation prerequisite.

#### 06C.2 email visual and rendering contract (approved reference)

Visual reference: [design/auth/emailTemplate.png](../design/auth/emailTemplate.png). It is a design reference, not an email background or a full-message image. Preserve the centered composition, blue/gold institution-shaped UniCon logo, white background, dark heading, generous whitespace, large blue OTP inside a pale-blue rounded outline, blue divider and gold branded footer. Use Unicon exclusively in user-facing email copy, subjects, sender display name, footer and alt text; retain internal identifiers/cryptographic namespaces. Preserve visual hierarchy while reducing spacing/type size as needed for mobile; do not reproduce the reference's fixed canvas dimensions.

- Build one reusable base HTML layout for OTP, New Sign-in and Security Alert (session-compromise alert), with typed content/variant inputs. Share logo/header/container/divider/footer; put OTP or security details in variant content. Use semantic headings and presentation tables for email layout, fluid width with an approximately 600px maximum content width, inline CSS and system-font fallbacks. Do not depend on JavaScript, forms, flex/grid, external stylesheets or web fonts. Rounded corners may degrade gracefully. Any optional media queries are progressive enhancement; the inline baseline must work independently.
- OTP must be a single dynamic six-digit text node, preserving leading zeros. Apply visual tracking through CSS letter-spacing, not inserted spaces or one cell per digit, so selection/copy yields the original code. Never bake it into an image or log/persist rendered OTP content. No copy button or scripting is required.
- Replace the reference's expiry sentence with exactly: **This code is valid for 10 minutes from your initial request.** Use the same copy in plain text. Resend retains this wording and the original challenge expiry; do not imply another ten minutes after resend. Retain the safe-ignore instruction for unsolicited OTP email; security variants instead direct the user to review active sessions, with only approved safe sign-in details.
- Use only a dedicated logo image asset with explicit dimensions, safe configured HTTPS source and meaningful UniCon alt text; never embed the whole mockup. Reuse an existing suitable brand asset if available, otherwise prepare only the logo during the authorized implementation. Image-disabled rendering must leave heading, OTP, validity/security instructions and footer understandable. Avoid dependency on inline SVG/background-image support. Document asset hosting/versioning as part of sender deployment readiness; no public deployment occurs in this iteration.
- Each variant returns both HTML and plain-text bodies from the same validated input. Escape interpolated text/attributes, validate any configured link/image URLs, avoid untrusted HTML, tracking URLs and excessive personal data. Version layout/template/assets so bounded retries preserve byte-equivalent payloads and idempotency; no external rendering dependencies, React Email or template framework.
- Verify previews at narrow (~320/375px) and desktop (~600px) widths for no horizontal overflow, readable text/code and preserved hierarchy. Review image-disabled and long escaped-content cases plus all three variants. Record what was inspected; browser preview is not proof of Gmail/Outlook/Apple Mail rendering. Before production activation perform the separately authorized controlled email-client smoke with tracking disabled. Automated tests use Fake Adapter only and never send real mail.


06C.2 implementation checkpoint: unmounted Fake/native-fetch Resend adapters, reusable versioned HTML/plain-text templates, dedicated PNG brand asset, typed logo/provider-HTTP settings, durable emailDeliveries and authSecurityEvents, actual unique attempt/event indexes and transactional OTP request/resend orchestration are implemented. [EMAIL_DELIVERY.md](EMAIL_DELIVERY.md) is the canonical API/failure/runbook contract. All inner budgets/slot/ledger writes roll back together; provider calls follow confirmed commit. Initial total/class/personal caps and independent per-HTTP-attempt GCRA are enforced. Security events have a narrow future sign-in/revocation API, with no Session implementation or notification infrastructure. Known quota denial suppresses alerts safely; ambiguous outcomes never claim rollback or trigger blind re-send. A claimed sending row is not reclaimed automatically after crash. Same-attempt retries preserve the payload/ID; deliberate resend uses another attemptKey/deliveryId with the original OTP/expiry.

Verification: backend 311/311 database-free tests and 51/51 guarded replica-set integration scenarios pass, including concurrent reservation/deduplication, real unique indexes, budget headroom, rollback and unknown-commit side-effect control. Backend lint/format/typecheck/build and frontend lint/format/build pass (existing Vite chunk-size advisory); git diff --check passes. Synthetic local HTML/plain-text previews are exported by npm run email:preview. In-app browser discovery returned no connected browser, so interactive 320/375/600px/image-disabled visual review remains pending; structural/template assertions do not prove client rendering. No real delivery, runtime dependency/lockfile/CI changes, provisioning, HTTP mounting, User/Session creation, commit/push or 06D.1 continuation. Controlled mail-client smoke, domain/DNS/tracking/asset hosting and provider quota/reset checks remain production activation gates.

#### Owner-review follow-up (same 06C.2 iteration)

Overall email design approved by owner. Refine email-facing brand to Unicon, responsive OTP tracking (8px inline mobile fallback; 20px at min-width 480px), human-readable shared HTML/text UTC timestamps, and previews with a local PNG/index/real iframe viewports. Lifetime copy derives from saved original challenge timestamps; V1 remains fixed at 600 seconds. Version rendering as unicon-email-v2; never re-render an old attempt under changed payload semantics. v1 is unsupported/fail-closed while this foundation is unmounted, with no record mutation/migration.

Current operations acquire all limiter keys as one globally sorted bundle before business writes; request classification/time changes cause whole-transaction retry. Generic multi-call order safety is not claimed. Fake capture now has explicit count/byte limits and in-flight deduplication, no eviction and controlled reset. Provider burst ONE remains unchanged; a configurable burst TWO is a proposal awaiting review, with bounded post-commit waiting as an alternative, not an approved queue/retry policy. Technical reasoning and limits are in [EMAIL_DELIVERY.md](EMAIL_DELIVERY.md#owner-review-refinements-and-technical-findings).

Remote baseline acceptance: c64042c7830f058c423c2f1eab40843830735cb5, [run 49193114883](https://github.com/jjbacnis/UniCon/actions/runs/49193114883), three successful jobs; logs confirm 311 database-free / 51 integration passes. This does not certify uncommitted refinements. Local verification: 317/317 database-free tests and 54/54 guarded replica-set integration scenarios pass; backend lint/format/typecheck/build and frontend lint/format/build pass (existing Vite chunk-size warning). Preview export tests verify local PNG references, intentionally disabled fallbacks and actual iframe width wrappers. No connected browser was available for interactive inspection; refreshed visual details remain for owner review. git diff --check passes. No 06D.1, endpoint mounting, real emails, deployment, dependencies, commit or push in this follow-up.

### 06D.1 - Session creation and hard-limit serialization (implemented; awaiting owner review)

- Objective: implement transaction-aware session creation with a provable 20-session invariant.
- Scope: Session model, User write-fence operation, first/subsequent session permissions, scope/expiration and initial refresh-credential primitive.
- Dependencies: 06B.1, 06C.1; approved D10-D12; hardened C model contract is final, with no separate token-history model or unresolved architecture gate. Existing live User schema is augmented only with a harmless internal fence until 06G.1 identity cutover.
- Files/modules: modules/sessions/sessions.{model,service,policy}.ts, sessions.refresh-state.ts for bounded C state/transaction outcomes (create a separate helper only if useful; no refresh-token.model.ts), modules/users/users.session-fence.ts, hidden User sessionMutationVersion, tests and model contracts; existing User identity/password fields remain unchanged.
- Architectural decisions: serialize every session-membership mutation by incrementing User sessionMutationVersion before count/insert; count only unrevoked/unexpired rows; first registration session eligibility is an explicit creation outcome, never activeCount===0.
- Implementation tasks: Implement transaction-aware User fence, active count, Session insert, approved C initial canonical-body commitment, generation/epoch/keyId, eight-entry consumption ring and first-registration permission outcome. Commit the unsigned candidate before post-commit MAC emission; never sign a losing/rolled-back/unresolved candidate.
- Out of scope: endpoints, OTP verification integration, automatic eviction/support flow, P6 completion.
- Unit tests: full vs fixed onboarding expiration, first/subsequent managementAllowedAt, fail-closed status/scope, metadata/name bounds.
- Integration tests: 19→20 and 20→reject concurrent creations, expiry freeing capacity without TTL cleanup, revoke/create races, transaction rollback and first-session rule after all old sessions expire.
- Acceptance: never >20 live sessions; initial commitment/Session commit together, followed by signing only after confirmed commit; no bypass for missing devices; revoked rows retained logically; Session is the only current/recent credential store and ring stays ≤8.
- Security: User fence also serializes relevant status/onboarding changes; no password-independent public issuance route exists yet.
- Commit scope: `feat(sessions): enforce serialized session creation and permissions`.
- DoD: shared baseline plus documented lock order and hard-limit race proof.

Implementation checkpoint: [SESSION_CREATION.md](SESSION_CREATION.md) is the canonical implemented API/model/fence/signing contract. Explicit Mongoose/index readiness, strict creation/record policies, DB-time User serialization fence and hard 20-session count are implemented without TTL/eviction. The existing User model gains only hidden sessionMutationVersion; unmounted creation rejects legacy/missing P5 identity facts. First registration is proven by same-snapshot absence followed by a caller-owned same-transaction insertion callback, not an HTTP flag or activeCount. There is no User registration implementation/provisioning or identity schema migration here; tests use synthetic future-account fixtures. At most one Session per withCreation context; rejection/no-creation outcomes may commit. Guards abort partial creation failures even if callback code attempts to swallow an error.

Generation-zero candidates/commitments are prepared without HMAC inside transaction attempts. Only the confirmed winning result reaches private signing; losing/rolled-back/unresolved candidates have no signer/recovery API. Active key and a bounded monotonic issuance deadline are rechecked after commit. Post-commit failure retains the active counted slot, with no automatic revocation or session-limit bypass. Full rotation, JWT middleware, OTP orchestration, security emails and P6 scope elevation remain separate.

Verification: backend lint/format/typecheck/build and 326/326 database-free tests pass; 69/69 guarded Docker replica-set scenarios pass. Frontend lint/format/build pass with the existing Vite chunk-size advisory. Unit coverage includes independent commitment vectors/canonical encoding, policy/metadata/current-facts and storage bounds; DB coverage includes actual indexes, hard-limit races, first-registration proof, status/revocation ordering, rollback/retries/unknown commit, post-commit failure and actual server time. git diff --check passes. No production/development database operations, real email, dependency/lockfile/CI change, commit/push or 06D.2 continuation. Session retention/TTL remains explicitly unapproved, not silently chosen.

### 06D.2 - Access JWT and current Session/User middleware (implemented; awaiting owner review)

- Objective: provide P5 authorization without exposing it before cutover.
- Scope: HS256 15-minute JWT, strict claims and separate current actor/session context with scope policies and throttled lastActiveAt.
- Dependencies: 06D.1, 06A.1; approved D14 epoch contract. 06D.1 is implemented; D12 approval is complete. HTTP composition/cutover remains 06G.1.
- Files/modules: modules/auth/access-token.ts, future claims validation, middleware session authentication/scope policy, app/types/auth.d.ts, users account-facts projection and tests; retain live legacy middleware until 06G.1 composition swap.
- Architectural decisions: validate sub/sid/purpose/credentialVersion/iss/aud/iat/exp; current DB User+Session every protected request; full-only existing Event/admin routes; me and self-session operations allow onboarding. Bound token expiration by onboarding deadline.
- Implementation tasks: Implement issuance/claim validation, projected current facts, route-scope policies and conditional activity timestamp writes.
- Out of scope: localStorage/frontend changes, cache/Redis, mounted P5 routes or Event business redesign.
- Unit tests: malformed/invalid/expired/wrong algorithm/issuer/audience/purpose/ID, current permissions and precise error codes.
- Integration tests: revoked session with unexpired JWT, inactive/deleted user, onboarding blocked from Events/admin listing; activity write at most once per five minutes.
- Acceptance: no mutable identity/permissions in JWT; missing context is internal error; no refresh-on-any-401 contract.
- Security: refresh/session mutations serialize on Session; request checks describe revocation linearization and cannot cancel a request already authorized before commit.
- Commit scope: `feat(auth): validate access tokens against current sessions and accounts`.
- DoD: shared baseline plus explicit route-scope matrix ready for cutover.

#### 06D.2 approved session-level plan and implementation record

Baseline: 06D.1 commit 8b9b0bf; clean workspace at planning start. The owner approved implementation and the review requirements below; HTTP cutover remains out of scope. Retain existing legacy middleware/claims and active routing, User model/passwords/qrToken and frontend behavior.

1. **Align Session deadline semantics.** P6's approved same-Session transition retains the original onboarding deadline for history. 06D.1 currently requires null for full scope in its record schema, active-count predicate and management policy. In this iteration, permit null or a valid historical original onboarding deadline for full Sessions, and apply that deadline only when scope is onboarding. Full validity/count/management use current scope, idle expiry and current User/Session eligibility. Preserve existing creation defaults (full=null; onboarding=fixed 24h), IDs/cooldown and hard-20 fence. Add regressions for full Sessions with a past retained onboarding deadline, including active count/management. This supplies a consistent foundation, not a P6 completion/elevation flow.
2. **Access JWT component.** Add unmounted issuer/verifier using existing jsonwebtoken/Zod and injected validated JWT secret/issuer/audience/policies. Claims are exactly sub/sid/purpose(onboarding|full)/credentialVersion/iss/aud/iat/exp. HS256 only, IDs/epoch/NumericDates strictly bounded, no mutable account/permission/profile data or legacy claims. Bound expiration by 900s and remaining applicable Session deadline, with safe integer-second rounding/expiresIn. Credential issuance belongs after confirmed business commit; unresolved/rollback outcomes never issue. Do not couple this to an HTTP handler or implement refresh consumption. Specify trusted time inputs and error precedence explicitly; DB-authority time remains mandatory for Session deadlines/activity, and JWT time checks must be consistent with issuance and never use client time.
3. **Current-facts loading.** Add a narrow P5 loader for Session + matching User, with inclusive projections and explicit binary handling only where needed (ordinary bearer auth does not need refresh digest/ring). Validate Session ownership versus sub, credential epoch and purpose versus current Session scope, revocation/deadlines and User status/onboarding/admin facts. Load facts once/request, reuse for authorization; no per-request User write fence/read transaction/cache. A full Session requires completed onboarding. An older onboarding Session does not automatically become full merely because another Session completed User onboarding.
4. **Separate runtime contexts.** Proposed temporary coexistence: keep legacy req.auth untouched; add typed req.accessAuth for P5 verified claims and req.authSession for current Session facts, while reusing req.actor for DB-derived current-account authorization. Avoid a permissive legacy/P5 union or fallback. Context names can be finalized during review; remove legacy wiring only at 06G.1. Missing required runtime context is INTERNAL_ERROR.
5. **Unmounted middleware and route-scope policies.** Strict bounded Bearer extraction, safe signature/algorithm/issuer/audience/shape checks, precise malformed/invalid/expired classifications and current-state loading. Invalid/forged credentials never gain an expired-valid-token classification or actor context. Storage failure remains a safe availability error, not a JWT failure. Supply require-full and self-session/management scope boundaries, reusing current admin/owner policies. Protected resource/admin test routes require full+completed onboarding; me/self-session operations permit onboarding; other-session management additionally requires backend cooldown permission. No production route is switched.
6. **Throttled activity.** Guard lastActiveAt updates atomically at configured intervals of at least 300s using DB time and current Session predicates. Parallel requests perform at most one accepted activity touch at the boundary. Never move time backwards, extend idle/onboarding expiry, reset sign-in/cooldown or alter refresh/epoch state. A concurrent revocation must not be undone. Activity telemetry is not a permission to skip authoritative User/Session checks; define safe storage-failure behavior in tests.
7. **Verification and documentation.** Unit tests cover exact claims, algorithm/signature/issuer/audience/purpose/epoch, exp bounds/rounding, malformed vs forged-expired distinction, safe errors and permission matrix. Guarded replica-set tests cover missing/mismatched/revoked/expired Session, inactive User/current role changes, old epoch/scope after a synthetic P6-style state transition (no completion endpoint), onboarding blocked from resources/admin even when admin=true, retained historical deadline compatibility, touch concurrency and revoke/touch ordering. Use isolated test harness routes only, preserve network/database guards and fake-only/no email. Run backend tests/lint/format/typecheck/build, frontend lint/format/build and git diff --check. Update OpenAPI annotations/architecture/backend README with implemented versus unmounted status and a route/error matrix.

Owner review requirements incorporated into 06D.2:

- **Consumer inventory:** inspect all existing src consumers, not just the new middleware. Current conflicting full-scope conditions occur in sessions.model.ts (record refinement), sessions.service.ts (active-count predicate) and sessions.policy.ts (canManageOtherSessions). Also review the Mongoose field definition and creation defaults. A full Session may retain its original onboardingExpiresAt as history; it must still count toward 20, remain eligible after that past date and receive management permissions after the ordinary cooldown. The retained date must never limit a full JWT's expiration or activity touch. Onboarding scope still enforces both its fixed deadline and idle expiry. Cover all three existing consumers with regressions.
- **JWT enforcement applies to verification as well as issuance:** explicitly require HS256, exact issuer/audience and all approved claims with strict types/unknown-claim rejection. Validate nonnegative integer NumericDates, exp > iat, exp - iat <= the configured maximum (currently 900s), and iat not ahead of trusted current time. Do not silently introduce future-iat leeway; any tolerance requires explicit policy review. Reject missing claims, wrong purpose/epoch bounds, oversized lifetime and forged-expired tokens safely. JWT purpose and credentialVersion must equal current Session scope/epoch; a valid old onboarding token must never inherit new full permissions. No admin/status authority from JWT, even if signed; role/status changes come from current Mongo facts.
- **Minimal authorization schema/projections:** use a dedicated projected Session-auth facts validator, not the full SessionRecord schema (which requires refresh state). Fetch only fields required for identity, scope/epoch, validity, permissions and activity; no currentTokenDigest/currentRefreshKeyId/recentConsumptions/random credential material, password fields or unnecessary profile data. Use explicit inclusive User/Session projections and query-level regression assertions, not merely response filtering. Current req.actor permissions remain database-derived. Normal refresh-generation changes within the same scope/epoch must not invalidate Access JWTs or require reading refresh state.
- **Atomic activity race contract:** activity updates match current Session ownership, credentialVersion/purpose, unrevoked state and unexpired applicable deadlines at the WRITE using DB time. Only lastActiveAt may change, monotonically and at most once per configured interval. No write to idleExpiresAt/onboardingExpiresAt/createdAt, current refresh fields/ring, mutation/credential versions or managementAllowedAt. If another touch wins, treat it as already recorded; if revoke/expiry/epoch change wins, do not update that stale Session. Distinguish a harmless not-due/concurrent-touch outcome from lost eligibility; do not interpret a generic zero match as authorization success. A bounded narrow Session recheck may be needed on a lost predicate; do not reload full User/refresh documents or claim cross-document serializability. Normal auth loads projected facts once; any exceptional recheck must be explicit and minimal.
- **Required race/negative tests:** simultaneous due touches, revoke committing before a paused touch, expiration between authorization read and touch, epoch/scope change versus touch, and no lost-field overwrite when refresh state changes concurrently. Assert unchanged expiration, refresh digest/ring/key/generation, credentialVersion, management cooldown and sign-in time after successful/rejected touches. Valid-signed future-iat/overlong/missing-claim tokens must be rejected independently of signature validity. Old onboarding credentials after synthetic same-Session full elevation are denied; no P6 completion implementation is included.

Expected files: modules/auth/access-token.ts and a focused P5 claims validator if useful; middleware/session-authenticate.ts and scope-policy middleware; modules/sessions narrow current-facts/activity helpers plus the small deadline corrections above; users narrow projected P5 account facts; app/types/auth.d.ts; scoped unit/integration tests and documentation. Prefer reuse over general authorization/DI/repository frameworks. No new runtime dependency is expected.

Acceptance: valid P5 JWT alone never bypasses current account/Session state; revoked Session is denied on subsequent protected requests even before JWT expiry; old epoch/purpose cannot elevate; current roles are read from DB; malformed/invalid/expired are safely distinct; at most one activity touch per interval without expiry renewal; full retained-deadline Sessions remain counted and authorized under full rules; legacy endpoints and both builds remain operational. Request checks cannot retroactively cancel work already authorized before revocation/status commit; sensitive mutations still need their own approved transactional predicates.

Out of scope: refresh rotation/grace/reuse/key migration (06E.1), logout/revocation endpoints (06E.2), Sessions management APIs (06E.3), live OTP/User/Session orchestration (06F.2), cutover/password removal (06G.1), onboarding completion (P6), frontend auth/localStorage changes (P7), notifications/UI (P13), real mail/provisioning/deployment. Do not automatically commit/push or begin 06E.1.

06D.2 implementation checkpoint: [ACCESS_AUTHORIZATION.md](ACCESS_AUTHORIZATION.md) records the JWT/time/error matrix, projected facts, runtime contexts, historical deadline correction and touch linearization. Exact HS256 P5 claims, future-iat/max-lifetime checks and bounded issuance are implemented without changing active legacy tokens/routes. User/Session are loaded through dedicated inclusive projections, with no refresh material/password/profile content or per-request transaction/cache. req.accessAuth/req.authSession coexist separately with legacy req.auth; req.actor remains DB-derived. Scope/epoch/ownership/status/deadlines are checked before context publication. JWT time uses the trusted DB sample, with explicit state-before-JWT-time error precedence. The pure issuer is not a login/recovery endpoint and must be invoked after confirmed business commit by future orchestration.

All existing historical onboardingExpiresAt consumers are aligned: full schema/active count/management/JWT/activity ignore that retained deadline as an expiry limit; onboarding still enforces it. Creation defaults and the hard-20 User fence remain unchanged. Activity uses a conditional current-state write and changes only lastActiveAt; a zero match gets one narrow Session reread to distinguish a winning touch from revoked/expired/changed credentials. No expiry/version/cooldown/refresh-state mutation or full-record overwrite occurs.

Verification: backend 335/335 database-free tests and 78/78 guarded replica-set scenarios pass; backend lint/format/typecheck/build and frontend lint/format/build pass, with the existing Vite chunk-size advisory. New real-DB scenarios prove current role/status changes, retained-history compatibility with the 20 limit, old onboarding epoch isolation, exactly one modified touch among 20 simultaneous due calls, revoke/expiry/scope/epoch loss before a paused touch and preservation of concurrently changed refresh state. Unit tests assert explicit query projections, safe DB failure, strict claims and time/code boundaries. Synthetic qrToken fixtures preserve the actual legacy unique index. Existing safety guards remain active. No real email, development/production provisioning, dependency/lockfile/CI change, commit/push or 06E.1 continuation. Results are local, not a new remote CI claim.

### 06E.1 - Atomic refresh rotation and reuse detection (implemented unmounted; awaiting review)

- Objective: enforce one-successor rotation and bounded conflict behavior.
- Scope: approved hardened-C current commitment/authenticated sequence/consumption proof, transactional predicates, five-second grace, targeted compromise revocation and event identity; no assumed historical-token collection.
- Dependencies: 06D.1-06D.2, 06C.2; approved D12/D13/D17; use C only, with all issuance/classification/grace/key-lifecycle and concurrency obligations from the D12 annex.
- Files/modules: modules/sessions/refresh.service.ts, refresh-credential.ts canonical parser/commitment/MAC helper and Session-contained refresh state, session policy/service, security-event boundary, tests/OpenAPI. No public change to cookie opacity/response shape.
- Architectural decisions: current body commitment + authenticated sequence, User→Session transaction fences/CAS, explicit commit outcomes and no cookie on conflict. Atomically update bounded Session state; sign the exact unsigned candidate only after confirmed commit. Preserve every live entry in the eight-entry/five-second ring; defer rotation if full. Apply 90-day signing rotation/35-day retired verifier retention and emergency incident revocation/OTP. No history collection or raw credential recovery.
- Implementation tasks: implement approved C atomic rotation/classification, key/ring semantics, no-successor conflict and targeted revoke/event; apply the entire [D12 test matrix](D12_REFRESH_TOKEN_REVIEW.md#required-correctness-and-security-test-matrix), including accepted compromise limitations.
- Out of scope: raw-successor recovery, automatic multi-session revoke, frontend coordination or endpoint mounting.
- Unit tests: individual grace boundaries, canonical parser/numeric bounds, equal-length MAC/commitment handling, key cutoff, current-vs-uncommitted candidates and no cookie mutation on conflict. Never evict live grace entries; unknown/removed keys cannot target a Session.
- Integration tests: concurrent refresh one successor; rollback/unknown commit outcome; revocation racing rotation; stale token before/after grace; retired-key removal becomes invalid without arbitrary revocation; C must cover multiple consumptions within grace, post-commit signer order, losing/rolled-back/unknown-commit candidates and key compromise.
- Acceptance: 409 issues no credentials/cookie; proven older reuse revokes only known affected session; revoked state cannot be resurrected.
- Security: reuse timestamp is DB-authoritative consumedAt; alerts deduplicated by security event; no network side effects in transaction.
- Commit scope: `feat(sessions): rotate refresh credentials with scoped reuse detection`.
- DoD: shared baseline plus all approved C issuance/classification/key-lifecycle requirements and full race/error matrix, without false claims of indefinite history detection.

#### 06E.1 detailed session plan (owner-approved; implemented unmounted, awaiting review)

Baseline: 811c050 on chore/project-setup, clean at planning start. The owner authorized this plan and implementation. D12/D13/D17 product architecture remains approved; the implementation choices below are now recorded in REFRESH_ROTATION.md. Keep this as the existing 06E.1 iteration, with three sequential internal review steps, not a whole-block commit. No HTTP handler/router mount, cookie write, legacy cutover or 06E.2/06E.3 expansion.

**Step A — protocol and shared commit gate.** Generalize the current initial-only sessions.refresh-state helpers into a canonical r1 parser/body commitment/MAC verifier/unsigned candidate builder. Retain exact domains, deployment audience and generation-zero vectors; initial epoch remains 1, general epoch is 1..2^32−1, generation 0..2^32−1 and secret/MAC each canonical 32-byte unpadded base64url. Limit token to 256 ASCII bytes, exact seven fields, no numeric coercion/leading zeros/algorithm selection. Authenticate MAC with allowlisted independent key and equal-size timingSafeEqual before any target Session lookup or per-session admission. Current commitment comparison is separately constant-time. Extract a small feature-local shared post-confirmed-commit issuance path used by creation AND rotation; do not expose a public sign/finalize API for arbitrary/ambiguous bodies or introduce a generic transaction framework. A transient attempt may prepare but never sign; unknown commit retries only commit. Regression-test initial issuance unchanged.

**Step B — atomic rotation.** Unmounted service accepts credential plus trusted client IP (future handler passes reviewed req.ip after browser/syntax guards). Own outer refresh-IP admission separately; then authenticated Session locator read supplies User ID. Reserve one complete inner Session policy bundle before User → Session writes. Use a dedicated refresh facts projection with required commitment/ring/epoch/key/deadlines; do not widen ordinary bearer projections or read password/profile documents. Acquire current User fence and current Session predicates; revalidate scope/User eligibility without implicitly elevating onboarding. CAS matches id/User/epoch/generation/current commitment/current key/active expiry/mutation state. Commit generation+1, new secret commitment/current active key, lastRotatedAt/lastRefreshedAt, full idle extension or fixed onboarding cap, live grace ring and mutationVersion together. Preserve id/name/createdAt/managementAllowedAt/credentialVersion and concurrent activity. No second Session/slot, eviction or token-history collection. Emit successor HMAC and Access JWT only after confirmed commit; return internal credentials only on success for future cookie assembly. A post-commit signing/JWT/deadline failure can strand a counted Session; no recovery from digest or consumed credential.

**Step C — classification, containment and delivery.** Implement the complete D12 matrix, including historical retained-key proof only under the C1 issuance invariant, exact ring-digest evidence, previous/future epochs and generations and known-key forgery limitations. Current-generation matching commitment may rotate; current mismatch/future/malformed/unknown-key/old epoch never revoke. Matching lower-generation live ring entry gives REFRESH_CONFLICT through its own inclusive consumedAt+5s; mismatch inside ring is invalid without revoke. Proven lower generation outside live grace revokes ONLY that Session under the same User → Session transaction and inserts unique Session+sessionCompromise Security event. Repeated revoked/reused requests do not duplicate events. Return a committed transaction outcome, then map the safe error and attempt best-effort security delivery outside commit. Normal rotation creates no new-sign-in alert. A small internal logical-revocation primitive is necessary here; 06E.2 later reuses it for explicitly authorized user commands.

**Grace-ring invariant.** Retain all live entries, prune only entries with consumedAt+5000ms < current trusted time, append the consumed generation with its own actual consumption timestamp. No unconditional slice/eviction. At capacity eight, reject before consuming current credential with 429 and Retry-After to the first safely removable entry (inclusive boundary means removal strictly after its deadline). Validate structural consistency/order/digests and detectable clock/corruption errors before historical classification. Absence from ring is evidence of outside grace only while complete-live-ring/C1 assumptions hold. Test several rotations within five seconds under a validated larger test burst; do not disable policy-capacity guards or claim the default burst two permits arbitrary many immediate rotations. Sequence exhaustion fails closed without wrapping, scope reset, auto-eviction or new token issuance.

**Key lifecycle.** One active signer; retained verifier keys never selected for emission; next successful refresh migrates the current key. Preserve 90-day signer rotation, 35-day retired retention after final permitted emission, at most three configured refresh keys including staging, emergency verifier removal/revocation and no historical recognition after key retirement. This iteration implements protocol/configuration validation and tests/runbook, not a scheduler, key provisioning or automatic incident revocation command. Emergency fleet/session revocation remains an explicitly authorized operational action, never an automatic session-limit workaround.

**Implementation files.** Expected modules/sessions/refresh-credential.ts and refresh.service.ts; existing sessions.refresh-state/service/model/policies; a narrow feature-local shared issuance helper and logical revocation helper only if they avoid duplication; small refresh-specific config/key lifecycle support; separate durable Security-event writer/readiness in shared/email where necessary; unit/integration tests, OpenAPI annotations and canonical refresh runbook. Reuse existing rate limiter, User fence, current account policies, Access issuer and delivery adapters. No runtime dependency/Redis/cache/queue/worker/event bus/DI/repository layer.

**Reviewed implementation details (implemented in this iteration):**

| Detail | Evidence / concern | Recommended proposal |
| --- | --- | --- |
| Staged refresh verifier | Current shared keyRingSchema requires lastSignedAt for every non-active key, so it cannot truthfully represent a not-yet-used staged key | Refresh-specific extension retaining activeKeyId as sole signer selector: optional staged:true on non-active entries only, with no lastSignedAt; retired non-active entries require real lastSignedAt; active entry permits neither. Cap all entries at three, leave OTP schema unchanged. Update examples/parser/tests, never fabricate retirement timestamps. Exact JSON shape is implemented and tested |
| Time at consumption | Existing limiter reservedAt precedes the Session write; using it as consumedAt can misrepresent the approved guarded-consumption timestamp or allow expiry during waiting | Use MongoDB as sole authoritative source. Pin one $$NOW at the actual guarded Session mutation for expiry, ring pruning/append, lastRotatedAt and new idle deadline. Admission has its earlier DB reservation instant; document that distinction in the D12 implementation clarification. Grace classification must use fresh trusted operation time, not HTTP receipt/client time. Fail without revoke on detected rollback/uncertainty; do not extend grace using later rotations or frozen retry timestamps |
| Inner admission on rejection | Conflict/replay errors thrown inside transaction could refund the Session request limit or roll back compromise revocation | Return typed outcomes and map after commit. Recommended: admitted authenticated conflict/invalid/reuse/ring-capacity decisions retain request-budget/fence spending; throttled outer IP remains spent, denied inner bundle rolls back. This spending contract is explicit in REFRESH_ROTATION.md. Rate denial precedes rotation/containment; do not silently bypass an exhausted Session limit for reuse containment |
| Security-event readiness | Current email.recordSecurityEventInTransaction calls email.ready, which verifies both delivery/event infrastructure | Separate event-only persistence/readiness from email adapter/ledger/sending quotas. Durable compromise event and targeted revoke commit together; mail delivery readiness/budget/provider failure after commit cannot undo them. Missing mandatory event integrity still fails core readiness safely. No notification framework/worker |
| HTTP/issuance boundary | Shared refresh cookie may already contain a successor while another request returns conflict; arbitrary finalize would break C1 proof | Services return explicit outcomes and no HTTP headers. Future handlers set cookie only after full successful commit/signing, never set/clear on any refresh error; no credentials on conflict/consumed input. Keep no public signer/recovery API and share the creation/rotation gate |

Time review must additionally pin exact 5s/+1ms boundary behavior, retries/commit latency, conservative clock-regression handling and full/onboarding expiry DURING a paused transaction. Genuine delayed duplicate requests classified after the five-second horizon can be treated as reuse under the approved policy; measure/test this availability trade-off rather than silently making grace request-receipt-relative. Do not promise five seconds after response receipt. Existing no-absolute-full-lifetime and hard-20/lost-response semantics remain unchanged.

**Test and acceptance matrix:**

- Unit: full canonical/numeric/size/base64 rules; independent HMAC/commitment vectors and timing-safe length guards; current/mismatched/future/old-epoch/retired-key classifications; ring boundaries/capacity; fixed versus sliding deadlines; safe errors/outcomes; key staging/expiry/compromise and post-commit gate. JWT output follows exact existing 06D.2 claims/expiry without mutable data.
- Guarded integration: first D1 credential rotates; one successful successor among concurrent submissions; immediate duplicate 409 without credentials/cookie instructions; multiple live consumption timestamps and ring-full rejection; consumed reuse after grace and outside ring targets only one Session; key-only current forgery cannot authenticate, forged historical outside-ring targeted DoS remains an explicit accepted limitation; unknown/removed key never target-looks up/revokes; previous epoch after synthetic P6 state change never triggers theft; current key migration and inactive expiry; concurrent revoke/suspend/rename/activity versus rotation; business/event failure rollback; unknown commit/retry/losing candidate/no pre-commit MAC; post-commit failure/lost response/hard-limit accounting; clock reversal and expiry during paused write; failed/suppressed Security delivery without rollback/duplicates.
- Cookie outcomes are tested as service/adapter instructions or isolated harness only; no production handler is mounted. Reuse concrete initial policies 6/minute burst two per Session and 120/minute burst twenty per IP, with frozen time/larger validated policies only for specific ring experiments. Preserve real indexes and network/database guards; Fake-only/no real mail; no production provisioning.
- Final gate: backend full tests/lint/format/typecheck/build, frontend lint/format/build, git diff --check and documentation consistency. Existing legacy auth and bearer authorization projections remain operational. No commit/push or next iteration automatically. One reviewed 06E.1 commit remains the default scope; if implementation size warrants separate commits/subsessions, agree boundaries before proceeding rather than expanding the block silently.

#### 06E.1 implementation checkpoint — awaiting owner review

Implemented the approved detailed plan above in unmounted services. [REFRESH_ROTATION.md](REFRESH_ROTATION.md) is the concrete protocol/admission/time/key/error/runbook contract. Creation and rotation share an attempt-scoped candidate/confirmed-commit gate with a majority committed-current proof and private MAC emission; no ambiguous candidate can be recovered through a later call. Session-contained state remains bounded, with eight individual five-second grace entries and no new collection/schema/index/dependency. Refresh-specific staged keys are supported without changing OTP key configuration. Independent Security-event readiness permits transactional compromise containment even if the mail ledger/transport is unavailable; best-effort post-commit delivery never undoes it.

Admission uses separately committed outer IP and one inner Session bundle before User → Session. Admitted classification outcomes commit budget/fence spending before safe error mapping; denied inner reservations and malformed eligibility/integrity failures roll back their transaction. Post-review correction: expected ACCOUNT_INACTIVE and verifier expiry after admission commit inner spending as typed rejections. No exhausted-limit containment bypass. Actual guarded update time, distinct from earlier admission time, controls expiry/prune/consumption/sliding extension; detectable rollback denies without revoke. Full historical onboarding deadlines remain nonbinding. Existing Access JWTs keep their same-epoch validity; scope/epoch/identity/cooldown/activity are not overwritten. No 06E.2 logout or user-management endpoint, P6 completion, OTP integration, live cookie writer, real mail or key provisioning is added.

Verification: 343/343 database-free tests and 96/96 guarded replica-set integration scenarios; backend lint/format/typecheck/build and frontend lint/format/build pass (existing Vite chunk-size advisory). New tests prove concurrent one-successor rotation, individual grace boundaries/multiple rotations/ring full, retained-key limits/accepted forgery DoS, current and old-epoch rejection, event rollback/ledger independence, fresh loser candidates, confirmed versus unresolved commit signing, deadline/lost-response slot preservation, actual mutation-time expiry, clock rollback, fenced revoke/suspension against stale snapshot, rename/activity preservation one containment event/delivery callback under concurrent reuse, default B2 admission spending and 100 rotations without history growth. Existing network/database guards and real indexes are preserved. These are local correctness results, not remote CI/load/deployment acceptance. No commit/push or next iteration is automatic.

### 06E.1 post-review correction — spending and final issuance (awaiting review)

Known inactive-User refusals and verification-key retention expiry after admission now commit the inner request/fence spending; storage/integrity/time uncertainty still rolls back. Shared commit gate exposes a time-only request-bound check, never a signer/finalizer. Refresh applies it through authorization loading and final JWT signing/return. The entire monotonic authorization duration is conservatively charged against the effective Session deadline before/after signing and returned expiresIn, while JWT iat/exp retain trusted DB time. Committed state is never rolled back/reissued on post-commit failure. See REFRESH_ROTATION.md for exact boundary/remaining race limits.

Verification: 344/344 database-free tests, 102/102 isolated replica-set scenarios; backend lint/format/typecheck/build, frontend lint/format/build and git diff --check pass. New cases assert real spending versus rollback, cutoff crossing, all post-commit phases, final expiry/remaining duration and observed eligibility changes. These are local checks, not a new remote acceptance claim. No 06E.2, endpoints, credentials recovery, dependency/CI change, real mail or provisioning; commit/push awaits owner authorization. Suggested commit: `fix(sessions): preserve admission spending and bound final credential issuance`.

### 06E.2 - Logout and session revocation service

- Objective: make revocation idempotent and authoritative even after access-token expiry.
- Scope: logout credential resolution, own/other/revoke-others commands, current-session cookie clearing and concurrent mutation fencing.
- Dependencies: 06E.1, 06A.2; D13 logout/reuse semantics reviewed.
- Files/modules: modules/sessions/sessions.service.ts, sessions.policy.ts, modules/auth logout service/controller primitives, tests/OpenAPI.
- Architectural decisions: use active current refresh credential for cookie logout; invalid/consumed logout credentials cause no arbitrary revoke; Bearer self-revoke is separately authorized; logical revocation under User then Session lock order.
- Implementation tasks: Implement credential-proven logout, self/other/revoke-others predicates and matching-cookie clearing without arbitrary revocation.
- Out of scope: physical deletion, support recovery, automatic cleanup eviction or mounted endpoints.
- Unit tests: owner/cooldown permissions, invalid logout idempotence, current-cookie match rule.
- Integration tests: expired JWT+valid refresh logout, repeat logout 204, foreign/unknown identical result, self-revoke under cooldown, concurrent rotation/revoke-others rollback and no resurrection.
- Acceptance: new protected requests reject revoked session; logout clears the submitted cookie with matching attributes; unrelated session cookie is not cleared by Bearer-only commands.
- Security: consumed credential does not become a revocation capability; logout CSRF protection remains required.
- Commit scope: `feat(sessions): implement idempotent logout and logical revocation`.
- DoD: shared baseline plus revocation linearization tests.

#### 06E.2 approved three-step execution plan

Owner approved the three sequential steps and clarifications on December 15, 2026. Baseline: 066a473 on chore/project-setup; 344 database-free/102 integration tests. At the Step 1 kickoff only Step 1 was authorized. Step 2 is now separately approved below; Step 3 is now separately approved below; no public route mounting, legacy cutover, frontend, provisioning, dependency/CI change or automatic commit/push.

1. **Common revocation mechanism (accepted).** Generalize session-revocation.ts into a caller-transaction-only guarded single-target mutation with a narrow projection, bounded reason allowlist, DB-authoritative expiry/time, epoch/version CAS and terminal no-op outcomes. Preserve the first revocation timestamp/reason and every unrelated Session field. The caller must acquire User fence first and own authorization/proof; this low-level mechanism is not a client-callable authorization API. Adapt existing proven-reuse containment to reuse it without changing its event/transaction/error semantics. No logout credential resolver, cookie decision, self/other/revoke-others command or controller is implemented in this step. Tests cover one mutation, terminal/ownership/time boundaries, rollback/unknown commit and actual primitive versus rotation/activity races. Proposed commit: `refactor(sessions): share guarded logical revocation mechanism`.
2. **Credential-proven logout (finally accepted; implemented unmounted).** Reuse strict authenticated refresh parsing/current commitment/epoch proof; no refresh request budget. Expired Access JWT does not block cookie logout, and no valid Bearer is mandatory. Invalid/unknown/consumed credentials cannot authorize revocation. Repeated ordinary logout is idempotent. Never convert storage failure or unresolved commit to 204 or cookie clearing. Future browser handler uses existing Origin/client/body guards and cookie profile; isolated HTTP testing only, root router stays legacy. No compromise event/email for logout.
3. **Bearer revocation commands (implemented unmounted; awaiting review).** Current self, owned other and all-other commands revalidate current actor eligibility, Session scope/epoch/ownership and management permissions inside the fenced transaction using DB time, not request flags or stale actor facts alone. Self-revoke requires no refresh cookie and ignores management cooldown. Other/revoke-others require full scope and elapsed cooldown; admin has no ownership bypass. Return safe transport instructions only after confirmed commit, never clear an unrelated cookie. Ordinary user revocation emits no compromise event/email.

**Cookie identity.** Never trust parsed/unverified cookie sessionId as a matching-cookie proof. MAC plus current epoch/commitment/state must establish identity before any bearer-command cookie-clearing instruction. Missing/invalid/nonmatching cookie cannot block a separately authorized Bearer self-revoke. Cookie logout and Bearer self-revoke remain distinct authority paths. Cookie clearing is a post-confirmed-outcome transport operation, not a primitive side effect; storage/ambiguous failures return errors without clearing.

**Target terminal semantics and precedence (Steps 2–3 contract).** For Bearer commands first validate the request envelope, then revalidate current actor eligibility, current Session ownership/scope/epoch/deadlines, then required other-session management permission, and only then resolve the target constrained by caller userId. Unknown and foreign IDs both map to SESSION_NOT_FOUND, with no ownership-specific lookup/error. A known owned target already revoked or expired is a successful no-op after those caller/permission checks; do not rewrite first revokedAt/reason or physically delete/mark an expired record. Thus restricted callers still receive SESSION_MANAGEMENT_RESTRICTED even for terminal/unknown other targets, uniformly; an invalid current caller cannot use a terminal target to bypass authorization. Repeating Bearer self-revoke from an already revoked current Session still fails current authentication; cookie-logout idempotence is separate. Primitive internal terminal outcomes are not public DTOs. Missing/invalid credentials in ordinary logout can be idempotent only when absence/invalidity is established safely, not when required storage is unavailable or commit uncertain.

**Revoke-others linearization (Step 3).** All eligible other Session revocations execute in ONE transaction under the same stable User fence as creation. Revalidate caller and use one reviewed DB-time membership cutoff; do not parallelize commands on the ClientSession or call separate single-target transactions. Creation serialized/committed before that fenced snapshot is included if active and not current; creation serialized after revoke-others is not included and may survive. Stale contenders retry from a fresh snapshot. This is not a promise to revoke future logins or every Session existing by HTTP response time. Caller remains active, no new slot/eviction/bypass. Fenced suspension, refresh and scope elevation obey the same order.

**Logout/rotation ordering.** Logout-first makes subsequent rotation fail. Rotation-first consumes the submitted old credential, which then cannot authorize revocation of its successor; cookie clearing may strand an inaccessible active slot, with no recovery/eviction/hard-20 bypass. Bearer self-revoke is generation-independent within its currently valid epoch. P7 browser coordination reduces this race but backend never grants consumed credentials extra authority.

**Acceptance for current Step 1.** No HTTP/cookie/credential issuance or new user command. General helper touches only revokedAt/revocationReason/mutationVersion on an active owned matched row; read/current-state comparisons and write-time expiry prevent stale overwrite/resurrection. Terminal no-ops preserve history. The existing refresh containment wrapper still maps unexpected predicate/terminal changes to bounded transaction retry and keeps revoke + unique compromise event atomic. No provider/event side effects belong inside the generic helper. Existing 06E.1 grace/issuance/admission/key/hard-20 invariants and legacy auth remain intact. Full backend correctness/quality suite, guarded isolated DB tests, frontend quality/build, documentation and git diff --check complete this step; stop before Step 2.

#### 06E.2 Step 1 implementation checkpoint — accepted

Only the common caller-transaction mechanism is implemented; [SESSION_REVOCATION.md](SESSION_REVOCATION.md) defines its narrow projection, internal outcomes, authority preconditions and strict refresh adapter. Session CAS writes exactly three fields, preserves terminal history, checks fresh MongoDB time/expiry and epoch/version, and propagates predicate/storage failures to the existing bounded coordinator. No logout/cookie handling, user command, bulk revocation, current-actor management gate/controller or new HTTP response is implemented in this step. Their approved behavior is recorded above for Steps 2–3, not claimed as tested functionality.

Verification: 349/349 database-free tests and 110/110 guarded replica-set integration scenarios pass. Backend lint/format/typecheck/build and frontend lint/format/build pass; existing Vite chunk-size advisory remains. Real indexes are awaited before races. New tests cover narrow query/update boundaries, known terminal/unknown/foreign behavior, first-history preservation, concurrent primitive revoke, rollback/unknown commit, expiry between read/write, concurrent name/activity preservation and actual non-injected MongoDB time. Existing refresh race fixtures now use the real primitive before refresh admission's User fence and after rotation commit/majority proof; 06E.1 containment/event/issuance/key/grace/admission regressions remain passing. Initial integration attempt could not reach the stopped Docker daemon; after the owner started Docker, the unchanged guarded runner passed. No guard bypass, alternative database, real mail/provisioning, dependency/CI change, commit/push or Step 2. Local results are not remote CI acceptance.

Proposed commit: `refactor(sessions): share guarded logical revocation mechanism`. Stop for owner review; Step 2 still requires separate approval.

#### 06E.2 Step 2 approved implementation plan

Owner accepted Step 1 and reports successful remote CI for c467010 (no run ID supplied; not independently verified here). Owner now authorizes Step 2 only. Step 3, main-router mounting, legacy/frontend changes, provisioning, real email, dependency/CI changes and automatic commit/push remain out of scope.

Implement credential-proven cleanup logout service plus unmounted browser HTTP adapter. Separate logout User policy accepts active/suspended/deleted only with valid required normalized identity/status/admin/onboarding facts; unknown/malformed facts and orphan Session lacking a required User fence fail AUTHENTICATION_UNAVAILABLE 503, without cookie clearing. No relaxation of other authentication eligibility. Invalid/absent/ambiguous duplicate refresh cookies safely produce 204 + configured clear without choosing one value or authorizing revocation. Valid MAC with unknown Session safely resolves absence through storage; stored target facts must be validated before terminal success. Bearer/its expiration never gates cookie logout.

Preserve canonical authentication and MAC-before-target lookup. authenticateRefresh requires DB-authoritative time: sample MongoDB time independently of target and limiter reservations, retain inclusive lastSignedAt+35-day boundary, then recheck key/time/current epoch/generation/key/commitment inside User → Session transaction. Detect observed clock rollback and malformed dates as availability failure. Current authenticated proof alone authorizes generic reason=logout revocation; consumed/old epoch/fabricated current mismatch never invokes compromise/reuse classification or Security event/email. Already terminal/current proof outcomes retain original dates/reason and never issue credentials.

Reuse the existing bounded snapshot/majority transaction coordinator WITHOUT credential issuance gate or any refresh reservations. Extract its existing implementation from rate-limit service into a small shared function if needed to remove rate-index/key readiness from logout; keep rate service's existing readiness and policy/retry behavior unchanged. Logout depends only on required Session/User integrity, not email/Security indexes. Return safe outcome after confirmed commit; storage failures/unresolved commit propagate 503, never 204/clearing; unknown outcome retries commit only.

HTTP adapter reuses Origin/client guard, strict cookie-auth Zod schema, existing clear profile, centralized safe errors/no-store/CORS. Enforce physically absent body independent of Content-Type/framing and reject parsed bodies, unsupported-media raw bodies and transfer-encoded payloads before service/clearing; no JSON Content-Type is required when body really is absent. Read only bounded configured refresh-cookie values, treating duplicates as invalid without first/last selection. Run the adapter only in isolated test HTTP composition; root routing stays legacy.

Test unit/parser/policy/import/error boundaries and real replica-set+HTTP cases: current/full/onboarding; all three permitted User statuses; malformed/orphan facts; MAC-before-target lookup; inclusive key cutoff and cutoff crossed during transaction; clock rollback; duplicate cookies and body bypasses; both refresh/logout orderings, concurrent logout, subsequent authorization denial; terminal/idempotent behavior; rollback and confirmed/unresolved commit; exact cookie profiles and no clearing on errors; no event/email/quota dependencies or state spending. Run full backend tests/lint/format/typecheck/build and frontend lint/format/build; update docs/OpenAPI. Stop before Step 3. Suggested commit: `feat(auth): implement credential-proven logout`.

#### 06E.2 Step 2 implementation checkpoint — awaiting review

[LOGOUT.md](LOGOUT.md) specifies the implemented unmounted service/router, independent cleanup User policy, DB clock, authenticated targeting, body/cookie parsing and safe commit boundary. Existing bounded coordinator was extracted without algorithm changes; rate service retains its readiness and reservations while logout needs neither rate nor email/Security infrastructure. Expected invalid/terminal outcomes clear only after safe resolution; malformed/orphan required facts, time/storage failure and unresolved commit return 503 with no clearing. No issuance gate, refresh budgets, compromise alert, public mount, Step 3 command or legacy/frontend change.

Local verification: 357/357 database-free tests and 126/126 guarded integration scenarios; backend lint/format/typecheck/build and frontend lint/format/build, git diff --check pass (existing Vite advisory). New tests exercise current/full/onboarding cleanup across active/suspended/deleted; ordinary eligibility remains strict; malformed/orphan facts; no target query before MAC/retention proof; inclusive/crossed cutoff; clock rollback; duplicate cookies and raw unsupported-media body bypasses; no infrastructure/budget/event dependency; actual MongoDB clock; repeat/concurrent logout; rollback/ambiguous commit without clearing and both barrier-injected refresh/logout orders. Legacy router still returns 404 for the planned logout endpoint. These are local results, not a new remote CI claim. Stop before Step 3; no commit/push automatically. Suggested commit: `feat(auth): implement credential-proven logout`.

#### 06E.2 Step 2 verifier-retention acceptance amendment

Owner reports completed code review and all three remote CI jobs successful for 4caf49c; no run ID supplied, so remote acceptance is owner-reported. Final Step 2 acceptance originally awaited this amendment; the owner has now finally accepted 82f846d as recorded in Step 3. The previous cutoff test used an already expired 30-day Session at the 35-day verifier boundary, which did not isolate retention's effect on revocation.

Replace it with four explicitly synthetic active-Session cases: cutoff−1ms and exact cutoff persist logout revokedAt/reason and one mutationVersion increment; cutoff+1ms and crossing cutoff after initial authentication but before transactional proof leave the entire Session document unchanged. The crossing case additionally proves a confirmed fenced no-op through the persisted User serialization version. Every fixture passes current full authorization before logout and retains the normal 30-day idle lifetime beyond all tested instants. Its intentionally late old-key issuance is not a valid production rollout; this artificial state isolates verifier enforcement without changing lifetimes/key lifecycle/protocol. No verificationKey call-count assertion substitutes for persisted state.

Local verification: 129/129 full guarded integration scenarios, including all four new cases, pass; backend build/lint/typecheck/scoped formatting and git diff --check pass. Application source, policies, dependencies and frontend are unchanged; unchanged database-free/frontend suites were not rerun for this integration-test-only amendment. No implementation defect was found. Step 3, commit/push and deployment remain outside this amendment. Suggested commit: `test(auth): isolate verifier retention revocation boundaries`.

#### 06E.2 Step 3 approved execution plan

Owner finally accepted Step 2 and reports all remote CI jobs green for 82f846d (no run ID provided; owner-reported). Step 3 is authorized in three sequential parts; stop before 06E.3. No root-router mount, legacy/frontend change, dependency/CI modification, provisioning/real mail, automatic commit/push.

1. **Current transactional authorization and single revoke.** Extract/reuse the existing account/Session facts validators and canManageOtherSessions; keep ordinary request semantics/projections intact. Commands verify raw Access JWT cryptographically through existing verifier, never accept arbitrary caller claims. In the User-fenced transaction reread caller Session and account facts, recheck scope/epoch/ownership/current state/JWT time against MongoDB time. Self ignores management cooldown and needs no cookie. Other commands require the shared full/management predicate before owner-constrained target lookup. Unknown/foreign both SESSION_NOT_FOUND; owned revoked/expired are no-op only after caller checks. Repeated Bearer self-revoke with revoked current Session fails authentication. Add optional operation deadline to common CAS only as needed to bind self-revoke JWT expiry to actual guarded mutation; self never requires active state after its own revoke.
2. **Atomic revoke-others.** One User fence/snapshot and one DB-time membership cutoff; current Session retained. Check hard active limit explicitly with no silent truncation. Run all target operations sequentially in the same transaction, not Promise.all or separate transactions. A target expiring mid-operation can be terminal no-op with unchanged history/expiry. Any storage/integrity error rolls back ALL writes. Other-revoke/revoke-others reread current caller facts and check Session/JWT deadlines and management permissions immediately before successful callback completion; expiry causes full rollback. Creation serialized before the fenced membership snapshot is included if active; later creation may survive. Test both barrier-controlled orderings, not HTTP response-time semantics.
3. **Unmounted HTTP and optional cookie clearing.** Strict absent body, params/query schemas, private/no-store and centralized error precedence. Reuse body and cookie transport helpers; no public routes. Browser Origin/client context only permits cookie clearing and never gates valid Bearer authorization. Missing/untrusted Origin/header means no clearing. Only self branch may read refresh cookie; other/revoke-others must not read it. Compute matching proof inside same transaction before self-revoke with MAC/retention/current epoch/generation/key/commitment; never trust parsed sid. Missing/consumed/duplicate/invalid cookie does not block revoke. Cookie clearing instruction is returned only after confirmed commit; storage/integrity/unknown commit errors clear nothing. No compromise event/email.

Acceptance: full unit/integration/quality/type/build checks in backend and frontend quality/build. Add real-DB/HTTP tests for current eligibility/scope/epoch/JWT/time/cooldown, error precedence/IDOR/terminal targets, cookie/browser independence, self write-time expiry and other final deadline rollback, target expiry/corruption during bulk, unknown commit, concurrent refresh/suspension/elevation/revocation and creation/revoke-others linearization, hard-limit failure and no alerts. Preserve all Step 1–2/06E.1 tests; update docs/OpenAPI. Suggested commit: `feat(sessions): implement authorized bearer revocation commands`.

#### 06E.2 Step 3 implementation checkpoint — awaiting review

[SESSION_COMMANDS.md](SESSION_COMMANDS.md) defines the implemented raw-Access-token command service and unmounted DELETE/POST adapters. Shared ordinary account/Session validators were extracted without policy/projection changes and reused with canManageOtherSessions in User-fenced transactions. Self JWT deadline is enforced at actual generic CAS time; other/bulk perform final current caller/JWT/management checks before callback success, with full rollback on expiry. Bulk counts then reads complete membership at one cutoff, no truncation/parallel per-target transactions; expiry may be terminal no-op, integrity/storage failure is all-or-nothing. Cookie reader/current proof is self-only, trusted browser context only permits clearing, and no refresh fields are read for other/bulk. Unknown commit never returns success/clear, normal commands emit no compromise alerts.

Verification: 363/363 database-free and 153/153 full guarded integration scenarios pass; backend lint/format/typecheck/build, frontend lint/format/build and git diff --check pass (existing Vite advisory). New tests include exact cooldown/retention edges, current status/epoch/scope and malformed claims, ownership/terminal precedence, self without valid browser/cookie, old/consumed/duplicate cookies, cookie-independent other commands, deadline rollback/guarded self timing, target expiry, count violation without partial truncation, integrity/storage rollback, known/unresolved commits, real MongoDB time, barrier-controlled creation/revoke-others and refresh/self-revoke orderings and suspension/epoch races. Existing 06E.1/Step 1–2 regressions remain passing. Results are local, not a new remote CI claim. No main-router, legacy/frontend, dependency/lockfile/CI or provisioning change. Stop before 06E.3; commit/push awaits owner authorization.

Suggested commit: `feat(sessions): implement authorized bearer revocation commands`.

#### 06E.2 Step 3 post-review DB-time amendment

Owner reviewed 9cb4580 and accepted the architecture, transactional authorization, bulk atomicity, cookie handling and scope, subject to this closure amendment. The common revocation helper now propagates validated DB read observations (including terminal outcomes) and actual mutation timestamps into the command-wide monotonic guard. Subsequent bulk targets receive its latest trusted time, while membership retains its original cutoff. Final caller revalidation shares the same guard; detectable rollback aborts every provisional write and returns no cookie instruction. Authorization/lifecycle policies are unchanged.

Regression coverage disables testClock and offsets actual DB read expressions while leaving mutation $$NOW untouched; it proves persisted Session/User-fence rollback between targets and before final single/bulk caller validation, including terminal-read observations. Rotation-first concurrent refresh/self-revoke explicitly asserts no Set-Cookie for the consumed submitted credential. All previous regressions remain: 363/363 unit and 154/154 full guarded integration tests, backend lint/format/typecheck/build and git diff --check pass locally. No new remote CI claim, public mount or 06E.3 work. Suggested commit: `fix(sessions): propagate revocation database time observations`.

### 06E.3 - Session management queries and naming

- Objective: finish reviewable backend management behavior without frontend UI.
- Scope: list DTO, active count/limit/current session/management flags, rename validation and permissions.
- Dependencies: 06E.2 and middleware from 06D.2.
- Files/modules: modules/sessions/sessions.{controller,routes,validation,dto,service}.ts and tests/OpenAPI; router remains unmounted until cutover.
- Architectural decisions: name maximum 50, null reset; safe browser/OS parser with bounded unknown fallback, no fingerprint/IP exposure; transaction-aware permission checks and exact own-session filtering.
- Implementation tasks: Implement strict management handlers/DTOs/name parsing, list metadata and current permission checks; keep router unmounted.
- Out of scope: Settings UI/P13, geolocation, device identity proofs or new runtime UA dependency without justification.
- Unit tests: DTO exact keys/dates, metadata escaping/bounds, managementAllowedAt boundary and first-session after onboarding.
- Integration tests: cross-user IDs, list count/expiry, rename self/others before/after cooldown, logical deletion preservation.
- Acceptance: unknown/foreign IDs share SESSION_NOT_FOUND; derived permissions match backend commands; no digest/internal fence exposed.
- Security: enumeration/IDOR protection and private/no-store responses.
- Commit scope: `feat(sessions): define authorized session management API handlers`.
- DoD: shared baseline plus list/command permission matrix; handlers tested on private test composition.

#### 06E.3 approved three-step execution plan

Owner finally accepted 06E.2 and reports all three remote CI jobs successful for 8d86b39 (run ID not supplied). Implement these three sequential parts, preserving previous regressions; stop before 06F.1. No public mount, legacy/frontend change, provisioning, new UA dependency, automatic commit or push.

1. **Read-only list and exact DTO.** Cryptographically verify Access JWT, then use a read-only consistent snapshot with one DB-time cutoff for current account/Session/epoch/JWT authorization, active membership, count and management permissions. Do not increment the User fence or touch activity. Require activeCount = sessions.length, current ID membership, and configured hard limit without truncation. Sort createdAt DESC, _id DESC as deterministic tie-breaker. Return the existing OpenAPI SessionDTO and list envelope only, with narrow projections and shared validators/canManageOtherSessions.
2. **Transactional rename.** Strict existing name constraints (trim, nonempty, max 50, no controls; null reset), caller authorization and other-management checks before owner-constrained target lookup. Unknown/foreign/terminal targets all SESSION_NOT_FOUND. Use User-fenced transaction, guarded write-time expiry, propagated trusted production DB observations and final caller/JWT authorization. Write name only, never interpret a name as a MongoDB expression. Same-name requests succeed even if modifiedCount is zero. Preserve every unrelated field and confirmed/ambiguous commit behavior.
3. **Unmounted HTTP and acceptance.** Strict GET/PATCH params/query/body; physically absent GET body, JSON-only bounded PATCH, existing success/data envelopes and private/no-store. Neither operation reads refresh cookies or requires browser context. Reuse existing composition and Bearer validation; retain DELETE/revoke-others semantics. Add unit/isolated replica-set/HTTP/concurrency/rollback tests, update OpenAPI and canonical documentation, and run full backend suites/quality/build plus frontend quality/build. No raw UA, IP, fingerprint, metadata dependency or P13 UI.

Suggested commit: `feat(sessions): define authorized session management API handlers`.

#### 06E.3 implementation checkpoint — awaiting review

All three approved parts are implemented unmounted; [SESSION_MANAGEMENT.md](SESSION_MANAGEMENT.md) is the canonical contract. sessions.management.service.ts provides the read-only snapshot list and User-fenced name-only rename using existing account/Session validators, canManageOtherSessions and bounded coordinator. sessions.dto.ts constructs exact OpenAPI DTOs; shared name/metadata shapes are reused. Listing uses one DB cutoff with no User/activity write, complete checked count/current membership/hard limit and createdAt DESC/_id DESC ordering. Rename uses owner-constrained uniform terminal/unknown/foreign 404 after permissions, literal names, matched-row success for unchanged values, actual write-time expiry/observation and final caller authorization; no credential or unrelated Session field changes.

sessions.management.http.ts provides strict GET/PATCH test-only composition alongside unchanged DELETE/revoke-others behavior. The strict Bearer reader was extracted unchanged for reuse; no refresh cookie/browser-context dependency exists for GET/PATCH. OpenAPI, backend README, stable agent instructions and architecture are updated. package.json changes only existing formatting file lists; no dependency/lockfile/CI modification. Root routing, legacy auth and frontend are untouched.

Local acceptance: 368/368 database-free tests, 171/171 full guarded isolated replica-set scenarios; backend lint/format/typecheck/build, frontend lint/format/build and git diff --check pass. Existing Vite chunk-size advisory remains. New coverage includes read-only consistency under concurrent writes, one cutoff/no fence write, exact DTOs/sorting and 20/21 bounds, malformed/count/current membership failures, first-registration synthetic P6 elevation, name validation/literal/identical/null inputs, authorization/terminal precedence, guarded target/final caller expiry, both fenced refresh/revoke orderings, account/epoch changes, concurrent activity, storage rollback, confirmed/ambiguous commits, production-equivalent time rollback without testClock and private HTTP composition. Existing 06E.1/06E.2 regressions remain green. Only synthetic run-owned DBs and Fake/mocked delivery are used; no provisioning, live email or production operations. These are local results, not remote CI acceptance of this change.

Stop before 06F.1; no public mount, frontend work, commit or push. Suggested commit: `feat(sessions): define authorized session management API handlers`.

### 06F.1 - Request/resend admission orchestration

- Objective: combine challenge, rate and delivery reservations into protected handlers.
- Scope: request-code/resend services/controllers/routes/DTOs, account-neutral behavior and Retry-After.
- Dependencies: 06A.2, 06B.2, 06C.1-06C.2, approved D04/D06/D08. May run earlier once 06A.2/06B.2/06C.1-06C.2 are complete; no dependency on Session/refresh implementation.
- Files/modules: modules/auth/auth.{service,controller,routes,validation,dto}.ts (P5 composition kept unmounted), rate-limit policy bundle, tests/OpenAPI.
- Architectural decisions: outer IP admission then transactional email/challenge/send admission; existing active request returns original metadata without send; reserve before network; same-code intentional resend; approved registration-disabled new-user behavior without pre-proof account disclosure.
- Implementation tasks: Compose protected request/resend controllers and admission bundles; dispatch only committed reservations; preserve original challenge metadata.
- Out of scope: public routing, account creation, debug code endpoint or new code on timeout.
- Unit tests: admission ordering, exact DTOs, safe failures, same active challenge metadata.
- Integration tests: concurrent resend/request, restart persistence, quota failures/no partial bundle, X-Forwarded-For spoofing, same responses for new/existing/inactive accounts before proof.
- Acceptance: no global budget reset via new challenge/success; delivery errors safe/account-neutral; no credentials disclosed.
- Security: IP guard remains charged for abuse even if inner bundle rejects; target-email denial-of-service risk documented.
- Commit scope: `feat(auth): orchestrate protected OTP request and resend handlers`.
- DoD: shared baseline plus HTTP negative/abuse matrix; production root router still exposes no P5 auth path.

#### 06F.1 approved three-step execution plan

Owner accepted 06E.3 and reports all three remote CI jobs successful for 5b383cd (run ID not provided). Only 06F.1 is authorized, in three sequential parts; stop before 06F.2. No User-model/legacy/frontend/public-routing change, real email, provisioning, queue/worker, automatic resend, budget compensation or policy tuning.

1. **Application orchestration and outer IP admission.** Add a narrow factory receiving existing request/resend IP policies, RateLimitService.reserve and OtpEmailService.request/resend. Validate using existing schemas/email primitive, canonicalize trusted IP, commit independent outer IP admission, then delegate once. No challenge/Institution/account lookup before admission; no duplicated inner transaction logic or whole-operation automatic retry. IP denial returns typed 429; unavailable/unresolved admission returns 503 without delegation. Accepted IP spending survives all downstream errors. Preserve existing inner reservation/error precedence and policy identities/provider HTTP burst one.
2. **Unmounted browser-auth HTTP adapters.** Private request/resend router with no root mount, bounded JSON parser, existing exact Origin/client header guard, strict body/params/query, typed validated locals and existing ChallengeDTO success/data envelope. Parent preflight/CORS precedes guards/parser and has no mutation. Forward only Express req.ip under explicit existing proxy trust, never raw forwarding headers. Centralized typed Retry-After; no cookie/token/OTP/account/delivery identifiers in responses. No browser guard changes to legacy or Bearer routes.
3. **Abuse/concurrency acceptance and documentation.** Prove outer versus inner spending separately, concurrent initial/repeated request/resend, quota/business rollback, restart continuity, account neutrality/disabled registration, forwarding spoof resistance, controlled-time real configured bursts, delivery failure/recovery and confirmed/ambiguous commits. Reuse all 06C.2 lifecycle/delivery tests and Fake-only isolated replica-set guards. Recovery is explicit request-code to recover active metadata, then allowed deliberate resend with the same OTP/expiry; no automatic send/reclaim/refund. Preserve existing inner quota-before-lifecycle precedence and safe delivery 503 after committed reservations, rather than fabricating application 429/Retry-After from provider errors. Update OpenAPI, canonical docs and full unit/integration/quality/type/build evidence; frontend checks only, no frontend modifications.

Suggested commit: `feat(auth): orchestrate protected OTP request and resend handlers`.

#### 06F.1 implementation checkpoint — awaiting review

All three approved parts are implemented unmounted. [OTP_REQUESTS.md](OTP_REQUESTS.md) records the application/HTTP/admission/recovery contract. otp-request.service.ts receives existing narrow policies/RateLimitService.reserve and OtpEmailService.request/resend, validates input/trusted IP, commits independent outer admission and delegates once. No duplicated challenge/email transaction orchestration, readiness lookup before IP admission or whole-operation retry is added. otp-request.http.ts supplies private strict browser-auth/JSON request/resend adapters with existing ChallengeDTO/error envelopes and trusted Express req.ip. Parent CORS/preflight/proxy/parser ordering remains explicit. Existing inner error precedence, quota rollback/outer spending, confirmed/ambiguous commits, explicit recovery and provider HTTP burst one are unchanged.

Local acceptance: 377/377 database-free tests and 188/188 full guarded isolated replica-set scenarios; backend lint/format/typecheck/build, frontend lint/format/build and git diff --check pass (existing Vite chunk-size advisory). OpenAPI parses and all 112 local references resolve. New tests cover exactly ten outer admissions from 100 concurrent requests with exact persisted TAT debt, real email burst two/one initial delivery, one-winner resend with same-code/expiry/attempt continuity, lifecycle/quota precedence, complete inner rollback/retained outer debt, disabled-registration/account neutrality without User I/O, trusted-proxy/spoof/negative HTTP/preflight, failed/unknown delivery explicit recovery, restart continuity, callback retry and outer/inner ambiguous commits. All previous regressions remain passing.

Availability limit: under 100-way contention the existing bounded coordinator can return safe AUTHENTICATION_UNAVAILABLE instead of RATE_LIMIT_EXCEEDED for some rejected operations. The test requires ten successful delegations, exact configured TAT debt, only typed quota/storage denials for the remainder and a stable subsequent 429; it does not weaken admission correctness or increase retry bounds/policies. Parallel distinct sends still demonstrate two committed logical attempts but one provider-HTTP acceptance at burst one, with no refund. These are local correctness results, not capacity/remote CI/production claims.

Only package formatting file lists were extended; dependencies/lockfiles/CI, main routing, User model, legacy auth and frontend are unchanged. No provisioning, real email, production DB or deployment. Stop before 06F.2; no commit/push. Suggested commit: `feat(auth): orchestrate protected OTP request and resend handlers`.

### 06F.2 - Verification and security-event orchestration

- Objective: commit proof, one User and one Session as one authentication result.
- Scope: transaction-aware identity lookup/create, status/onboarding determination, session issuance, challenge consumption and deduplicated security event; bounded post-commit email.
- Dependencies: 06D-06E, 06F.1, 06C.2; D10-D12/D17 approved; Session/rotation implementation and tests complete. Use injected narrow identity operations for service tests before the schema switch; live password model contract remains until cutover. Real persistence integration uses transaction-aware identity primitives with explicitly synthetic native P5 fixtures and the current real unique indexes; it does not establish compatibility with the legacy Mongoose schema. Final model-backed new-user creation with no password is verified at 06G.1 against the replaced schema. Do not add a second production User model or mark pre-cutover tests as proof of the final schema.
- Files/modules: modules/auth verification service/controller, narrow users identity primitives, sessions transaction operations, security-event model/writer, tests/OpenAPI.
- Architectural decisions: challenge write predicate plus unique email+User fence; lock/failed-window updates commit as rejection outcomes; successful commit creates exactly one initial credential; first registration exempt from alert; existing-user sign-in event ID derived from committed Session.
- Implementation tasks: Compose transaction outcomes and narrow identity/session operations; sign the exact committed C candidate and emit credentials only after confirmed commit; perform bounded security email outside the transaction.
- Out of scope: P6 completion, queue/worker, new public endpoints or model duplication for compatibility.
- Unit tests: status/scope outcomes, safe before/after-proof errors, success returned only after commit, security-email failure leaves successful auth stable.
- Integration tests: parallel correct/incorrect verifies, two challenges/same identity race where applicable, duplicate-key retry, session limit rollback, transaction callback retry and no duplicate alerts/sessions. The final password-free User schema end-to-end test belongs to 06G.1; injected/mocked identity tests alone are not atomicity evidence.
- Acceptance: one challenge can commit one success; no User before proof; inactive accounts never receive session; post-commit failures never turn committed login into retryable auth failure.
- Security: email provider outside transaction; no raw credential persistence or replay of consumed verify result; lost verification response requires a later allowed challenge and may leave a slot occupied.
- Commit scope: `feat(auth): orchestrate atomic OTP verification and session issuance`.
- DoD: shared baseline plus all transaction terminal outcomes tested; no live P5 endpoint until 06G.1.

#### 06F.2 Step 1 approved scope — transactional identity boundary

Owner accepted 06F.1 and reports all three remote CI jobs successful for cf5e364 (run ID not provided). The four-step F.2 direction is accepted, but only Step 1 is authorized now. No verification orchestration, HTTP adapter, issuance API/helper or post-response security dispatch implementation is included.

Implement narrow same-transaction identity resolution: initial User projection _id/email/institutionId/emailVerifiedAt, using shared normalization and immutable identity checks. Existing identities return stable ID without provisioning; new identities prepare a fresh ID and attempt-bound provisionNewUser callback, never insert before SessionService.context.create. SessionService alone proves absence, invokes callback, establishes isNewAccount and applies first-registration management/alert rules. Insert operation is explicitly injected with no production default; synthetic native test fixtures are not final Mongoose schema evidence and contain no fake password. No second User model or production schema bypass.

Provisioning callback acquires a real guarded Institution registrationMutationVersion increment before User insertion, then existing User fence/Session writes follow. Institution field is internal/hidden/default zero, missing legacy field is separately guarded, malformed/exhausted version fails closed. Require enabled registration and exact domain ownership; no no-op write. Concurrent disabling writes the same Institution document and serializes with new registration; conflict/lost predicates retry the whole transaction. Existing-user logins do not write this fence or require registrationEnabled. Preserve limiter/OTP → Institution → User → Session write ordering, no reverse Institution write after User. No public Institution mutation or new operator command is added.

Check actual unique email/domain indexes before races without automatic provisioning. Recognize only structured expected email duplicate-key conflicts and retry the whole transaction; never lookup in an aborted attempt or swallow other duplicate/driver failures. Test binding/one-shot callbacks, narrow facts, malformed identity, exact insertion/readback contract, existing/incomplete/inactive behavior, first registration versus zero active Sessions, both real fence/disabling orderings, rollback, conflict retries and ambiguous outcomes. Preserve all prior regressions and update canonical documentation. Stop after Step 1, without commit/push. Suggested commit: `feat(auth): prepare transactional OTP identities with institution registration fence`.

#### 06F.2 Step 1 implementation checkpoint — awaiting review

[OTP_IDENTITIES.md](OTP_IDENTITIES.md) defines the implemented narrow identity resolver, prepared fresh ID/one-shot provisioning callback and internal Institution registration fence. Initial projection is exactly _id/email/institutionId/emailVerifiedAt; existing identities return stable IDs without provisioning or registration flag gating. New User insertion is supplied only by an injected operation with no production default, invoked after SessionService.context.create proves absence. Narrow readback enforces inserted identity and active/admin:false/onboarding:null defaults; SessionService retains authoritative isNewAccount/first-session rules. A hidden registrationMutationVersion real guarded increment serializes new registration with disabling before User insertion/fence/Session, preserving business timestamps and disabled domain ownership.

A small WeakMap work-attempt guard in the existing bounded coordinator binds callbacks to one attempt/session, rejecting escaped callbacks even when retries reuse ClientSession; no driver-private field or unchecked cast is used. Retry/commit/issuance policy is unchanged. Expected structured email duplicates convert to whole-attempt retry; unrelated/unknown duplicate errors retain native failure. Synthetic provider lives only in test support, with no fake password or production User schema bypass. No User model, legacy/frontend/public routing, verification orchestration, Access issuance extension/helper or Security dispatch change.

Local acceptance: 386/386 database-free tests and 206/206 full guarded isolated replica-set scenarios; backend lint/format/typecheck/build, frontend lint/format/build and git diff --check pass, with existing Vite chunk advisory. New tests prove no insert before context.create, first-registration versus zero-session existing policy, disabled existing/incomplete login without Institution writes, inherited inactive eligibility, identity/domain/version corruption, absent-version CAS/hidden DTO behavior, both real disabling/registration orderings, rollback, wrong/repeated/escaped callback, native unique email race and unrelated duplicate rejection, fresh-candidate retry, confirmed/ambiguous commit and authoritative DB-time checks. Actual unique indexes are awaited. Existing 06C–06F.1 regressions remain green. These are local foundation results, not final User schema/OTP end-to-end/remote CI acceptance.

Only package formatting lists changed; dependencies/lockfiles/CI remain unchanged. No provisioning command, real email, production DB or deployment. Stop after Step 1; do not start the remaining three steps or commit/push. Suggested commit: `feat(auth): prepare transactional OTP identities with institution registration fence`.

#### 06F.2 Step 1 post-review acceptance amendment — awaiting review

Owner reviewed 3c93533 and reports all three remote CI jobs successful (run ID not supplied), accepting the base architecture, Institution fence, attempt guard, unique-email retry and synthetic provisioning, subject to these two closure fixes. Existing identities now read current Institution _id/emailDomains/registrationEnabled in the same transaction and validate existence, exact domain ownership/canonical required facts; false remains allowed. No Institution write fence/version read is acquired for existing login. NewOtpUser draft, synthetic provider and insertion readback explicitly require sessionMutationVersion:0; the first User fence persists version one. Missing/null/nonzero/malformed initial values abort provisioning and roll back the Institution increment.

Regression tests verify exact projections/same session, disabled/exhausted registration fence remains untouched, missing/malformed/lost domain ownership including suffix rejection fails before User fence/Session writes, and both persisted version stages zero→one. All previous regressions remain green. Local acceptance: 388/388 unit and 209/209 full guarded integration scenarios; backend lint/format/typecheck/build, frontend lint/format/build and git diff --check pass, with the existing Vite chunk advisory. No new remote CI claim for this amendment. Transaction architecture, User model and other accepted primitives are unchanged. No Step 2, public route, provisioning, real email or commit/push. Suggested commit: `fix(auth): validate existing institutions and initialize user session version`.

### 06G.1 - Reviewed backend cutover and legacy removal

- Objective: switch root composition to already-tested P5 services and remove legacy capabilities together.
- Scope: mount protected OTP/refresh/logout/sessions routes, with no Institution Admin HTTP API; replace User password schema with approved identity fields; replace protected-route middleware and self DTO; remove password/JWT legacy source/tests/dependencies.
- Dependencies: all previous iterations and D01-D18 decisions needed by them approved; full pre-cutover race/HTTP suites green; 06B.1.1 operator creation/runbook complete; approved D18 User-route removal and concrete cutover code review.
- Files/modules: app/routers/index.ts, config factories, auth middleware/types, auth/users modules, internal Institution service and operator integration, manifests/lockfile (bcrypt removal), existing relevant tests, OpenAPI and READMEs.
- Architectural decisions: migrate no data (owner reports empty databases); remove /auth/register and /auth/login, password hashes/methods/schemas/claims; reject email/institution/password profile mutation. **Approved D18:** retain/rework GET /users/me in P5, implement PATCH /users/me in P6, and remove legacy PUT/DELETE /users/me at this cutover. No profile-update compatibility alias or account-deletion endpoint is retained. Mount GET me for both scopes; full scope required for existing Events/admin. Stage the cutover further during review if its actual diff is too broad, without exposing mixed identity systems.
- Implementation tasks: Apply reviewed User/auth composition switch, mount protected P5 handlers, remove authorized legacy password capability and run final schema/route regression coverage.
- Out of scope: reset/drop/backfill, password compatibility, temporary OTP frontend, P6 completion/UI, Event lifecycle or full Institution CRUD.
- Unit tests: replacement coverage for auth/security contracts; legacy auth and PUT/DELETE self routes/claims/schema paths absent; PATCH self deferred to P6, remaining source has no bcrypt/password capability; imports/build/startup work.
- Integration tests: end-to-end Fake OTP→onboarding Session→me/refresh/logout; full-session synthetic fixture for existing Event/admin policy regressions; CSRF/CORS/cookies, C issuance/rotation/grace and exact approved User route surface through real HTTP.
- Acceptance: backend runs/tests pass; frontend builds (legacy login is permitted broken); no active path bypasses current Session/User/onboarding checks; OpenAPI exactly matches available P5 routes, excludes Institution provisioning HTTP paths, and marks P6 routes unavailable; separate operator runbook matches CLI guards/idempotence.
- Security: no public/admin bootstrap registration; no deletion route with an undefined account-retention policy; legacy JWT invalid immediately at cutover.
- Commit scope: `feat(auth): cut over backend to institutional OTP sessions` (bounded integration/removal only).
- DoD: shared baseline plus owner-reviewed final cutover diff, complete suite and explicit frontend exception/release status recorded.

### 06G.1.1 - Guarded User-ID administrator promotion command

- Objective: complete approved operator tooling without an admin registration/provisioning endpoint.
- Scope: users:grant-admin for an existing eligible User, using the operator runner/target guards and current User fence.
- Dependencies: 06B.1.1 operator foundation, 06G.1 final User/session authorization contract; D01/D11/D16 approved. Command implementation tests use synthetic completed profiles; actual first live promotion waits for ordinary P6 onboarding and separate operator invocation authorization.
- Files/modules: src/operator/users-grant-admin.ts, operator validation/runner command allowlist, narrow users eligibility/promotion service, tests and operator runbook. No HTTP/OpenAPI path.
- Architectural decisions: stable User ID, active+emailVerifiedAt+onboardingCompletedAt eligibility, guarded admin:false→true or eligible already-admin no-op; no credentials, Session creation, first-user heuristic or profile completion bypass.
- Implementation tasks: add command validation and User-fenced promotion/idempotence, output only safe operation/target/affected ID/result, and document ordinary OTP→P6 onboarding→operator promotion→current DB role authorization flow.
- Out of scope: actual promotion, User creation, password/token issuance, admin removal/general role CRUD, Support recovery or Admin Panel/API.
- Unit tests: malformed ID, inactive/incomplete/unverified inputs, unknown command/flags, target mismatch and safe audit/error output.
- Integration tests: eligible User promoted once under concurrent retries, already-admin no-op, missing/ineligible User unchanged, no extra Session/token/event and current DB role effective on next authorized request.
- Acceptance: no duplicate users/permissions side effects, no onboarding/status bypass, same explicit target/apply/production guards as Institution CLI, no public admin registration.
- Security: narrow per-environment grants, User fence for eligibility and bounded commit-outcome handling; unknown acknowledgment is not reported as definite success.
- Commit scope: `feat(operator): grant administrator permissions by guarded user ID`.
- DoD: shared baseline plus guarded eligibility/idempotence/authorization proof and no live operator writes during automated checks.

### 06G.2 - P5 acceptance and local load characterization

- Objective: close P5 correctness/security acceptance and record measured local limits.
- Scope: complete race/rollback/HTTP/OpenAPI regressions and standalone k6 scenarios/runbook using Fake Email and existing isolation guards.
- Dependencies: 06G.1/06G.1.1; approved hardened-C issuance/grace/key/epoch/concurrency tests, approved budgets/operational retention; local load target and bounded resource budgets agreed.
- Files/modules: backend/test/integration/*, test/*, load/ scripts/runbook as justified, docs/OpenAPI/READMEs/plan evidence; no workflow changes needed unless separately authorized in a later task.
- Architectural decisions: distinguish admitted traffic from rejected traffic; initial 10/50/100/200 VU baseline/normal/high/stress plus spike; controlled cardinality to avoid global mail limits hiding work; correctness/race regressions stay in CI, heavy loads stay manual.
- Implementation tasks: Add remaining correctness/race acceptance cases and guarded manual load scenarios, record observed measurements and P6/P7/P13/P14 handoff limits.
- Out of scope: staging/production load/P14, capacity promises, real mail, P7/P13 UI or premature Redis.
- Unit tests: complete pure matrix for normalization/OTP/GCRA/JWT/policies/errors/DTOs and secret redaction.
- Integration tests: all unique-index/transaction/restart/race/expiration/status/CSRF/CORS/cookie/notification/enumeration cases; selectors/reverse/failure cleanup retained. Reassess the existing 90-second suite budget and pool-size-two fixture for realistic race tests via a scoped harness change without weakening guards.
- Acceptance: no invariant failures/unexpected 5xx; 429 counted separately; record throughput/p50/p95/p99, CPU/RAM/Mongo contention and session/rotation overhead, actual test commands and limitations. No latency SLO is invented before measurement.
- Security: no sockets/provider calls in unit tests; load harness must own a verified disposable target and support bounded cleanup; security sends use Fake.
- Commit scope: `test(auth): verify passwordless authentication concurrency and acceptance`.
- DoD: shared baseline plus P5 evidence/known limits and P6/P7 handoff; remote load and production acceptance remain P14.

### P5 acceptance and phase handoff

P5 closure requires implementation of approved D12/D18 and reviewed dependent contracts/indices and all listed correctness regressions, safe Docker replica-set integration, no real automated email, startup/build evidence, API/docs parity and reviewed cutover removal. A local load experiment records observations, not a capacity guarantee; unresolved performance results remain explicit. Subsequent implementation commits require their own successful CI acceptance; this planning session does not claim P5 tests exist or pass.

P6 completes onboarding inside the existing Session, preserving sign-in/management timestamps and fixed onboarding deadline until upgrade; implement the approved epoch-isolated C commitment/signing transition in Architecture and retain P6 validation/profile contract review. P7 removes legacy localStorage state, implements access memory/session restoration, single-flight/Web Locks/BroadcastChannel and CSP; no raw refresh token crosses JS or tabs. P13 consumes stable Security integration IDs and adds Sessions UI/notifications. P14 performs production-like remote load/security/configuration/deliverability acceptance and policy tuning. No full public production launch before frontend cutover.

## P6 - Minimal onboarding and User foundation

- Objective / priority: define new user identity/full-access eligibility before Events; **Critical**.
- Scope: first-name-only required completion, optional last name/photo, safe resume and transition of the existing P5 restricted Session to full access; self-profile read/update, Education/profile foundations, basic field privacy and edit interface contract. Identity/account/restricted-session creation already belongs to P5. Out of scope: mandatory extended profile wizard, social graph, full avatar/storage UI and final retention policy.
- Dependencies: P5; shared auth/User ownership boundaries and initial privacy defaults reviewed. Expected changes: validated complete-onboarding/PATCH profile APIs, DTOs/policies/tests; credential-version transition coordinated by composition, not cyclic Users/Auth imports; no migration/backfill.
- Acceptance: incomplete users only access completion/proof operations; institution cannot be edited via ordinary profile update; completion idempotent and full session issued only after eligibility; fresh OTP resumes one account without duplication; optional fields never block use.
- Tests: token purpose/audience bypass, expired/resumed onboarding, duplicate completion races, verified institution immutability, field allowlist/privacy and session/account state. Backend remains runnable and frontend builds; the P5-P7 authentication exception applies.
- Risks: cyclic auth/users imports, concurrent completion/refresh, stale onboarding credentials escalating privileges. Databases are owner-confirmed empty; no old-account migration or legacy JWT support.
- Academic: G1, G4, G7, T1-T2.
- Small sessions / commits: 6A onboarding/profile validation and scope-transition review; 6B completion/resume (`feat(users): establish verified minimal onboarding`); 6C basic profile/privacy. Optional image storage/crop work can follow after P9 without delaying registration.

## P7 - Frontend TypeScript, layouts, routing and authentication UI

- Objective / priority: usable new identity flow and frontend foundation before complete Event backend; **Critical**.
- Scope: incremental TS with current UI preserved, React Router, TanStack Query, Bootstrap grid/utilities/custom UI, typed API/auth bootstrap; shared AuthPage/AuthModal email/OTP/onboarding state machine; basic profile editor; early responsive/accessibility. Out of scope: full social Feed, map removal before replacement and independent duplicate auth implementations.
- Dependencies: P5-P6 for live integration; TS shell/design-token work may start after P4 to avoid frontend delay. Review optional modal/cropper/form libraries separately; approved core libraries need compatible versions, not repeated general selection approval.
- Expected changes: src/app/pages/layouts/features/components/assets/styles, frontend compiler/scripts/dependencies/test setup, query/cache/session coordination and brand asset copies. Design originals unchanged.
- Acceptance: keyboard/paste/resend OTP works; loading/error/disabled states; optional onboarding fields; full session only after completion; reload refresh bootstraps auth without OTP, invalid/revoked session falls back safely; modal preserves route and refreshes state without automatically performing a protected action. Backend cutover already occurs in P5; P7 removes legacy frontend auth/localStorage state and restores the complete browser journey after regression checks.
- Tests: frontend typecheck/build, component/auth-state tests, fake-email isolated E2E, tab/reload/logout/401/refresh coordination, narrow/tablet/desktop shell checks and backend build/tests. Keep backend runnable/frontend buildable; close the temporary authentication exception at P7 acceptance.
- Risks: cookie configuration, stale user/cache after logout, duplicate providers/modal focus, stale legacy frontend auth state before P7 removal and framework styling overrides.
- Academic: G1, G6-G7, T1-T2.
- Small sessions / commits: 7A TS foundation with parity; 7B router/layout/grid; 7C API/query/auth bootstrap; 7D shared email/OTP forms; 7E onboarding/profile and coordinated cutover. Example: `feat(frontend): integrate shared passwordless authentication flow`.

## P8 - Independent Events and Event History with incremental GUI

- Objective / priority: complete owned Event lifecycle/audit on new auth/User foundation; **Critical**.
- Scope: independent events collection/identity, text location/start/end/status, create/edit/cancel/archive semantics, atomic actor/time/description history, authorized history API/GUI. Add frontend Event form/detail/management as corresponding backend contracts stabilize. Out of scope: Post creation, Event-linked announcements, Events Hub/map and participation until P9.
- Dependencies: P5-P7 completed; approved Event/status/history audience and data transition contracts. Feature/new business logic cannot start on legacy auth models. Schemas/indexes reviewed in this phase, not prescribed by planning docs.
- Expected changes: Event/history modules, reviewed target coordinate/time/status contract and current UI replacement slices, transaction-backed commands and Event DTOs; no discriminator/publications base.
- Acceptance: standalone Event needs no Post; only owner edits, no user/admin physical deletion; cancellation/status/history survive archive; every command and audit commit consistently. Before P10, do not expose functional friends-only settings backed by missing policies: deny/defer them and ship only approved supported audience options.
- Tests: new session/account/onboarding checks, lifecycle boundaries, owner/admin negative cases, no-delete, atomic audit rollback, actor rename snapshot and UI management/history behavior; both builds/startup.
- Risks: unnecessary legacy-data handling (no import/migration is planned), automatic status history actor, accidental deletion through common helpers, privacy audience ambiguity. No destructive migration without owner permission.
- Academic: G2, G4-G7, T1-T2.
- Small sessions / commits: 8A reviewed Event/time/status contract; 8B create/edit+audit; 8C cancel/lifecycle/read history; 8D matching form/detail/management GUI; 8E history GUI. Example: `feat(events): preserve standalone Event lifecycle and audit history`.

## P9 - Participation, Guest API and integrated academic workflow

- Objective / priority: close early end-to-end Event gate before social modules; **Critical** academic journey, **Core** participation, **Secondary** optional check-in.
- Scope: direct Event participant records, join/leave/capacity transactions+history, Guest PublicEventDTO/list/details, secure dashboard and complete Event management/history; Hosted/Joined views. Guest Event listing works without a combined Feed or Post. Out of scope: complex discovery/QR infrastructure and social-dependent friends-only behavior.
- Dependencies: P8 plus P7 frontend, reviewed join windows/capacity/host/check-in and public audience semantics. Proposed public endpoints/contracts reviewed here.
- Expected changes: participant/API/DTO policies and tests; public/auth cards and routes, dashboard and missing GUI pieces. New Post fields cannot leak through shared render components.
- Acceptance: duplicate participation prevented, concurrent capacity never exceeded, leave/count/history consistent; guest author placeholder static, no participant/comment/history/profile identities; owner creates/edits/cancels with visible statuses, permitted authenticated viewer reads full audit. Direct API bypass rejected. Full synthetic-user journey persists after reload.
- Tests: race/idempotency/rollback, recursive DTO key allowlist including future sensitive fields, guest forbidden endpoints, scoped audience checks; isolated E2E OTP/onboarding -> create -> guest view -> owner update/cancel -> history; both builds/startups and responsive controls.
- Risks: widening guest responses for UI reuse, count drift and unimplemented social policies. Reject/defer friends-only operations until P10, rather than temporary allow-all checks.
- Academic: G1-G7; T1-T2 and both-app run gate. Record remaining deployment/docs gaps for P14.
- Small sessions / commits: 9A public listing/details + DTO tests; 9B atomic join/leave; 9C dashboard/Hosted/Joined; 9D integrated GUI/E2E gap closure; optional 9E approved check-in. Example: `feat(events): complete guest-safe academic Event workflow`.

## P10 - Social connections, blocking and privacy

- Objective / priority: real relationship policies before enabling friends-only content/walls; **Core**.
- Scope: follow/unfollow/back, mutual friendship, relationship lists, blocking, centralized profile/field/content visibility/query predicates; enable previously deferred Event friends-only features only after policy coverage. Out of scope: ML suggestions and unresolved retention changes.
- Dependencies: P6 identity and P9 Event baseline; owner decisions on private/blocked previews, old relationships/interactions/participants and unblock.
- Expected changes: follows/blocks, narrow access-fact helpers and shared policy/query adapters, profile controls and cross-module cache invalidation. User privacy baseline already exists from P6.
- Acceptance: no self/duplicate follow; mutual friendship derived; blocks enforced for read/write/search/counts/recommendations; field/wall/relationship privacy consistent; Event history retained without exposing forbidden fields. No permissive fallbacks for unimplemented policies.
- Tests: self/follower/friend/stranger/blocked access matrix, DB uniqueness, cache/session changes, Event/public/participant/history regressions and future target-policy contract tests.
- Risks: asymmetric blocks, stale eligibility, old participants/audit interpretation and unblocking expectations.
- Academic: G1, G4, G7; supports product rules beyond minimum coursework.
- Small sessions / commits: 10A follow/friend facts; 10B reviewed blocking; 10C cross-domain privacy/field/wall rules; 10D enable friends-only Event UX. `feat(social): enforce friendship and blocking policies`.

## P11 - Posts, walls, shared interactions, Feed and discovery

- Objective / priority: social publications without coupling Event existence to Posts; **Core** basic Posts/Feed, **Secondary** richer interactions/discovery.
- Scope: independent posts, optional eventId link, own/wall permissions, public/auth DTOs, read-only Feed combining two sources with deterministic pagination/dedup; copy links/archive, simple discovery. Likes/comments/replies/views/shares added as selected bounded sessions. Out of scope: materialized feed/feed collection, Events Hub/map, complex ranking or implicit shared Event/Post interactions.
- Dependencies: P8-P10, owner review of exact Feed eligibility/representation/dedup, public visibility and independent/shared interaction ownership. No schemas/indexes/endpoints finalized before that review.
- Expected changes: Post services/model, viewer-aware Event lookup/preview, typed-target interaction helpers/collections if selected, Feed query/DTO layer, shared cards/composer/wall routes. No authoritative Event field copies in Posts.
- Acceptance: Event can exist/be discoverable without Feed/Post; deleting linked Post preserves Event/participants/history; Event edits appear on refreshed linked previews; public Post never expands Event access. Feed filters and canonical dedup apply before cursor/limit with stable type/ID ties; avoid repeated Event plus announcement across pages under unchanged data. Document current-access mutation limitations honestly. Wall owner cannot edit another author's text.
- Tests: two-collection pagination/ties/tab cursors/dedup/canonical representative beyond page boundary; private Event link/preview leak tests, Post delete invariants, typed target collision/reply/access cases, policy-filtered counters and query invalidation. Both apps/E2E remain green.
- Risks: hidden-link identity leaks, O(n) overscans/global sort, merging counters without product decision, privacy widening through wall/sharing and scope expansion.
- Academic: G3-G4, G6-G7; Event remains primary coursework evidence independently of Feed.
- Small sessions / commits: 11A reviewed link/DTO/interaction policy contract; 11B basic Post CRUD; 11C friend wall/archive; 11D mixed Feed + pagination/dedup; 11E optional likes/comments/replies; 11F discovery/tags; 11G approved old map/code/dependency removal only after parity. `feat(feed): compose authorized Posts and standalone Events`.

## P12 - Messaging

- Objective / priority: direct text communication if academic schedule permits; **Secondary**.
- Scope: unique direct conversation, messages/list/search/cursors, read/unread, per-user pin/mute, REST polling first or reviewed Socket.IO, privacy-aware presence. Out of scope: groups/voice/video/media, Redis/broker and advanced message operations.
- Dependencies: P6/P7 identity/layout and P10 policies; non-friend/block/presence/retention reviewed. P11 may provide links/UI integration but is not necessary for direct-message persistence. Do not block P14 on this phase if deferred.
- Expected changes: conversation/message modules and test indexes, dedicated compact layout, retry/dedupe and post-commit transport delivery.
- Acceptance: participant-only read/send, one direct pair, persisted ack/dedup sends, correct read positions, private pin/mute/presence and enforced blockers/session state for every transport action.
- Tests: duplicate pair/send races, unread/read boundaries, membership and socket-room injection, revocation/block/reconnect/failed-send; both builds and isolated E2E.
- Risks: counter races, unauthorized broadcasts, transient delivery, cold starts and too much scope. REST persistence is source of truth.
- Academic: G4, G6-G7 support, not independently mandated by PDFs.
- Small sessions / commits: 12A REST messages/list; 12B responsive chat UI; 12C read/pin/mute; optional 12D real-time/presence. `feat(messages): persist authorized direct conversations`.

## P13 - Notifications and settings

- Objective / priority: activity awareness/preferences after core flow; **Secondary**.
- Scope: simple business-service notification writer, persisted list/filter/read/unread/read-all/navigation, unavailable target handling and notification/blocked/presence settings; Settings → Sessions UI, security cooldown/20-session explanation and Security-category in-app notifications. Basic account/profile/privacy settings already arrive in P6/P10. Out of scope: broker/microservices, duplicate message notices, grouping/reminders unless separately selected, invented legal/retention policy.
- Dependencies: P5 session-management API and deduplicated Security event boundary, relevant domain operations from P5-P11 and P10 policies; no hard Messaging dependency. Event audit cannot depend on notification availability.
- Expected changes: notification module/DTOs/queries, narrow writer invoked by feature services, post-commit optional real-time delivery and settings forms. Domain services do not call back through notification readers.
- Acceptance: idempotent operation notifications, correct read-all cutoff, target/block/visibility recheck at read/delivery/navigation, missing target neutral response, preferences honored. No message notification duplication.
- Tests: write retry/read-all races, inaccessible target and preference/policy matrix, pagination and settings behavior; both builds.
- Risks: duplicate notifications on transaction retry, leaked target identity, notification failure causing mandatory audit inconsistency.
- Academic: G4, G6-G7 support; subordinate to required Event release.
- Small sessions / commits: 13A writer and persistence; 13B center/read state; 13C settings; optional 13D grouped/reminder features only with time and approval. `feat(notifications): persist privacy-aware activity updates`.

## P14 - Integration, responsive completion, deployment and academic verification

- Objective / priority: verified runnable submission; **Critical**.
- Scope: production-like remote load testing and measured policy tuning, session-validation/MongoDB overhead assessment (Redis only after demonstrated need), complete responsive/a11y/integration/security checks, headers/attribution/docs, About/Contact and accurate reviewed Privacy/Terms drafts; prepare separate cloud services; owner-authorized Git deployment, final live verification/archives/links. Out of scope: speculative features, automatic commit/push/deploy/submission and invented legal policy.
- Dependencies: P9 academic slice minimum; explicitly selected P10-P13 work; remaining team IDs/actual deadline, deployment domains/providers/credentials and academic monorepo-link clarification. Responsive basics already required from P7 onward.
- Expected changes: release fixes/tests/docs, reviewable deployment commands/config; separate backend/frontend ZIPs when authorized. Atlas remains online DB; credentials provisioned privately.
- Acceptance: every academic matrix criterion has evidence/status; both apps run from clean install and live; frontend route reload/API/CORS/cookies/email/images work as shipped; private/public negative cases hold; Git shows sequential changes and deployment; both ZIPs plus separate GitHub/live links prepared. No secrets/caches/dependencies accidentally packaged.
- Tests: typecheck/lint/format/tests/builds for both apps, isolated replica-set race/transaction suites, browser auth/Event/history/guest flows and narrow/tablet/desktop layouts; safe cloud health/public smoke. Any production write test needs separate authorization; never run test suites against production.
- Risks: stale archives, third-party cookie restrictions, Atlas network/CORS/build URL settings, unavailable links, omitted source headers and last-minute scope. No promise of hosting price/free tier/SLA.
- Academic: all G1-G7/T1-T3, explicit 10-mark Git deployment subclause and Part 2 zero-if-not-runnable gate.
- Small sessions / commits: 14A integration/security; 14B responsive/a11y; 14C internal docs/attribution/legal copy; 14D prepare deployment; 14E authorized staging/cloud deployment; 14F final matrix/archives/link audit and owner submission. Example: `docs: finalize verified Part 2 release and submission evidence`.

## Session 02A - Backend TypeScript Startup & Build Foundation

Session 02A implements this startup/build scope; it was not started during Session 01B. Typecheck, backend build/six tests and frontend build pass. Runtime smoke results are recorded in the application/root READMEs. Session 02B also completes the connector conversion; Session 02C completes model migration; Session 02D.1 completes auth/context; Session 02D.2 completes the User controller; Session 02E completes Event/history/router and removes temporary JS interoperability; initial backend application migration P1 is complete.

The original scope below remains the acceptance reference. Keep the existing Node runtime; no Node upgrade, ESM, feature-folder refactor, environment redesign or API/business changes.

### File review surface

| File | Proposed change in Session 02A |
| --- | --- |
| `backend/tsconfig.json` | New strict compiler config; temporary allowJs/checkJs false; explicit source/output boundaries and no emit on errors |
| `backend/server.js` -> `backend/server.ts` | Mechanical typed conversion only, at current directory location; preserve require.main guard/export, DB-before-listen and current errors/port |
| `backend/config/express.js` -> `backend/config/express.ts` | Mechanical typed app/middleware construction, unchanged routes/order/JSON/error behavior |
| `backend/package.json` | Development type/compiler deps, build/typecheck and compiled start/dev scripts; keep type commonjs; main points to dist/server.js if retained |
| `backend/package-lock.json` | Intentional npm update for the approved tooling only |
| `backend/test/startup.test.js` | Small node:test regression proving emitted app/server import exports the app without connecting/listening; stub connector rather than real DB |
| `backend/README.md`, root `README.md` | Document actually implemented scripts/build/import boundaries; adjust plan progress if completed |

Do not relocate files into src/modules yet. The renamed source files replace their old JS source, not duplicate parallel implementations; generated JS belongs only in ignored dist. Leave `config/db.js`, app/models/controllers/router and existing coordinate test code unchanged. No frontend source/config/manifest edits; frontend build/start verification only. No .env/example/.gitignore/CI or design/PDF changes in this session.

### Dependencies and compiler intent

Proposed development dependencies: `typescript`, `@types/node` (aligned to the retained runtime), `@types/express` (Express 5), `@types/cors`, `@types/morgan`, `@types/http-errors`, `@types/debug`. Session 02A installs TypeScript ~5.9.3 and these type packages (Node 22/Express 5 aligned); exact resolved versions are in the lockfile. Existing locked runtime dependency entries remain unchanged. Reuse existing nodemon. No ts-node/tsx/Babel, new framework/runtime library or dependency cleanup is necessary for this small compile-then-run approach.

Use strict type checking for migrated TS, temporary allowJs with checkJs false for existing JS, rootDir at backend root and outDir dist, noEmitOnError, and CommonJS runtime output with suitable Node module resolution. Exact compatible compiler/module flags are reviewed in Session 02A; Node-aware compiler resolution does not require switching package runtime to ESM. Include only startup/config/app runtime sources; exclude dist/node_modules/tests from emit so every unmigrated require target is copied into matching dist paths. Keep .env loading relative to the backend working directory, not dist. Use typed imports/CommonJS-compatible exports, explicit Express error middleware and Node listener types; avoid unrelated logic changes.

[TypeScript allowJs](https://www.typescriptlang.org/tsconfig/allowJs.html) supports mixed JS/TS migration; [compiler options](https://www.typescriptlang.org/docs/handbook/compiler-options.html) cover build/noEmit checks. These are references, not a config file created here.

### Proposed scripts and startup

| Script | Intended command / behavior |
| --- | --- |
| `build` | `tsc -p tsconfig.json` |
| `typecheck` | `tsc -p tsconfig.json --noEmit` |
| `start` | `node dist/server.js` after build; production installs/builds before startup |
| `dev` | Reuse nodemon watching server.ts/config/app with extensions ts,js; execute build then start, excluding generated output from watches |
| `test` | Preserve `node --test`; add `pretest: npm run build` if the startup regression imports compiled output |

A concrete proposed dev command is `nodemon --watch server.ts --watch config --watch app --ext ts,js --exec "npm run build && npm start"`; verify watcher restarts and failure behavior rather than assume correctness. Build can copy untouched JS through allowJs; it must not connect to MongoDB. Do not add tsc incremental output or clean scripts that delete source directories. No lint/format/CI setup until P4.

### Acceptance and verification commands

From backend in that coding session, after authorized tooling installation:

```sh
npm run typecheck
npm run build
npm test
```

Verify emitted `dist/server.js`, `dist/config/express.js`, copied `dist/config/db.js` and required `dist/app/` imports; import/export regression uses a connector stub and never connects to MongoDB. Check no duplicate test discovery from dist. Existing three schema tests stay database-free.

In a separate frontend terminal:

```sh
npm run build
npm run dev
```

For explicitly authorized development startup only, from backend run `npm start` after build; verify `/` and `/api/health`, then inspect current frontend login screen/proxy integration without mutations. Also run `npm run dev`, check one watcher restart, and stop servers cleanly. At the historical 02A checkpoint these commands used ATLASDB; after 03B use validated NODE_ENV/MONGODB_URI/MONGODB_DATABASE_NAME/JWT_SECRET settings; they are **not** permission to run them in documentation Session 01B. Before startup, validate the target privately as development without printing secrets. No register/create/edit/delete requests, DB writes, real email or production checks. If safe target authorization is unavailable, report startup unverified while completing database-free checks.

Check Git status/diff/check, limit changes to listed files and preserve API/auth/schema/env contracts. Do not treat known security fixes as mechanical migration. No branch change, commit, push or deployment automatically. If source conversion reveals a defect, record it for P3/P8 unless fixing it is separately agreed.

Suggested Session 02A commit: `refactor(backend): add TypeScript startup and build foundation`.

## Session 02B - Database connector TypeScript conversion

Completed: `backend/config/db.js` -> `db.ts`, with direct CommonJS export and `Promise<typeof mongoose>` return type. Only the source-path comment in server.ts needed updating; its existing import resolves the TS module without changes. Existing compiler includes already cover the new file. At completion of 02B, models were left JavaScript for Session 02C.

Preserved: dotenv load timing, ATLASDB, DB-before-listen, success/error messages, returned Mongoose instance and rethrown connection errors. Strict caught-value narrowing reads message without any/unchecked assertions. No Zod, environment contract redesign, database guards, schema/API changes, compiler/dependency updates or feature-folder moves.

Added three database-free compiled connector tests: missing ATLASDB prevents connect, success waits for connect and returns Mongoose, failure logs its message and rethrows the same error. Tests stub dotenv/Mongoose and restore environment/mocks.

Verification: typecheck, build and all nine backend tests; frontend production build; backend/frontend development startup and API proxy (root/health/401/404), with automatic collection/index creation disabled through an external preload. Temporary ports/config preserve existing services; no data mutations, production access, real email, commit, push or deployment. Frontend visual behavior was not reviewed in a browser. The existing MapLibre bundle-size warning remains.

Suggested commit: `refactor(backend): migrate database connector to TypeScript`.

## Session 02C - Existing Mongoose model TypeScript migration

Completed: users/events/eventHistory model sources renamed to .ts with direct CommonJS model exports; compiler includes app/**/*.ts. User raw fields/methods/virtuals have distinct types; Event/history infer fields, ObjectIds and timestamps from unchanged schemas. Names, collection bindings, validators/defaults/index declarations, password hashing, hooks and JSON transforms are preserved. No future User/OTP/Post/Event architecture, API changes, dependencies or environment changes introduced.

Existing Event coordinate tests now import the compiled model. Ten model/controller regressions cover bcrypt, invalid passwords, JSON privacy, normalization/virtuals/defaults, required fields/status/length bounds, User update hook, Event/history timestamps with mocked insertions, and the unchanged JavaScript sign-in controller using the compiled User model. All nineteen tests, typecheck/build, frontend build and development-only startup/proxy smoke checks pass. No database writes, auto-created collections/indexes, real emails or production access. Browser visual behavior and actual database unique-index enforcement remain unverified.

A one-off comparison against pre-migration HEAD verified model/collection names, schema options/paths and index declarations; temporary compile-time checks verified raw User excludes virtuals/methods and hydrated model references/timestamps/methods have the expected types. These temporary review checks are outside the repository, separate from npm test.

Follow-up scope split into Session 02D.1 auth/context and 02D.2 User controller, preserving current API/business behavior; no automatic continuation, commit or push. Suggested commit: `refactor(backend): migrate Mongoose models to TypeScript`.

## Session 02D.1 - Authentication controller and request context

Completed: auth.js -> auth.ts, typed expected registration/sign-in bodies, success response/current hydrated User and local error metadata; unchanged CommonJS exports and password/JWT/middleware behavior. Added app/types/auth.d.ts: AuthClaims for issued id/email/admin and optional Express Request.auth with unknown decoded claim values or string payload. This is type augmentation, not runtime validation or authorization hardening; no claim cast asserts an unsupported shape. Only @types/jsonwebtoken added as development tooling; compiler config/runtime dependencies/User and Event controllers/router/models/env unchanged.

Sixteen new fake-persistence auth tests cover success/missing/incorrect credentials, non-admin registration, duplicate/lookup errors, HS256/20-minute JWT, SECRETKEY fallback, token errors, admin access and preservation of legacy signed string/incomplete payload and truthy-admin behavior. All 35 tests plus backend typecheck/build, frontend build and development startup/proxy smoke pass; no real email, database mutation endpoints, automatic collection/index creation or production use. Existing local services preserved. No browser visual review.

Additional one-off review checks outside repo: all sixteen cases pass against HEAD's original controller; Express RequestHandler compatibility and optional/unknown Request.auth checked by tsc. Body interfaces describe expected client inputs only; stricter request/claim/account checks remain P3/P5. Known raw error/account logging remains unchanged for that later scope.

Subsequent iteration **02D.2** (now completed below): users.js -> users.ts for admin listing, self-profile, allowed profile/password updates and soft delete. Reuse current context with explicit narrowing; preserve API/status/allowlist behavior, add mocked DB regressions and verify both apps. No new JWT logic/dependencies expected. Keep OTP/refresh/Zod/new privacy rules out of this mechanical migration. Then 02E handles Event/history controller/router. No automatic commit/push or continuation.

Suggested commit: `refactor(backend): type authentication and request context`.

## Session 02D.2 - User controller

Completed users.js -> users.ts only, with existing CommonJS exports and typed response documents, expected update body, editable-field allowlist and HTTP errors. Reuses optional/unknown AuthContext; currentUserId preserves legacy string/incomplete/raw ID and missing-context failure behavior without an AuthClaims cast or new authorization rules. No dependencies, compiler config, JWT/auth middleware, schemas or env changes.

Preserved: list/self-profile JSON/messages, 404 behavior, original suspended-account handling, firstName/lastName/email update allowlist, query validators/options, optional password hash/save followed by separate profile update, and soft delete setting status/updated without physical removal. Password/profile consistency, revoked/disabled-account handling and request/claim validation remain later work, not silently fixed here.

Added eighteen tests with mocked persistence; all 53 backend tests/typecheck/build and frontend build pass. The new suite also passes against HEAD's legacy User controller loaded temporarily outside the repo; an independent temporary tsc check verifies Express handler compatibility and optional/unknown request context. Development-only backend/frontend HTTP/proxy startup passed with no mutation endpoints, automatic index/collection creation or production access. Existing services left running; temporary test services stopped. No browser visual review; existing MapLibre bundle warning remains.

Subsequent 02E Event/history/router migration is completed below, preserving current API/business behavior. No automatic continuation/commit/push. Suggested commit: `refactor(backend): type user management controller`.

## Session 02E - Event/history controller, router and P1 completion

Completed events.js/index.js -> TypeScript with direct CommonJS exports, expected input/response types and explicit legacy JWT-context narrowing. Runtime creation/history records remain unknown-valued inputs to Mongoose casting; no casts assert valid actor IDs. Router paths/methods/middleware order unchanged. allowJs is false, checkJs removed, runtime includes TS-only. Backend tests remain JS outside compiler inputs; no dependencies/scripts/runtime changes.

Preserved known behavior explicitly: null Event detail read remains the existing TypeError/500; admin edits/physical deletion, broad body assignment and non-atomic audit remain separate P3/P8 fixes. These parity assertions are temporary migration evidence, not approval of final product/security rules. No new lifecycle/DTO/privacy functionality introduced.

Added eighteen Event/controller tests and seven listener-free real router dispatch tests; all 78 backend tests, strict typecheck and clean-dist build pass. Previous generated output was moved to a temporary directory, not deleted from source. Clean build emits exactly ten runtime JS files from TypeScript, no stale artifacts/tests/env. Both new suites also pass against pre-migration HEAD modules loaded temporarily outside the repo. Frontend build and development startup/proxy pass, with automatic MongoDB creation/indexing disabled and no mutation requests/production access. Existing services preserved; no browser visual review. Existing MapLibre bundle warning remains.

P1 backend application migration is complete. Next major phase: P2 centralized environment configuration and database safety, in bounded sessions with Zod/URI-name guards before any changed connection behavior. No automatic continuation, commit, push or deployment. Suggested commit: `refactor(backend): complete TypeScript migration for events and routes`.

## Remaining decision register

Approved and not blockers for reselection: stack/feature structure, thin controllers/services, Zod/policies/DTO boundaries, core frontend libraries, separate posts/events, Email OTP, preferred session pattern, initial CommonJS behavior and auth/User-before-Event ordering.

Open before dependent work: exact compatible tooling/runtime patch, remaining team IDs/external-code interpretation/deadline, approved D01-D18 implementation contracts in Architecture (no remaining P5 architecture blocker), Event lifecycle/history audience/check-in, public audience semantics/privacy/blocking, Feed eligibility/canonical dedup, Event/Post interaction ownership and inaccessible-link behavior, storage provider, message/presence/retention policies and academic monorepo links. Resolve each before its dependent session, never infer consent from an unanswered question.
