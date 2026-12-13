# UniCon preliminary architecture

Status: Session 01B architecture review, December 12, 2026. Approved directions are identified below; configuration details and remaining proposals are not final decisions. Remaining Session 01 gaps are tracked below; implemented session changes supersede their original findings; documentation review baseline is commit `48f617c`. Sessions 02A-02E have since completed the initial TS migration of backend application code, retaining CommonJS; 04B-04D now implement auth, User, Event and audit module boundaries; remaining target architecture is planned. [Product rules](PRODUCT_SPEC.md), [academic constraints](ACADEMIC_REQUIREMENTS.md) and [delivery phases](IMPLEMENTATION_PLAN.md) remain separate concerns.

## Current system and findings

Two independent npm applications, no workspaces: TypeScript/CommonJS Express backend with TS-only runtime compiler inputs (backend tests remain JavaScript); React/Vite JavaScript ES-module frontend. Backend startup awaits Mongoose before HTTP listen; app construction is separate. Session 04B extracts password auth routes/controller/service and standalone JWT/admin middleware. Session 04C extracts User model/service/controller/routes. Session 04D extracts Event model/service/controller/routes and an Event History model/service. Controllers delegate persistence to feature services; Event service calls history without a reverse dependency. app/ retains only the root router and auth types. Frontend is largely one App.jsx; state drives navigation; fetch wrapper stores JWT/user in localStorage. MapLibre drives public-event mapping/location selection, but UI is login-gated. No real-time transport or social modules exist.

Lockfiles inspected: npm lockfileVersion 3, 135 package entries each. Locked backend Express 5.3.0/Mongoose 9.12.2; frontend React/React DOM 18.3.1, Vite 5.4.2, MapLibre 6.21.0. Declared dependencies are documented in the app manifests. Existing built-in schema tests are limited to three coordinate cases. Session 02A adds TypeScript 5.9.3 strict build/typecheck and three compiled startup regressions in addition to the three existing coordinate tests. Session 02B adds three mocked connector tests (nine total), preserving the ATLASDB/dotenv connection contract. Session 02C adds ten model/controller regressions (nineteen tests total), with unchanged schema/index declarations and no database writes in tests. Session 02D.1 adds typed auth/request context, @types/jsonwebtoken and sixteen auth regressions (35 tests total), with legacy behavior preserved. Session 02D.2 adds a typed User controller and eighteen parity regressions (53 tests total), with profile/password/soft-delete behavior preserved and no dependency/compiler/auth changes. Session 02E completes Event/router typing, removes JS interoperability and adds 25 controller/router regressions (78 tests total); a clean build emits ten runtime files from TS. Known behavior/security/academic gaps remain unchanged. Session 05A.2 subsequently adds ESLint and scoped Prettier; 05C subsequently prepares CI and pins the retained runtime, with real remote acceptance still required. Current machine Node 22.19.0/npm 10.9.3; locked Mongoose needs Node >=20.19.0. No network vulnerability audit was performed; no claim about CVE status is made.

History shows incremental auth/security/comments/event/frontend work, event audit commit `b50a91d`, then setup `3302be3`. Other refs contain profile/ID work not present in current working files; do not assume those features exist. Local `main` points at `d8b0b46`, different from current branch; no fetch or upstream freshness verification performed. Starting tree already contained README formatting changes and untracked PDFs/design.

| Finding | Impact / proposed response |
| --- | --- |
| 04K separates public/authenticated Event routes with explicit DTO allowlists | Public JSON excludes author/account/history. Full visibility/status filtering and pagination remain pending; use safe synthetic test data only |
| 04J implements owner-only Event edits and removes physical deletion | Admin cannot override ownership; cancellation preserves Event/history |
| 04H restricts Event writes to validated mutable fields and a service allowlist | Ownership/internal field injection is closed; 04J removes deleted status/admin override/delete; full lifecycle remains P8 |
| 04I validates JWT claims and resolves current account/role facts | Missing/deleted/inactive accounts fail closed; per-request DB snapshots do not implement server sessions/revocation or atomic concurrent authorization |
| localStorage token, client-only logout, no refresh/revocation | XSS-readable credential and no immediate logout invalidation; review session alternatives below |
| Unrestricted cors(), missing auth rate limits; auth/User/Event request validation implemented in 04F-04H | Safe origin policy and throttles still pending |
| 04E implements safe request errors and lifecycle logging; Morgan/controller raw logging removed | Fixed messages and genuine library categories; UUID correlation and one allowlisted completion/abort record; claims/account policies implemented in 04I; DTO boundaries implemented in 04K; full visibility/privacy and broader access hardening remain pending |
| Event and history writes independent | Partial success and missing audit; transactional services with retry-safe operations |
| History generic action/userId only, admin-only and no GUI | Incomplete actor/change evidence and access; snapshots/diffs and authorized history screen |
| 04J maps missing Event to catalog 404 | Malformed IDs remain 400; no null-read TypeError |
| Unbounded queries and no feature indexes | Excess response size and weak pagination; access-aware cursor queries/indexes |
| Required map coordinates, published/cancelled statuses, no end/participation | Full Event lifecycle remains P8; old Event data will not be migrated or supported |
| 04K SelfUserDTO excludes internal fields; self update still allows email without re-verification | Verified-email mutation policy and auth replacement remain P5/P6 |
| Sync bcrypt, permissive email type/format handling, partial two-step password/profile update | Event-loop cost and non-atomic changes; preserve during migration, isolate in auth redesign |
| Startup configuration/database guards implemented in 03A-03B; no readiness/shutdown | Target/name mismatches fail before connection; grants, lifecycle and deployment verification remain necessary |

Keep useful app/startup separation, error middleware concept, JWT algorithm restriction, password hash exclusion, self-update allowlist, independent deployment boundaries and tests as baseline. Refactor services/policies and contracts. Rewrite frontend map-specific UI in slices. Audit unused uuid (built-in crypto is used); nodemon belongs in development tooling later. MapLibre becomes removable only with map rewrite. bcrypt becomes removable only after approved password transition. Retain cors/morgan/debug/http-errors/dotenv as justified or consolidate later; avoid package churn without benefit.

## Decision status after Session 01B

Approved target (initial backend application TS migration is complete; startup environment validation is implemented in 03A-03B; existing auth/User/Event/history modules are extracted in 04B-04D; remaining target features are planned): Node/Express/MongoDB/Mongoose, React/Vite, strict TypeScript, feature modules, thin controllers/services, Zod config/request validation, centralized errors, reusable authorization/privacy policies, explicit DTOs and separate public/authenticated API boundaries; React Router, TanStack Query, Bootstrap grid/utilities plus custom UI; ESLint/Prettier/GitHub Actions and separate deployments. No repository layer or DI container without a concrete need. Proposed folder structure is approved in principle, with small feature-specific adjustments allowed.

Selected storage: independent `posts` and `events`, optional Post.eventId, Event as single source of event-specific data. Selected product authentication: Email OTP with institution identification/minimal onboarding. Selected preferred session architecture: in-memory short-lived access JWT and rotating Secure HttpOnly refresh credential backed by hashed MongoDB session records, revocation/logout/reuse detection. These choices no longer await general architectural or instructor OTP approval. No separate formal instructor approval is asserted. Specific schemas/indexes/API contracts, OTP implementation details and session deployment/security configuration still require review.

Initial backend TS migration preserves CommonJS runtime behavior with temporary JS interoperability; ESM, feature-module refactor, business/API changes and runtime upgrades are separate stages. Node 24 LTS is the preferred later baseline, subject to isolated compatibility validation; keep the existing runtime initially.

## Session 04A - Source-root transition

Implemented: backend application sources now live in `backend/src/`, initially retaining the existing `server.ts`, `config/` and `app/` layout. TypeScript rootDir is src and inputs are src/**/*.ts; emitted paths remain dist/server.js, dist/config/ and dist/app/. Nodemon watches src for TypeScript changes. All source contents and CommonJS/API/model behavior are preserved. The target app.ts, database/connection.ts and feature modules below remain future structural steps; do not treat them as implemented. No dependencies or runtime versions changed.

## Session 04B - Authentication module extraction

Implemented: `src/modules/auth/` owns the existing password authentication routes, HTTP controller and service. `createAuthRouter(config)` constructs `createAuthController(createAuthService(config))`; the service alone imports the User model and signs JWTs. `src/middleware/authenticate.ts` verifies tokens using explicit JWT settings, while require-admin retains the legacy stateless claim gate. The root API router composes these components without a DI container or global config. Type-only controller/service imports do not introduce a runtime cycle. User model and request auth types stay in src/app until their scoped moves.

HTTP paths/envelopes/messages/statuses, middleware order, HS256/20-minute tokens, legacy claim acceptance and logging/errors are preserved. This is structural extraction, not authorization hardening, OTP/session implementation or DTO filtering. Typecheck, clean-output build, 102 database-free tests and frontend build pass; the old sixteen-case auth suite also passes against the pre-extraction controller through an external adapter. No real database or live HTTP/browser verification is asserted.

## Session 04C - User module extraction

Implemented: src/modules/users owns the unchanged User model (filename header updated), stateless account service, HTTP controller and route factory. The root API router passes its existing token middleware into createUsersRouter; each recognized route applies it before the handler, with the admin gate also applied to listing. Unknown paths/methods retain fallthrough. The controller narrows unvalidated req.auth to an unknown actor ID; the service receives this ID and input directly and does not import Express or Auth. Auth imports users.model, with no reverse dependency or unnecessary account-facts abstraction.

Self-update allowlists, two-step password/profile writes, status-only soft deletion, account-status behavior, error/logging behavior and response serialization remain unchanged. Validation, current-account policies and DTOs are future P3 work. Typecheck, clean-output build, all 112 database-free tests and frontend build pass; eighteen User parity cases also pass against the old controller via an external adapter. No real database or live HTTP/browser verification is asserted.

## Session 04D - Event and audit module extraction

Implemented: src/modules/events owns the existing Event model, stateless service, HTTP controller and route factory. src/modules/event-history owns the existing history model and narrow append/read operations. The Event service imports the history service; history does not import Event commands or HTTP modules. The route factory receives existing token middleware and preserves public reads, protected writes and admin-only delete/history. No separate history router/controller, repository or DI container is added.

Typed update outcomes distinguish updated/not-found/forbidden without putting HTTP responses in the service. The controller handles status/messages, log output and the preserved missing-detail TypeError. Services receive optional actor context with unknown id/admin values; absent-context access remains after lookup where required for parity. Audit maps explicit eventId/actorId/action to the unchanged model. Model schemas and current owner/admin/mass-assignment/deletion/history-access/non-atomic-write behavior are preserved pending separate fixes.

Typecheck, clean-output build, all 126 database-free tests and frontend build pass; eighteen prior Event cases also pass against the pre-extraction controller via an external adapter. Both model sources change only filename headers. No real database or live HTTP/browser verification is asserted.

## Session 04E - Safe request error/logging boundary

Implemented: fixed application error catalog; real Mongoose/MongoServerError instance mapping; parser-only category mapping before routes; a final safe response handler. Arbitrary status/message/name/code fields are untrusted. Non-Error rejections are wrapped at controller boundaries to avoid Express control-flow semantics. Known auth/User messages/statuses and the success:false/message envelope remain compatible; internal errorCode is diagnostic only.

Server crypto.randomUUID IDs are returned in X-Request-ID. Context and one structured request logger run before CORS/parsers/routes, replacing Morgan middleware and controller logs. Allowlisted method/status/outcome/duration/requestId/errorCode exclude URLs, payloads, headers, identity, content, raw errors and stacks. Duration uses hrtime.bigint. Completion/close/abort listeners log once and clean up. Committed-response errors terminate the response without rewriting headers/body or invoking Express default stack logging. No second entry is emitted for late errors after finish. Dependencies remain for later cleanup.

Typecheck, clean-output build, all 142 database-free tests and frontend build pass; new HTTP tests exercise real Express/parser processing on in-memory streams without listening sockets. No database, live proxy/browser or watch check is asserted. Request validation, authorization/account checks, DTOs, Event lifecycle/transactions and CORS remain out of scope.

## Session 04F - Runtime auth request boundary

Implemented: synchronous validateRequest(schema) parses explicit body/params/query sources and writes a typed optional ValidatedLocals<ParsedRequest> result. Auth controllers require parsed locals and never fall back to req.body; the missing result is a controlled internal wiring error. No raw request rewriting, unchecked casts, global parsed-request state or new dependency is introduced. Services import schema-derived input types only; runtime service/auth policies are preserved.

Strict auth schemas normalize email trim/case, validate email syntax, keep registration passwords at minimum six characters and login passwords nonempty, and preserve password contents. Optional names remain optional; current frontend login names are accepted but excluded from sign-in data. Unknown body keys and nonempty params/query are rejected before controller/service work. Zod failures become the existing safe 400 INVALID_INPUT without raw issues/inputs/causes; response envelope stays compatible.

Typecheck, clean-output build, all 155 database-free tests and frontend build pass. Tests cover schema/middleware/controller boundaries, no DB calls after validation failure, frontend payload compatibility, normalized email, exact password handling and redacted validation logs. No database or network listener is used. User/Event validation, JWT claims/account checks, DTOs, Event lifecycle and OTP/session work remain outside 04F.

## Session 04G - Runtime User request boundary

Implemented: all existing User routes validate explicit body/params/query sources after their unchanged authentication/admin gates. List, self-read and soft-delete share one bodyless schema accepting undefined or a strict empty object. PATCH and legacy-partial PUT share one strict profile schema for optional firstName, lastName, normalized email and exact minimum-six password. Unknown/internal fields and nonempty params/query are rejected with safe INVALID_INPUT before persistence.

The update controller consumes typed parsed locals only; the service input derives from schema output and retains a separate defensive allowlist plus actor-scoped operations. Empty updates, email mutation, separate password/profile writes, soft deletion, response envelopes and account-status behavior are preserved. Typecheck, clean-output build, all 165 database-free tests and frontend build pass without database or listener use. Event validation, claims/current-account/authorization policies, Event fixes and DTO/API boundaries remain ordered as 04H-04K.

## Session 04H - Runtime Event request boundary

Implemented: strict schemas cover every Event body/params/query source. Bodyless operations accept undefined or an empty object; query is empty; IDs are exact 24-hex ObjectId strings. Create/update share trimmed text bounds, timezone-bearing ISO datetime, numeric coordinate limits and the current status enum. Create requires core Event fields; PATCH remains partial and permits `{}`. Unknown, ownership and internal fields are rejected.

Event controllers consume typed parsed locals only and fail closed if validation is absent. Schema-derived service inputs are narrowed again through a defensive writable-field allowlist; createdBy remains actor-derived. Existing authentication/admin ordering, response envelopes, status lifecycle, missing-detail 500, admin override/delete and non-atomic audit behavior are unchanged. Typecheck/build, all 176 database-free tests and frontend build pass without database or listener use. Claims/current-account policies, behavior fixes and DTO/API boundaries remain 04I-04K.

## Session 04I - Verified claims and current account policies

Authentication now has explicit stages: HS256 signature/expiry verification, Zod claims validation, a single injected Users account-facts lookup, then a pure active-account policy. JWT claims require a 24-hex id, valid string email, boolean admin and finite integer iat/exp with exp > iat, without coercion. Additional JWT fields are stripped from parsed context; supported library checks such as nbf still run before parsing. Correct currently issued tokens remain accepted.

req.auth contains verified token snapshots; req.actor is independently constructed from current DB id/email/status/admin. The Users service uses an inclusive _id/email/status/admin projection with lean() so passwords, qrToken and full profiles are not fetched and Mongoose defaults/casting cannot silently grant access. Missing/deleted accounts yield 401; suspended/unknown states and malformed stored admin yield 403. The JWT catch encloses verification only; Mongo failures retain centralized error classification. Pure shared policies decide active-account/admin access; require-admin reads the established actor without repeating lookup.

Users controllers use current actor IDs; Event controllers/services receive a typed actor and the existing owner-or-admin update policy uses boolean admin strictly. Token email/admin are never current authorization facts. Admin grant/revocation and email changes are covered with unchanged JWTs. Account facts are a per-request snapshot, not transactional authorization or server-session validation. No server-session model, refresh, OTP, onboarding, DTO or Event behavior redesign is introduced. 04J remains responsible for owner-only editing, no physical Event deletion and missing-detail 404; 04K for response/public boundaries. Existing non-atomic password/profile and Event/history writes remain.

Typecheck, normal and isolated clean-output backend builds, all 190 database-free tests and frontend build pass (existing MapLibre warning). Narrow projection/lean and real Express middleware/error paths are exercised with mocked persistence and in-memory streams. No real database or network listener is used; no browser/proxy/watch check is asserted.

## Session 04J - Event ownership, no deletion and two statuses

Event editing is owner-only through the shared policy and Event service; administrative role does not grant access to foreign Events. Missing or malformed stored ownership fails closed. Missing detail/update uses EVENT_NOT_FOUND 404; denied updates use EVENT_FORBIDDEN 403 through the central handler. Invalid IDs remain 400. Public read serialization/filtering remains unchanged until 04K.

The Event DELETE route, controller handler and service command are removed, along with all frontend delete controls/helper. DELETE falls through to safe route 404 without account/persistence calls. Mongoose and Zod accept published/cancelled only and their inferred TypeScript types exclude deleted. Frontend status options/styles match; only the owner sees Edit. Cancellation preserves Event identity/details and existing audit records through the existing update flow. History remains admin-only, generic Event updated audit entries and independent non-atomic writes are retained pending later work.

Owner decision: this version will not import old Event data. No legacy-status processing, migration, compatibility layer or database cleanup is needed or authorized. Future compatibility work needs a concrete requirement rather than an assumed old-model obligation. Full Event lifecycle remains P8; DTO/public boundaries remain 04K. Existing user-account deleted state is unrelated and unchanged.

Verification: 191 database-free tests, backend typecheck/normal and isolated clean-output build (30 matching runtime files), frontend build and actual Event form/card SSR checks pass. SSR uses no HTTP/WebSocket listeners; it is not a browser or responsive UI test. Existing MapLibre warning remains. No real database, data migration or live HTTP/proxy/watch check was used.

## Session 04K - Feature DTOs and explicit read surfaces

users.dto.ts defines SelfUserDTO (reused by auth and self responses) and AdminUserDTO. events.dto.ts defines PublicEventDTO and AuthenticatedEventDTO with canEdit computed from the shared owner-only policy. event-history.dto.ts defines the admin-only EventHistoryDTO. Mappers construct allowlists directly from narrow source fields, return string id/reference IDs and explicitly serialize dates to ISO strings. Only already-safe DTO objects are spread; full documents/toJSON/toObject results are never spread or filtered by subtraction. No generic mapper layer, new dependencies or compatibility aliases are added.

Event routes compose separate routers at /api/public/events and /api/events. Public reads use public mappers regardless of any Authorization header, without account lookup. Authenticated reads/commands require validated JWT/current account and return the authenticated mapper, including create/update; history retains its admin gate. Auth/User/authenticated Event routes apply private, no-store before access/validation. Controller responses preserve envelope names/statuses/messages; frontend uses id-only entity keys and server canEdit, with no raw ownership/identifier fallbacks.

DTOs close accidental identity/internal-field exposure; they do not implement publication visibility, blocking, moderation or PII removal from authored text. The existing unfiltered Event set remains and public reads must use only safe synthetic test data until visibility policies exist. Full lifecycle/history design remains P8, session architecture P5 and Guest UI P7. No model/data migration or real DB access is introduced.

All 214 database-free tests, typecheck, normal and isolated clean-output backend builds (34 matching runtime files), frontend build and synthetic DTO-driven SSR checks pass. Five new mapper cases and 18 HTTP cases cover exact field sets for all 14 endpoints, reference/date types, optional fields, injected sensitive fields, owner-only permissions and cache behavior. P3 acceptance evidence and remaining limits are recorded in Implementation Plan. SSR is not browser/interactive/responsive evidence; no real DB or network listener was used, and the existing MapLibre warning remains.

## Significant decisions and retained alternatives

### Runtime and backend module system

Problem: consistent local/CI/hosting runtime and a safe TS transition.

| Option | Advantages | Disadvantages |
| --- | --- | --- |
| Keep observed Node 22 initially | Lowest immediate change, compatible with locked engines | Older support line; patch level needs updating separately |
| Node 24 LTS baseline | Supported LTS, mature line, engine-compatible in principle | Must verify locked dependency install/build/startup on actual patch |
| Newer supported LTS | Longer runway | Additional upgrade surface with no course feature benefit |
| TypeScript emits CommonJS first | Matches current backend, isolates typing from module migration | ESM-only packages may need explicit interop/replacement |
| TypeScript NodeNext/ESM now | Consistent import syntax/runtime ESM ecosystem | Changes require/import, __dirname, extension resolution and test/startup guards together |

Decision: preserve CommonJS runtime behavior during initial incremental TypeScript migration. ESM is deferred for separate review after that migration. Node 24 LTS is the preferred future baseline, not an instruction to upgrade runtime with TS. Keep the observed runtime initially and validate the chosen Node 24 patch independently before pinning local/CI/hosting. Session 05C pins the retained Node 22.19.0 in .nvmrc without upgrading it; do not call that baseline a current secure patch. Frontend stays ESM. Status: initial module behavior approved; exact compiler configuration is scoped to Session 02A, runtime patch/upgrade remains open.

Use `tsc` for production builds, explicit `strict` typing and build output in dist; a lightweight TS development runner may be justified later. Sessions 02A-02E used mixed JS/TS interoperability while converting slices; temporary allowJs has now been removed. Tests remain JavaScript and execute compiled application code. Never use type assertions to hide invalid environment/request values. Mongoose raw document, hydrated document, ObjectId and lean DTO types must stay distinct. Express async errors and typed auth context require deliberate tests. Preserve endpoint behavior during mechanical conversion; change contracts in later reviewed commits.

### Backend organization

Problem: growing related logic across layer folders. Options: retain layers (minimal moves, scattered feature changes), feature modules (related code together, import discipline required), service/repository/DI architecture (test seams, excessive abstraction here). Decision: feature modules plus a small shared foundation, approved in principle; no generic repositories/DI container without concrete need. Mechanical TS conversion happens before this structural refactor.

```text
backend/src/
  app.ts                      Construct Express, middleware and routes; no connect/listen
  server.ts                   Config, connect, listen, signals and shutdown
  config/env.ts               Parse once with Zod, typed read-only config
  database/connection.ts      Guarded Mongoose lifecycle
  middleware/                 Authentication, validation, errors, request IDs
  policies/                   Reusable access facts and pure decision helpers
  shared/                     Errors, pagination, small utilities/types
  modules/
    auth/ institutions/ users/ social/ posts/ events/ interactions/
    event-history/ feed/ messaging/ notifications/
backend/test/                 Integration/API suites; unit tests may be colocated
frontend/src/
  app/                        Providers, router, app initialization
  layouts/                    Social, guest, auth and messaging shells
  pages/                      Route composition
  features/                   Auth, profiles, social, posts, events, feed, messaging, notifications, settings
  components/ui/              Shared accessible UI primitives
  lib/                        API client, query client, small shared helpers
  assets/ styles/             Production brand/images and CSS
```

Feature files as needed: routes, controller, service, model, validation, DTO/mapper, policy and tests. Do not create empty boilerplate files or shared types for every helper. Current directories remain until individually migrated.

| Module | Owns | Dependencies / boundary |
| --- | --- | --- |
| institutions | Curated institution and verified domain mapping | No auth dependency; users/auth consume domain lookup |
| users | Profile, onboarding completion, settings and account state | Institution reference; identity/profile read helpers for policies |
| auth | OTP, session issuance/refresh/revoke, restricted onboarding authorization | Institutions, narrow users operations, email adapter; never imports feed |
| social | Follow/block edges, friendship/access facts | User IDs/account lookup; does not call Post/Event controllers |
| posts | Regular Post content/placement/visibility and optional Event reference; owns Post commands only | User/wall/policy facts; narrow authorized Event read helper for linking, never Event lifecycle mutation |
| interactions | Reusable likes/comments/replies/views/share operations by typed target | Target-specific authorized resolution through small adapters; target policies, not Feed; no implied shared Event/Post counters |
| events | Independent Event identity/details, lifecycle/participation and commands | New auth/User foundation, policy facts, history append; optional notification writer later; no Post dependency |
| event-history | Append/read audit records, safe actor snapshots | Does not call Event commands; access verified by caller/policy |
| feed | Read-only Post/Event eligibility, composition, filters/sort/cursors/dedup and public/authenticated mapping | Authorized Post/Event queries and reusable policy facts; no creation/management logic and no feed collection |
| messaging | Direct pairs, messages, per-user read/pin/mute and presence | User/social policy facts; no dependency on feed |
| notifications | Persist/read notification items/preferences | Narrow writer called by domain services; no callbacks into those services |

Avoid cycles by keeping Event commands independent of Post/Feed, Post linking limited to narrow authorized Event lookup, access facts independent of consumers, and notification/history writers without reverse service imports. A small shared typed-target resolver/adapters can dispatch policies without making Event/Post services call interaction services in a cycle. Do not add a general repository or DI abstraction for this. Feed orchestrates read composition. Pass IDs/facts or transaction session into narrow functions instead of importing controllers across modules. Shared policies accept facts and return allow/deny; query builders reuse compatible access predicates. Recheck resource-specific permissions after lookup, not only route-role checks.

```mermaid
flowchart LR
  UI[React routes and shared forms] --> API[HTTP API]
  API --> V[Parse body params query]
  V --> A[Session and account context]
  A --> P[Ownership privacy blocking policy]
  P --> S[Feature service]
  S --> DB[(MongoDB)]
  S --> H[Transactional audit writer]
  H --> DB
  S --> N[Notification writer]
  DB --> M[Explicit DTO mapper]
  M --> UI
```

Current ordering: request ID/logging, existing CORS/body parsing, route-specific HS256 verification and claims validation, current-account lookup/policy, route role policy, request validation, controller, service/resource policy, database work, feature DTO mapping, centralized errors. Sensitive routes apply private, no-store before authentication; restricted CORS remains planned. Public routes use no full-session permission assumptions. Never execute writes in mappers. Controller handles HTTP, service owns invariants and transaction scope.

Proposed API success `{ success: true, data, meta? }`; errors `{ success: false, error: { code, message, fieldErrors?, requestId } }`. This is a future breaking contract; migrate frontend with it. Use 200/201, 204 only without body, 400 invalid input, 401 invalid/no session, 403 known forbidden operation, 404 absent or intentionally concealed resource, 409 duplicate/conflict, 429 throttle, safe 500/503 for internal/unavailable conditions. Do not reveal whether hidden profiles/records exist. Error mapping must not echo Mongo/SMTP credentials or raw errors.

## Post and Event storage alternatives (decision retained)

Problem: combine content in feed/wall views while Events also exist independently of the social feed. The Session 01 discriminator recommendation is superseded by the owner's Session 01B decision. All options remain documented for their trade-offs.

| Approach | Feed, wall, pagination and indexes | Validation and TS | Integrity, privacy and existing code | Decision |
| --- | --- | --- | --- | --- |
| 1. Single collection, type + event subdocument | One sort/cursor and common visibility/author/wall indexes; type-specific indexes possible | Natural TS discriminated union, Zod discriminated request union; conditional Mongoose requirements must be carefully maintained | Single ID; bounded Event data embedded atomically; easy DTO routing; risk of invalid field combinations; existing Events need migration | Viable simple alternative with fewer mechanisms; rejected for independent Event direction |
| 2. Mongoose Discriminators, common publication collection | Same efficient common feed and wall query; partial/type indexes; single stable ID | Base + Event/Post schemas enforce subtype fields; TS generic/hydrated/lean typing needs a small proof | No extra join; shared likes/comments targets; separate DTO allowlists; Event deletion must be protected at service boundary; migration still required | Previously recommended in Session 01; rejected in Session 01B because independent Events should not depend on a common publication base |
| 3. Publication base + separate Event detail collection | Base feed sort simple; Event detail lookup adds joins/batching; Event filters may require lookup | Clear separate schemas/types, duplicated identity contract | Shared `_id` as publicationId or unique event publicationId; cross-document create/edit consistency requires transaction; public mapper must merge safely | Rejected: more complexity than current course needs, and base-publication coupling remains |
| 4. Separate posts/events collections, shared logic | Union/merge and globally stable cursor/ranking/index rules harder; walls need two queries or aggregation | Simple independent schemas/types; reusable validators/policies still possible | Closest to existing Event model; IDs use entity type + ID for polymorphic interactions; cross-type DTO policies can drift | Selected in Session 01B for independent Events Hub/map potential; accepts additional Feed union/dedup complexity |

All options can meet coursework with explicit Event lifecycle/history/GUI. Collection naming is not a grade criterion. Selected collections are not yet implemented; concrete schemas, indexes and API contracts will be reviewed in their coding sessions.

### Selected relationship and identity

Event is an independent aggregate and single source of title, description, schedule, location, status, capacity/tags/check-in and other Event data. It can exist without any Post and be absent from Feed/Wall while remaining accessible by its visibility rules. A regular Post can optionally reference one existing Event; multiple Posts may reference the same Event. A Post may have its own authored announcement text, but must not store copied Event facts as synchronization fields or treat a copy as authoritative.

Use distinct Event/Post IDs and typed identity `(targetType, targetId)` where both are possible. There is no required base publication or shared Event/Post ID. Event participants/history always reference Event ID directly. Deleting or removing a linked Post never deletes Event, participation or history. No user, including admin, physically deletes Event. Future Events Hub and map can read Event directly; neither is a current-release deliverable.

On read, resolve the Event through viewer-aware access checks and map its current data; a link cannot expand permissions. On Event edits, invalidate/refetch linked card/detail/feed query representations as well as Event queries. Existing browser caches need normal invalidation/refetch semantics; do not promise all already-open clients update instantly without a delivery mechanism. Do not reveal an inaccessible eventId or hidden Event facts by nested DTO, preview, link text, counters or errors. A visible Post with an inaccessible Event may show a neutral unavailable attachment while keeping only its independently permitted authored content; exact fallback requires product review.

```mermaid
flowchart LR
  P[Posts: own ID and text] -->|optional eventId, many to one| E[Events: own ID and authoritative details]
  EP[Participants] -->|eventId| E
  EH[Event history] -->|eventId| E
  I[Shared interactions] -->|POST plus targetId| P
  I -->|EVENT plus targetId| E
  P --> F[Feed: authorized read composition]
  E --> F
  E -.-> H[Future Events Hub or map]
```

### Shared interactions and bounded data

Consider separate shared likes/comments/replies/views/sharing records using `targetType: POST | EVENT` and `targetId`. Typed resolution must check target existence, audience, owner/wall rules and blocking before reads/writes/counts; do not rely on ObjectId alone or assume polymorphic references enforce integrity. Replies inherit the parent's authorized target; no cross-target reply injection. Archiving can reuse policy/helpers while Event archive preserves lifecycle/history and Post archive follows its own contract.

Open product decision: Event and linked announcement may have independent interactions or use a common Event interaction target. Do not aggregate/merge their likes/comments implicitly. If shared interactions are selected, define canonical resolution, UI attribution, deletion behavior and counts before schemas; deletion of a Post cannot remove Event-owned interactions. Sharing/view semantics, guest aggregation and cleanup of deleted Post interactions also need review. Participants/history never use the Post target under either option.

Embed bounded per-entity settings, field visibility and crop metadata; reference unbounded comments/likes/participants/history/follows/messages/notifications. Counters are optional derived optimizations, not a reason to embed growing ID arrays. Event facts stay in Event, not a Post subdocument.

## Conceptual collections and query needs

Collection/relationship roles below update the conceptual model; they are not concrete schema or index definitions. Final indexes follow approved contracts and measured query needs.

| Concept | Relationship / query and constraint needs |
| --- | --- |
| institutions | Curated unique normalized domain ownership, enabled mapping; exact/subdomain policy reviewed |
| users | Unique normalized identity email; institution reference, onboarding/profile/privacy and account state |
| verificationChallenges | Purpose/generation/digest/attempts/expiry/consumption; TTL cleanup plus atomic identity reservation and explicit expiry checks |
| sessions | User/session identity, hashed refresh credential and rotation/revocation/expiry; lookup/reuse detection and cleanup |
| follows / blocks | Unique directed user pair, reverse lookups, no self edges |
| posts | Own author/text/wall/visibility/timestamps; optional eventId; source-order/filter, wall and Event-link lookup needs |
| events | Independent owner/Event facts/status/schedule/visibility; source-order/filter and Event discovery needs; Feed presence separate from visibility |
| eventParticipants | Direct Event/user relationship; duplicate prevention, capacity transaction, Hosted/Joined/count queries |
| eventHistory | Direct Event/actor relationship, actor snapshot/details, stable chronological reads and immutable audit |
| likes / comments / optional views/shares | Typed target identity; per-user duplicate constraints where applicable, per-target chronological reads, reply parent belonging to same target |
| conversations / participant state | Unique canonical direct pair; membership, per-user read/pin/mute state |
| messages | Conversation reference, ordered pagination and client-send deduplication |
| notifications | Recipient/related typed entity, read status, pagination and optional operation deduplication |

## Feed architecture across two collections

Feed is a read module: combine authorized Posts and Events; enforce eligibility, visibility, profile/wall privacy and blocks; filter, sort, paginate/deduplicate; choose public/authenticated DTO mapping. It owns no Post/Event create/edit/cancel operation. Event visibility answers who may read it; Feed eligibility answers where it may appear. A public Event omitted from Feed can still be visible through public Event listing/details. The Event inclusion mechanism, wall presence and announcement semantics remain open; do not invent a stored feed flag/schema now.

Options: (a) on-demand Mongo aggregation over two sources with `$unionWith`, (b) two indexed source queries plus deterministic bounded merge. Recommend (a) provisionally when cross-source dedup/filtering is needed; simple source-only views can use direct queries. Aggregation centralizes canonical selection before page limit but global sort/lookups may cost more than a single collection; apply indexed source predicates early, measure explain plans and cap page sizes. A two-query merge is valid if it continues fetching until enough authorized canonical items exist and preserves the same global ordering; fixed overfetch followed by filtering is not a correct pagination algorithm. No materialized feed, extra feed collection, Redis or other scaling layer is justified now.

Proposed mixed-feed algorithm, requiring product review before implementation:

1. Establish one server-controlled creation-time upper bound on the first request and carry it in a validated opaque cursor. Build candidates from both sources using the same viewer access facts and approved source/type/search/eligibility filters. Resolve linked Event permissions independently. Do not let a public Post preview reveal a friends-only Event.
2. Order candidates by immutable source creation time descending, fixed type tie-breaker, then source ID descending. Use `(type, id)` as identity; ObjectIds from different collections are not assumed globally unique. Exact sort-field/DTO/cursor contracts remain for P11 review. Updating Event facts does not change its chronology merely through updatedAt.
3. Deduplicate before applying the continuation cursor/limit, across the full eligible source scope under the initial upper bound, not only the current fetched page. Proposed representative for an Event group: an eligible direct Event first; otherwise the most recent eligible linked announcement using the same deterministic tie-breakers. Unlinked Posts remain separate. Suppression must never depend on a hidden or filtered-out Event/Post. Group membership uses only authorized Event references; hidden IDs must not escape. Whether all event-linked Posts count as announcements, whether multiple authored announcements should remain visible, and whether a representative Post previews or only links Event are open product choices.
4. Apply the strict tuple continuation predicate to canonical representatives and return a bounded page plus next cursor. Source tab/filter choices are part of cursor context; an Events-only or Posts-only view builds its own candidate scope. Reject cursor reuse for another tab/filter/viewer context, or restart. Never select a different older announcement after its canonical representative merely falls before the cursor: that would repeat the Event on a later page.
5. Map each entity through its access-specific allowlist mapper; apply the appropriate nested Event mapper only after its own access check. Count/tag/recommendation queries must follow the same audience rules without revealing participant/friend identities.

A creation-time upper bound prevents newly created ordinary records/announcements from moving earlier pages, but this is not a long-lived database snapshot. Edits to visibility/eligibility, blocks, deletion, backdated records or a changed canonical representative can remove/reposition items between requests. Always recheck current access and prefer security to snapshot completeness. Under unchanged candidate data the tuple/canonical rules give deterministic gap/duplicate-free pagination; for mutable data document refresh semantics and dedupe displayed typed IDs/Event groups on the client. If a strict frozen feed is later required, review a snapshot design explicitly rather than claiming cursor pagination provides it. Default eligibility, canonical precedence, tabs/search, ranking and cross-page mutation behavior need owner review and tests before P11 implementation.

## Event lifecycle, participation and audit

Store timestamps in UTC; derive/display with explicit timezone policy and validate end > start. Duration should not become an independently drifting value: derive end from duration or vice versa. Store original timezone only if product requires preserving local schedule semantics.

Capacity recommendation: transaction creates/updates unique participant edge, atomically increments Event count only if below capacity and joinable state, and appends history. Duplicate joins and retry requests must be idempotent or return a clear conflict; count/edge/history commit together. Leaving updates edge/count/history transactionally; prevent negative counts and define rejoin behavior. Retry whole transactions on supported transient failures; do not use Promise.all inside a Mongo transaction. Do not send email/socket events from a callback that can retry; emit after commit. Mongo deployment for integration tests must support transactions (replica set), not a plain standalone instance.

Status alternatives: (a) persist all lifecycle states with scheduler/read reconciliation (easy indexing, stale-state/job complexity); (b) store cancellation/schedule state and derive display state (time-correct but risk missing academic status interpretation/history); (c) store status with centralized reconciliation and effective-state calculation at reads/commands. Recommend (c) provisionally: persist status, record automatic transitions with effective time/actor convention, derive current display as needed and reconcile through a single lifecycle service. Decide scheduler/overdue-transition audit and actor convention with owner/instructor before implementation. Avoid writing during arbitrary public GETs just to update status. Cancellation always persists; archive separate owner preference, not lifecycle status. If full-state persistence is chosen, one small scheduled job plus command checks suffices; no distributed scheduler assumed.

History write and critical Event operation use one transaction. Snapshot minimal actor display label; distinguish action occurredAt from audit writtenAt for automatic transitions. Store meaningful changed fields and human-readable description. Histories immutable through user API. Read authorization follows Event access, not admin-only. Access to participant actor names, private fields and retained records after block/account change needs product review; never expose history publicly.

## Authentication, institutions and onboarding

Decision: Email OTP is selected, not merely preferred. No distinct Login/Registration journeys or mandatory password creation. Flow: student email -> OTP proof -> automatic institution mapping -> minimal onboarding for new/incomplete users -> authenticated session. The owner reports OTP was covered in COMP229; instructor OTP approval is not a blocking dependency. Keep the PDF registration example caveat in Academic requirements without claiming formal instructor approval. Existing password authentication remains until coordinated migration/cutover; new Event business logic depends on the new auth/User foundation (P5-P6).

Institution domain normalization: parse valid email, trim outer whitespace, normalize domain case/IDNA; decide local-part case policy explicitly and apply consistently to identity/limits. Do not strip dots/plus suffixes globally, and reject ambiguous Unicode/control input. Domain match uses exact curated domain; subdomains allowed only by explicit institution configuration with boundary-safe comparison. Unique domain ownership prevents conflicting institution assignment. Seed domains must be verified with institutions, not copied from mockups. Domain possession alone is not enrollment proof.

Provisional routes: POST /api/auth/request-code, verify-code, complete-onboarding; refresh/logout/me transport contracts need review. Account-neutral request response before proof, including existing/new accounts; unsupported domains may be rejected generically as unsupported without revealing account existence.

Challenge proposal: generate code with crypto.randomInt across all 000000-999999 values and zero-pad; compute HMAC with separate server OTP key over purpose+challenge ID+generation+normalized email+code. Low-entropy code hashing alone is vulnerable to offline enumeration; keep key out of MongoDB. Store digest, timestamps, attempt budget and consumed state; never log code. Return an opaque challenge handle; old handles/generations fail after resend.

Verification atomically checks expiry, remaining attempts and not consumed. A wrong code consumes one attempt via guarded atomic increment; a valid match uses compare-and-set/transaction to consume once and establish the verified result. Concurrent successful attempts must create at most one effective authentication result. HMAC comparison uses constant-time comparison when comparing buffers; a DB matching predicate alone does not justify unconstrained application comparisons. Handle absent/expired/consumed/exhausted challenges through neutral verification errors. TTL is cleanup only; explicit time checks enforce expiry.

Resend: enforce 60 seconds from successful reservation, serialize by normalized identity, replace generation to invalidate previous code, and enforce per-email/IP windows/overall sending budget. Five attempts per challenge; replacement must not provide unlimited guesses across successive challenges (identity-window throttles). One-instance in-memory IP limiter is simple but resets; keep email/challenge limits in Mongo for enforcement across restarts. Multi-instance limiter/store can wait; do not claim per-process counters are globally effective. Configure trust proxy only for known hosting topology.

Email delivery options: Resend (simple transactional API, domain verification required), other transactional provider (similar API/operational terms), SMTP (portable, more configuration/error handling). Recommend a small purpose-specific adapter with fake test implementation; Resend candidate, not selected. Verify pricing, sandbox restrictions, sender domain and school delivery before selection. Reserve replacement challenge before send; if send fails, mark only that generation failed/invalid and allow a controlled retry, never restore an old code. Redact provider errors and avoid leaking account existence. No real messages in tests; fake captures code only in test memory, never a production debug endpoint. No email sent this session.

Incomplete onboarding: short-lived narrowly scoped JWT or opaque onboarding session bound to verified email/user, audience/purpose and verification generation; route middleware only accepts it for completion/resume. Require stored proof/account state as appropriate; normal API rejects onboarding token. Completion validates first name, sets institution from proof, atomically/idempotently sets onboardingCompletedAt and then issues full session. Fresh OTP can resume after token expiry without creating duplicate users. Image upload is optional and cannot block registration; upload permissions need restricted onboarding scope if supported.

### JWT session alternatives

| Option | Benefits | Costs/risks |
| --- | --- | --- |
| Short-lived bearer JWT in memory, OTP login after expiry | Smallest implementation, no persistent JS storage | Reauthentication/reload friction; logout cannot revoke token without state |
| JWT in localStorage | Simple persistence, existing behavior | XSS can extract long-lived credential; not recommended |
| JWT in Secure HttpOnly cookie | JS cannot read token, easy reload | CSRF/origin defenses, cookie/site deployment constraints, CORS credentials |
| In-memory access JWT + rotating refresh in HttpOnly cookie with Mongo session | Short access life, renewal and server logout/revocation | More endpoints/state/reuse detection; browser cookie restrictions across sites |
| Opaque server session cookie alone | Easy revocation, simple claims | Does not alone satisfy mandatory JWT session requirement |

Selected preferred architecture (Session 01B): short-lived access JWT in frontend memory, rotating opaque refresh credential in Secure HttpOnly cookie, hashed refresh records in Mongo; session ID in JWT lets protected middleware reject revoked sessions immediately. Pin algorithm, issuer/audience, token purpose, expiry and session/account status; don't put email/admin authority in browser token unnecessarily. Refresh rotate atomically, detect reuse, revoke session family; serialize concurrent client refreshes and define lost-response behavior. Logout revokes session and clears cookie. Exact access/refresh lifetimes require review.

The alternatives above remain useful trade-off history, but changing to them requires a new decision. On application reload, bootstrap calls the refresh endpoint with cookie credentials to obtain a new in-memory access token, then loads session/profile state; no new OTP for a valid refresh session. Treat startup as pending until restoration succeeds/fails, and do not mistake a missing memory token for a definitive logout.

Configuration must follow deployment topology: frontend/backend separate services can share a same-site custom domain, otherwise cross-site cookie rules/third-party blocking may make refresh unreliable. SameSite policy, credentials CORS allowlist, Origin/CSRF protection and HTTPS are essential. Verify actual browsers/hosting domains before choosing. HttpOnly reduces extraction, not all XSS actions. Preferred session architecture is approved; before implementation agree access/refresh lifetimes, absolute/idle session expiration, concurrent refresh coordination, multi-device/session-family behavior, cookie attributes/local development handling, frontend/backend domains, CORS/CSRF and rotation failure/lost-response handling. Reuse detection must distinguish the selected legitimate concurrency/retry behavior from compromise; these details are not silently decided here.

## Authorization, privacy and public interfaces

Policies combine current account/onboarding/session, ownership, Event/publication state, author/wall privacy, viewer friendship and bilateral blocking. Query-level access predicates prevent inaccessible rows entering feeds/counts/cursors; resource policies defend single reads and commands. Do not filter a full unrestricted page in React or trust JWT admin claims alone.

Recommended separate public API surface: GET /api/public/feed, /posts/:id, /events and /events/:id. These are proposed names. Always explicit allowlist mappers; query projection adds defense but does not replace DTO construction. Public API cannot populate user/participant/comment objects. Authenticated DTOs also apply field-level policy and avoid internal Mongo/session fields. Static guest identity is frontend display, never a real author projection. Public IDs do not permit any identity lookup. Test response keys recursively against strict schemas, including when a new sensitive model field is introduced.

Privacy constraints must also govern tags/counts/search/recommendations/cache keys/sockets. Do not cache one viewer's personalized result as public; partition by access context and invalidate after logout/block/visibility changes. Private profile's allowed preview needs approval. Public posting warnings and text/attachment restrictions reduce disclosure risk without pretending DTO redaction sanitizes content.

## Frontend decisions and data flow

Problem: custom Figma visual language, academic responsive framework and growing server state. React/Vite, feature folders/layouts, React Router, TanStack Query and Bootstrap grid/responsive utilities with custom UI are approved target decisions. Specific versions and optional libraries still require implementation-time dependency review:

| Need / options | Recommendation and trade-offs |
| --- | --- |
| Routing: local state vs React Router | React Router for URLs, guarded onboarding/account routes and deep links; small dependency, replace state navigation incrementally |
| Server state: hand-written effects/context vs TanStack Query | TanStack Query when feed/auth mutations begin: cache, invalidation, pagination and retries; disable inappropriate auth/OTP mutation retries; more concepts than basic fetch |
| Auth/local state: Context vs global state store | Small Context/provider for session access state + in-memory token; no Redux/Zustand initially; server profile remains query data |
| Responsive framework: Bootstrap vs Material vs custom-only utilities | Bootstrap grid/utilities with own CSS variables/components fits explicit coursework framework and custom Figma; Material introduces more visual override; custom-only risks rubric. Avoid importing two competing JS modal systems |
| Forms: controlled React + Zod vs React Hook Form | Start controlled auth/event forms with Zod; add React Hook Form only if profile forms justify it. Backend validation remains authoritative |
| Cropper: native canvas/custom vs maintained crop component | Evaluate small accessible crop library during image phase; avoid building complex gestures prematurely; native/browser resizing not a trust boundary |

Use native fetch wrapper with typed methods, safe response parsing, structured errors and centralized session-expiry coordination; no Axios needed. Query invalidation after auth swaps guest/auth feeds, no reload. PublicationCard shares content/counters/actions slots, with public and authenticated presentation adapters; type unions should prevent accidental access to absent private fields. EventCard composes common publication content with Event details/actions. UI reuse never justifies broad DTOs.

Auth state machine shared by AuthPage/AuthModal; countdown based on server retry-after, not client-only timer. Change email resets proof. Dialog needs focus trapping/restoration, Escape, accessible title and background inertness; decide Bootstrap modal integration or one accessible React solution before adding a library. Use one state owner, avoid nested independent auth providers.

Profile read/edit share field definitions and formatting, not raw unfiltered documents. Shared avatar/cropper outputs metadata; shared navigation primitives support social/guest/compact message shells. Error boundary and route fallbacks cover missing/unavailable content. Responsive grid collapses discovery first, then navigation; messaging switches list/chat panes on small screens. Build keyboard, contrast, labels, touch targets, reduced motion, text status indicators and OTP paste support from foundation. No finalized mobile reference exists.

For You follows the two-collection Feed proposal above: stable source creation time + type + ID ordering, canonical Event-group deduplication before pagination and viewer-aware cursor context; no unstable random rank. Eligibility/canonical policy is not yet approved. Enforce bounded page sizes, filter before limit and never expose hidden IDs in cursors. Personalized tiers/rank can be added with a stable snapshot strategy later. Recommendations are separate simple queries, not mandatory feed ranking. Full-text search should start with bounded normalized search and proper indexes after query needs are known, not raw unescaped regex or external search infrastructure.

## Messaging and notifications

Transport options: polling (small scope, higher latency/traffic, no continuous presence), raw WebSocket (lean protocol, custom reconnect/acks/rooms), Socket.IO (reconnect/ack/rooms, additional dependency/protocol). Recommend REST persistence first with short active-view polling for reduced scope, then Socket.IO in one later phase if live presence/read updates remain required. No Redis/distributed service initially. A single backend instance limitation must be documented, not hidden.

Conversation membership and blocking checked for every REST read/write and socket room/event, not just handshake. Unique canonical pair prevents duplicate direct threads. Per-user lastReadMessage/sequence defines read/unread; avoid unread increment races and reading future/unowned message IDs. Cursor messages by `(createdAt,_id)` or reviewed per-conversation sequence. Retry sends with clientMessageId dedupe; acknowledge only after persistence. Presence ephemeral with heartbeat/disconnect grace; lastSeen stored sparingly and shown only if allowed. Pin/mute belong to participant state, not globally shared conversation. Never broadcast to arbitrary user-supplied rooms. Reconnect fetches persisted missed messages. Non-friend/block/retention semantics unresolved.

Notification creation: feature service calls narrow notification writer after authorization; persistence may share the business transaction if immediate consistency is required. Socket delivery follows commit and is best effort; REST is source of truth. Retry/idempotency key prevents duplicate notifications. No broker/microservice. For non-critical notification failure, decide whether business operation must fail; recommend keeping mandatory Event history atomic while notifications can be retried by a small repair mechanism if needed. Recheck target access and blockers at read/delivery/navigation. Read-all uses a cutoff to avoid marking concurrently new items read. No duplicate direct-message notices. Scheduled reminders/grouping postponed.

## Images

Options: MongoDB/GridFS (one platform, database growth/streaming complexity), provider object storage such as S3-compatible (portable controls, more signed-upload/transformation work), managed image service such as Cloudinary (transforms/variants, vendor dependency and access/privacy review). Recommend external storage with opaque asset ID, original metadata and normalized crop coordinates in MongoDB, rectangular and circular/square derivatives. Provider not selected; verify current access controls/costs before choice.

Validate file size/MIME/signature/dimensions server-side, strip EXIF, limit decode size, regenerate derivatives; don't trust extension/client crop. Original/private images must not have permanent publicly discoverable URLs. Authenticated profile-only images require protected/signed delivery, not merely hidden links; short-lived URLs still carry sharing/caching limitations. Public publication attachments are a separate policy. Failed uploads may be cleaned as orphans without database-destructive operations. Keep large binaries out of MongoDB by default. Use default avatar when photo omitted.

## Environment and operations

Approved direction: central Zod parse at startup, no process.env in business logic; database URI separate from name. Required config: NODE_ENV (development/test/production, no default), MONGODB_URI, MONGODB_DATABASE_NAME and JWT_SECRET. PORT is optional, defaults only when absent to 3000, and must be an integer from 1 to 65535. JWT_SECRET must contain at least 32 UTF-8 bytes; generate it using crypto.randomBytes, independently per environment. Length validation cannot prove randomness.

Session 03A implements config/environment.ts as pure parseEnvironment(variables), returning a frozen typed allowlisted object. It reads neither process.env nor dotenv and performs no network access. Zod validates inputs; MongoDB's mongodb-connection-string-url parses URI structure (including SRV/seed lists) without resolving hosts or validating credentials, grants or connectivity. Errors contain fixed field requirements only; raw Zod/URI errors and input objects are never attached as causes. Never log the returned config, URI or secret.

Session 03B completes integration: exported start() loads dotenv quietly and parses process.env only on explicit startup; connector receives URI plus explicit dbName. createApplication({ JWT_SECRET }) -> createRouter(config) -> createAuthController(config) scopes only the secret to each app instance. These direct CommonJS factory exports replace the former singleton app/router/controller and server app export; HTTP contracts remain unchanged. Imports and app construction with synthetic settings need no .env or database. ATLASDB and SECRETKEY support is removed completely without fallbacks; .env.example and the ignored local development .env use the new contract. The existing sufficiently long local JWT secret was preserved. Driver errors are replaced without raw causes; unknown startup failures produce a fixed safe log. 04E now implements request-level error/logging hardening; CORS, readiness and graceful shutdown remain separate work.

Fail before connecting when NODE_ENV/name mismatch: development -> unicon_dev, test -> unicon_test, production -> unicon. If URI contains database path, decode/normalize and require same name; accept absent path only with explicit dbName. Account for connection query options such as authSource separately from target database. Never log URI. Driver connects with explicit dbName. Credential grants remain independent defense; configuration cannot prove Atlas privileges. Tests must also guard host/target test authorization, not only name; do not automatically clear an entire shared test DB.

Distinct JWT secrets per environment are a deployment requirement. A single process cannot prove secrets differ across environments without external secret management; do not claim Zod guarantees this. Validate presence/strength locally and document separate provisioning. Future justified variables: allowed frontend origins (CORS), OTP HMAC key + sender/provider credential (OTP), selected refresh/session configuration, storage credentials/host policy (images). Defaults for TTL/cooldowns can live in typed config, no unnecessary env variable per constant. Frontend only public API origin; .env.example updated alongside actual configuration implementation.

Structured logging with request ID and operation metadata; omit tokens/codes/passwords/cookies/email/URIs and raw request bodies/provider errors. Safe startup error messages; never echo connection errors without redaction. Liveness endpoint is process-only; proposed readiness checks connection availability without revealing config. Graceful SIGTERM/SIGINT: stop accepting requests, drain bounded HTTP/socket work, close DB and exit, with timeout fallback.

## Testing and CI

Session 05C prepares the root GitHub Actions workflow with independent backend/frontend npm ci/check/build jobs and guarded integration after backend, all on ubuntu-24.04 with timeouts. Application Node 22.19.0 is pinned in .nvmrc and bundled npm 10.9.3 verified; official checkout/setup-node actions are full-SHA pinned, credentials not persisted and token contents permissions read-only. Each job checks tracked files after builds; no application secrets/deploy or extra Mongo service. New workflow YAML joins the explicit backend formatting list. Local actionlint and command equivalents pass; actual remote run evidence against the authorized pushed SHA remains required before P4 closure. This pins the existing baseline; Node 24 compatibility/security-patch review remains separate.

Session 05B.2 adds three minimal smoke scenarios to the 05B.1 isolation test: persisted Event/fresh Mongoose read, infrastructure-only commit/rollback and real loopback HTTP -> MongoDB -> exact public DTO/guest denial. Separate process/database/application contexts share one run-owned container. Basename selection and true reverse execution support independent/order checks without changing guards. This is not application-level transactional audit, full privacy or browser acceptance. Existing services/models/dependencies remain unchanged; CI remains 05C.

Session 05B.1 adds explicit database-free discovery with Mongoose/socket guards and a dependency-free Docker integration harness. It owns one pinned, temporary local replica set per run; every standalone scenario owns a unique database and process/default-connection/application context through node:test hooks. Container identity, image, loopback port mapping, database name and cleanup marker are verified; production environment guards are unchanged. The two-context isolation check passes with identical unique synthetic fields. This proves infrastructure isolation, not transaction or HTTP persistence correctness (05B.2). Commands, timeouts and cleanup limits are in backend/README.md; CI remains 05C.

Session 05A.2 implements separate ESLint flat configs and Prettier commands in both existing npm packages. ESLint covers backend TS/CommonJS tests/tooling and frontend JS/JSX with React/Hooks; strict backend typecheck remains independent. Prettier checks explicit package-script file lists rather than Git diffs, initially only tooling configs/manifests and backend clean.cjs; no whole-tree formatting. Tool versions, narrowly documented legacy exceptions and the ESLint 9 support limitation imposed by React-plugin peer compatibility are recorded in the application READMEs. Runtime/module structure is unchanged. Isolated integration infrastructure and actual CI remain 05B/05C; frontend TypeScript/test tooling remains P7.

Keep node:test backend runner; compile TS tests or select a minimal compatible runner path during migration. Supertest is a reasonable later API-test dependency for app construction without real listening. Frontend Vitest + React Testing Library for meaningful UI behavior; Playwright for a few end-to-end journeys. These packages are proposals; none installed. Avoid choosing multiple overlapping runners without benefit.

Without MongoDB: env parser and database-name guards, Zod request schemas, pure lifecycle/policy logic, DTO exact key shapes, normalization/domain mapping, fake-email challenge service boundaries, reducer/forms and UI keyboard behavior. Existing tests validate Mongoose schemas without connecting.

With isolated replica-set test DB: unique email/follow/participant/direct-pair indexes, transactional Event/history rollback, concurrent capacity/join/leave, atomic OTP attempts/resend/consume, refresh reuse/revocation and stored account state, query privacy/pagination and persisted messages/unread counters. Mock-only tests cannot prove race or transaction correctness. Local replica-set container or separately authorized Atlas test DB are alternatives; network-free CI with Mongo service must initialize replica set. No database-backed suite may import production startup or real .env. Use fake email, synthetic data and task-specific cleanup only after safe target validation.

Critical acceptance suites: linked public Post cannot reveal inaccessible Event; linked Post deletion retains Event/participants/history; independent Event without Post; two-source Feed tuple/canonical dedup including cross-page and mutation behavior; typed interaction target enforcement; unsupported domain; bad/expired/consumed/resent codes; attempt/IP/email throttles; incomplete onboarding blocked; auth/session expiration/revocation; recursive public allowlists and forbidden endpoints; private fields/friends/blocking; self/duplicate follows; owner-only Event editing/no deletion; duplicate joins/concurrent capacity; audit on all mutations/rollback; lifecycle boundary times and archive retention; startup guard/log redaction.

CI implementation proposal (tooling direction approved): separate backend/frontend jobs with same pinned Node, npm ci in app directory, typecheck, ESLint, Prettier check, unit/API tests, isolated integration DB where needed, backend compile, frontend production build; E2E after builds with fake email/safe DB. No secrets for unit/build jobs. Check both apps even when one changes at migration gates; do not auto-deploy merely because tests pass. Typecheck scripts must use tsc --noEmit separately from Vite (Vite transpilation alone is not checking). No CI file created now.

## Deployment and release

Keep monorepo, independent service roots. Current commands are in READMEs. Current compiled backend commands: npm ci + npm run build, node dist/server.js via npm start; frontend npm ci + npm run build -> dist static hosting, route fallback after router exists. Render backend and Render static frontend are reasonable candidates; Atlas remains database. Separate credentials, explicit CORS/API origin, HTTPS/cookie topology, readiness, email domain/provider and protected image access must be verified. Avoid Vite preview as production server. Account for hosting restarts/cold starts and socket/session reconnection without assuming a paid tier or SLA. No cost/free-tier assumptions are made.

Render supports separate services in one repository; academic acceptance of directory GitHub links remains open. Final submission requires separate ZIPs and live/GitHub links for each app. No deployment, branch action or new repository authorized here.

## Decision status and risks

Approved: feature architecture/stack and core frontend libraries; separate posts/events; Email OTP; preferred JWT/refresh/server-session pattern; initial CommonJS TS behavior. Do not reopen these as blocking selection questions or treat planned features beyond the completed initial backend application TS migration as implemented.

Open before dependent coding: compiler details and later Node 24 patch validation; Event status reconciliation/history actor/audience; OTP email/domain provider configuration; session lifetimes/concurrency/devices/expiration/topology/cookie/CORS/CSRF/failure rules; Post/Event interaction ownership; Feed eligibility/canonical dedup rules; publication audience labels and privacy/blocking defaults; image storage; messaging/retention; actual deadline/remaining team IDs/external-code interpretation and academic monorepo links. Concrete schemas, indexes and API contracts require phase-specific review. Events Hub/map are future possibilities only.

Main migration risks: losing required Event/history behavior; old lat/lng/status/data compatibility; ObjectId/DTO typing errors; module resolution/startup changes; API response shape breakage; stale UI auth/cache after permission changes; weak test isolation; race conditions; cookie topology; overlarge social scope and frontend deferred too long. Mitigate with small parity commits, safe fixtures/backfill plan reviewed separately, early integrated GUI slice, fail-closed DB guards and repeated both-app verification.

## External technical references

Checked during planning; library/provider details must be rechecked when implementing. Approved decisions and remaining recommendations are project judgments, not guarantees of compatibility or cost.

- [Node release schedule](https://github.com/nodejs/Release): choose a supported LTS and pin one patch after compatibility checks.
- [Mongoose discriminators](https://mongoosejs.com/docs/discriminators.html): schema inheritance in one collection; background for retained but rejected option 2.
- [Mongoose transactions](https://mongoosejs.com/docs/transactions.html): transaction helper/retry behavior and restrictions; basis for audit consistency.
- [OWASP HTML5 security](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html) and [session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html): browser token storage and cookie/session defenses.
- [Bootstrap customization](https://getbootstrap.com/docs/5.3/customize/overview/): customization reference for the approved responsive framework choice.
- [Render monorepo support](https://render.com/docs/monorepo-support) and [Express deployment](https://render.com/docs/deploy-node-express-app): separate service roots and deployment setup.

- [TanStack Query overview](https://tanstack.com/query/latest/docs/framework/react/overview), [React Router routing](https://reactrouter.com/start/declarative/routing) and [Zod](https://zod.dev/): references for approved server-state caching, URL routing and runtime validation choices. Select compatible versions during the respective coding phase.
- [Socket.IO introduction](https://socket.io/docs/v4/): optional later bidirectional transport; persistence and authorization remain application responsibilities.

- [TypeScript allowJs](https://www.typescriptlang.org/tsconfig/allowJs.html), [module output](https://www.typescriptlang.org/tsconfig/module.html) and [compiler options](https://www.typescriptlang.org/docs/handbook/compiler-options.html): mixed-source compilation/CommonJS output background for the scoped Session 02A plan, not configuration created here.

- [Mongoose TypeScript virtuals](https://mongoosejs.com/docs/typescript/virtuals.html) and [methods](https://mongoosejs.com/docs/typescript/statics-and-methods.html): guidance for separating persisted fields, hydrated methods and virtuals during Session 02C; runtime schema behavior was retained.

- [jsonwebtoken verification](https://github.com/auth0/node-jsonwebtoken#jwtverifytoken-secretorpublickey-options-callback) and [TypeScript global augmentation](https://www.typescriptlang.org/docs/handbook/declaration-merging.html#global-augmentation): Session 02D.1 types issued claims separately from optional unvalidated decoded Request.auth. Runtime application-claims validation remains future work; typed client bodies do not validate incoming requests.
