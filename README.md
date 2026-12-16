# UniCon

Rapid development MVP is implemented for owner review: real OTP/onboarding, self-profile editing and durable own text publications. See [demo setup and verification](docs/MVP_DEMO.md). The development database requires explicit guarded posts storage preparation; no Atlas apply or live email was performed. Historical checkpoint summaries below are superseded only for this authorized MVP scope.

Current P6 checkpoint: 6A/069153d and 6B/47eca11 are owner-accepted; all three jobs in [6B CI 49813114523](https://github.com/jjbacnis/UniCon/actions/runs/49813114523) succeeded (owner-reported). 6C implements extended GET /api/users/me and full-Bearer transactional PATCH /api/users/me for profile, single verified-institution Education and privacy preferences. No credentials or Session state changes in PATCH; malformed stored values fail closed, disjoint edits are preserved, identical edits preserve updatedAt. P6 is an acceptance candidate pending 6C review/remote CI. See [Profile and Onboarding](docs/PROFILE_ONBOARDING.md). Earlier unmounted/P5-only profile summaries below are historical; no P7 frontend or production activation is included.

P5 is finally owner-accepted 17/17 at `71cafe7`, with all three jobs successful in [CI 49801613573](https://github.com/jjbacnis/UniCon/actions/runs/49801613573) (owner-reported). P6 6A prepares unmounted profile schemas/DTO/contracts only; completion and PATCH remain unavailable until 6B/6C. See [Profile and Onboarding contracts](docs/PROFILE_ONBOARDING.md). Historical P5 candidate statuses below are superseded by this acceptance.

COMP229 Group Project: MERN stack backend for student campus and event map app (Part 1).

**Be part of what happens next**

UniCon is evolving into a student social network connecting colleges and universities. Events remain the primary coursework entity and have an independent lifecycle and collection. Posts may optionally reference Events; shared visual components do not require shared storage or identity.

## Status and documentation

06G.1 Step 2B implements the coordinated backend cutover: institutional OTP request/resend/verification, Access JWT/current User+Session authorization, hardened-C refresh, cleanup logout and Session management are mounted. The real password-free Users model provisions in the caller-owned transaction; initial timestamps equal authoritative email proof time. Password routes/claims/methods, qrToken model/default/index declaration and bcrypt are removed without database migration or physical index deletion. Startup performs read-only aggregate storage verification before listening, with implicit model/connection DDL disabled. Explicit guarded storage preparation and Institution provisioning remain separate operator actions and have NOT been performed here.

06G.1.1 implements guarded users:grant-admin for existing active, email-verified, onboarded Users, using the shared User fence and direct transaction coordinator. Offline plan is the default; actual promotion requires separate authorization and ordinary P6 onboarding. No credentials, Sessions or HTTP endpoint are created. Step 2B was owner-accepted at 75251b7 with all three jobs green in [CI run 49775963590](https://github.com/jjbacnis/UniCon/actions/runs/49775963590). 06G.2 remains separate; no P5 closure is claimed here.

06G.1.1/5eee45b is owner-accepted with all three jobs green in [CI run 49778426519](https://github.com/jjbacnis/UniCon/actions/runs/49778426519). 06G.2 Part A adds correctness/security evidence only; see the [P5 traceability and acceptance matrix](docs/P5_ACCEPTANCE.md). P5 remains 16/17 accepted until separate A/B/C review completes. No load experiment, k6 installation or rate-policy change belongs to Part A.

P7 frontend authentication, P13 Sessions UI/in-app notifications and P14 production acceptance remain deferred. The existing frontend builds but its password login flow cannot authenticate against this backend. No temporary UI/bypass or public-production readiness is claimed. Earlier checkpoints below describe historical states; this checkpoint supersedes their unmounted/password descriptions.

Session 06 architecture planning was completed on `chore/project-setup`, based on completed P4 commit `b78c09101816cab5a101f8734df5e3c4cec4042d`. [Remote CI acceptance](https://github.com/jjbacnis/UniCon/actions/runs/49045805392) succeeded for backend, frontend and isolated integration (owner-reported totals: 219/219 backend tests, 4/4 integration scenarios; job success independently checked). Planning approval added no application functionality; the implementation checkpoints below record subsequent coding. Backend application TypeScript/CommonJS, validated configuration, feature modules/security/DTO boundaries and P4 tooling/tests/CI are implemented; backend tests/frontend remain JavaScript.

P5 target: institutional OTP via Resend adapter, persistent MongoDB rate limiting, identity, restricted onboarding and JWT/refresh/server sessions. [Architecture](docs/ARCHITECTURE.md#p5-architecture-session-06-planned) records final approval of D01-D18, including operator-only Institutions, hardened-C refresh and User-route cutover; [Plan](docs/IMPLEMENTATION_PLAN.md#p5---institutions-otp-authentication-jwt-and-sessions-planned) defines 17 reviewable implementation iterations, including guarded operator provisioning (no Institution Admin HTTP API). [D12 decision and research history](docs/D12_REFRESH_TOKEN_REVIEW.md) preserves A/B comparisons and the approved hardened-C Session-contained state, post-commit signing, grace/key lifecycle and security/test requirements. 06A.1 contracts/configuration, 06A.2 HTTP security and 06B.1 internal Institution identity primitives are implemented; 06B.2 rate-limit primitives, 06C.1 internal OTP lifecycle and 06C.2 unmounted email orchestration are implemented; mounted OTP and Session behavior is implemented by Step 2B. Further P5 iterations require separately scoped implementation sessions.

Approved transition exception: P5 removes the legacy password backend; until P7, legacy frontend login may fail while backend startup/tests and frontend builds must pass. No compatibility/bypass or temporary OTP frontend. P6 implements backend onboarding/profile, P7 restores full browser auth and removes localStorage credentials, P13 adds Sessions UI/in-app notifications, P14 closes remote load/security/deployment acceptance. This interim state is not ready for public production or academic submission.

The legacy Part 1 frontend still contains password registration/login and localStorage state, alongside public event API reads, authenticated event forms, a MapLibre map, and basic event audit records. The UI requires login even to reach its event views. Event editing is owner-only and physical deletion is unavailable; audit access remains incomplete; see the compliance document.

| Document | Purpose |
| --- | --- |
| [Backend README](backend/README.md) | Actual scripts, API and current backend behavior |
| [Frontend README](frontend/README.md) | Actual Vite setup, map UI and API integration |
| [Product specification](docs/PRODUCT_SPEC.md) | Approved business rules, scope and unresolved choices |
| [Academic requirements](docs/ACADEMIC_REQUIREMENTS.md) | PDF requirements, evidence, gaps and acceptance checks |
| [Architecture](docs/ARCHITECTURE.md) | Proposals, alternatives and technical risks |
| [Implementation plan](docs/IMPLEMENTATION_PLAN.md) | Small sessions, dependencies and release gates |
| [Agent instructions](AGENTS.md) | Persistent development rules |
| [Project requirements PDF](PROJECT_REQUIREMENTS.pdf) | Original four-page specification |
| [Part 2 PDF](PROJECT_PART_2.pdf) | Original final-release rubric and submission requirements |

Priority: academic PDFs > explicit product decisions > design details. Proposed technical choices are not approvals.

## 06A.1 implementation checkpoint

P5 configuration/contracts/error foundation is implemented; mounted OTP/Session services are implemented by Step 2B; internal rate-limit, OTP lifecycle and email delivery primitives are implemented. Startup now validates independent OTP/refresh key rings and rate pseudonym secret plus typed policy/browser/email settings. Provision missing keys privately using backend/.env.example; existing private .env files are preserved. See [backend details](backend/README.md#06a1---implemented-configuration-and-contract-foundation). API errors now include code and use VALIDATION_ERROR plus precise access-token classifications. [OpenAPI](docs/openapi.yaml) describes mounted P5 operations; P6 operations remain deferred. Legacy password routes/claims are removed; frontend source remains unchanged. 06A.1 added no runtime dependency.

## 06A.2 implementation checkpoint

Exact-origin CORS, explicit proxy trust, API Helmet headers and bounded request parsing are connected. Future browser-auth Origin/client/JSON guards and refresh cookie helpers are tested but remain unmounted until the P5 cutover; legacy password authentication is retained. Helmet 9.0.0 is the only new dependency and supports the retained Node 22 baseline. See [backend security details](backend/README.md#06a2---implemented-browser-security-boundary). No OTP endpoints, models, email delivery or session rotation are added.

## 06B.1 implementation checkpoint

Internal Institution schema/unique indexes, strict validation, exact domain lookup, transaction-aware creation/lookup and explicit DTO are implemented. Future OTP and lookup share one mailbox normalization primitive; rate limiting will reuse it. Disabled registration never releases domain ownership. The existing User model/password flow and qrToken remain unchanged. No Institution route, operator command or actual provisioning is added. See [backend details](backend/README.md#06b1---implemented-internal-institution-identity-primitives). [06A.2 CI run 49158008481](https://github.com/jjbacnis/UniCon/actions/runs/49158008481) succeeded for e33ff85 (independently checked).

## 06B.1.1 implementation checkpoint

An explicit Institution operator command is implemented: offline plan by default, guarded --apply with independent target pins, index verification, idempotent create/noop/conflict and safe audit outcomes. No Institution HTTP API or actual provisioning. That historical checkpoint deferred User/admin promotion and retained legacy authentication; Step 2B replaces legacy authentication and 06G.1.1 now implements the separate promotion command. See [operator runbook](docs/OPERATOR_RUNBOOK.md).

## 06B.2 implementation checkpoint

Persistent rate-limit primitives are implemented: exact GCRA, strict rolling windows, cooldowns, UTC quotas, pseudonymous keys and atomic Mongo reservation bundles. They remain unmounted; existing password endpoints are unchanged. See [rate-limit contract](docs/RATE_LIMITING.md) for time/TTL/transaction guarantees, key continuity and integration prerequisites. No actual provisioning, new infrastructure or provider calls.

## 06C.1 implementation checkpoint

Internal deterministic OTP lifecycle is implemented and tested: same-code resend, guarded attempts/consumption, replacement invalidating the old handle, 24-hour terminal-slot cleanup and transaction-safe failed-proof outcomes. [Lifecycle contract](docs/OTP_CHALLENGES.md) describes key retention, DB time, check-only rolling guards and business rollback. No OTP endpoint, email delivery, User/Session creation or issuance is added; password authentication remains active. 302 backend database-free tests and 40 guarded integration scenarios pass. 06C.2 remains separate.

## Current and planned stack

Current: TypeScript for all backend application code, with CommonJS output and no JavaScript interoperability; Node.js/Express 5 (CommonJS), Mongoose 9/MongoDB; React 18/Vite 5 (ES modules), MapLibre GL; bcryptjs, jsonwebtoken; Node built-in test runner. Independent npm lockfiles use lockfileVersion 3. Backend uses TypeScript 5.9.3 with strict checking and a compiled dist entry point; frontend remains JavaScript. Session 05A.2 adds separate ESLint flat configs and explicitly scoped Prettier scripts to both apps. Session 05C implements GitHub Actions CI; P4 remote acceptance is complete. No root npm package exists.

Approved direction: keep Node, Express, MongoDB, Mongoose, React and Vite; migrate both apps incrementally to TypeScript; rewrite the map UI, remove MapLibre in that later rewrite, introduce Zod configuration/request validation, better authorization, testing, ESLint, Prettier and CI. Session 01B approves feature modules/thin controllers/services, separate posts/events collections, Email OTP, in-memory access JWT plus rotating HttpOnly refresh/server sessions, reusable policies/explicit DTOs, separate public/authenticated APIs, React Router, TanStack Query and Bootstrap grid/utilities with custom UI. The initial backend application TS migration is implemented; remaining product/architecture changes and frontend TS migration remain planned. Backend TS migration preserves CommonJS initially; Node 24 LTS compatibility/pinning is a separate later change. Resend and product session parameters are selected in Session 06; remaining implementation mechanisms require the Architecture review register. OTP instructor approval is not a blocker and no formal approval is claimed.

P2 Sessions 03A-03B implement validated startup configuration, environment/database-target guards and explicit settings for connector/auth. ATLASDB/SECRETKEY support is removed without fallbacks; existing local/cloud environment settings must use the new contract before startup. See [backend configuration](backend/README.md#p2-configuration-transition).

Session 04A moves backend application sources unchanged into `backend/src/`. TypeScript still emits `dist/server.js`, `dist/config/` and `dist/app/`; existing startup/test imports remain valid. Nodemon now watches `src/`. Session 04B extracts password authentication into `src/modules/auth/` and reusable JWT/admin middleware into `src/middleware/`. Session 04C extracts User routes/controller/service/model into `src/modules/users/`. Session 04D extracts Events and Event History into `src/modules/events/` and `src/modules/event-history/`. Existing controllers now delegate persistence to services. Session 04E centralizes safe errors and request logging, adds server X-Request-ID headers and removes Morgan/controller logs. Sessions 04F-04H validate password-auth, User and Event requests through strict Zod schemas and typed parsed locals. Session 04I validates JWT claims and current account facts; permissions use the current database role. Session 04J enforces owner-only Event edits, removes deletion and limits statuses to published/cancelled. Session 04K implements DTOs, separate public/authenticated reads and private no-store authenticated responses. Scoped P3 and P4 are complete; P5 remains planned.

## Repository

```text
backend/       src/ application code, test/ suites and independent npm lockfile
frontend/      Current React/Vite application and independent npm lockfile
design/        Design reference PNGs and original assets; not production assets
docs/          Product, academic, architecture and implementation documents
PROJECT_*.pdf  Original academic sources
AGENTS.md      Development rules
```

## Local development (current application)

Prerequisites: Node `22.19.0`, pinned in root `.nvmrc`, and npm `10.9.3` (bundled with that Node release). With nvm, run `nvm install` and `nvm use` from the repository root before entering either app directory. CI verifies the same npm version. Locked Mongoose requires Node >=20.19.0. This retains the existing runtime baseline rather than claiming it is a current secure patch; Node 24 compatibility remains separate reviewed work. Development requires an authorized Atlas development connection; integration tests instead own a disposable local Docker replica set. Never use production credentials for development or tests.

In separate terminals:

```sh
cd backend
npm ci
test -e .env || cp .env.example .env
# Edit .env privately.
npm run dev
```

```sh
cd frontend
npm ci
test -e .env || cp .env.example .env
# Existing .env is preserved.
npm run dev
```

Session 01 was documentation-only; Session 02A adds the build commands below. Backend defaults to port 3000; Vite normally prints a URL on port 5173. The development `/api/` proxy targets `http://localhost:3000`. Open the Vite URL printed in the terminal. Backend `npm run dev` compiles before each nodemon restart. For production-style startup, run `npm run build` followed by `npm start`; the latter runs `dist/server.js` without nodemon. Run backend commands from `backend/` so dotenv still finds its existing .env.

Current backend variables: required `NODE_ENV`, `MONGODB_URI`, `MONGODB_DATABASE_NAME`, `JWT_SECRET` (at least 32 UTF-8 bytes), and optional integer `PORT` (1..65535, default 3000). NODE_ENV has no default. No ATLASDB/SECRETKEY fallbacks remain. Frontend `VITE_API_URL` is empty for proxy use or the public backend origin for production. Never place secrets in `VITE_*`; they are bundled into browser code. Real `.env` files are ignored. The backend example reflects the new required variables; populate credentials privately.

### Database separation

| Environment | Database | Database user |
| --- | --- | --- |
| Development | `unicon_dev` | `unicon_dev` |
| Testing | `unicon_test` | `unicon_test` |
| Production | `unicon` | `unicon_prod` |

The owner reports separate readWrite grants within one Atlas cluster. This is database/credential isolation, not infrastructure isolation; privileges were not independently checked. Startup enforces this database-name mapping before connection (NODE_ENV values: development/test/production), rejects URI path/name conflicts and supplies explicit dbName. authSource is separate from the target. Provision distinct cryptographically random JWT secrets per environment; never log URI/secret/config. Readiness, graceful shutdown and CORS hardening are separate work.

## Verification (current commands)

```sh
cd backend
npm run typecheck
npm run build
npm test
```

Session 05A.1 adds `npm run clean` in backend and makes every backend build remove its own generated dist before compilation. Unused Morgan/UUID dependencies are removed; nodemon and the direct test dependency http-errors move to development tooling. Runtime/module/compiler versions remain unchanged. Subsequent 05A.2-05C steps are also complete; their evidence follows.

Session 05A.2 adds `npm run lint`, `npm run format:check` and `npm run format` in each app. Lint covers application code, backend tests and tooling; Prettier covers only the explicit lists documented in each application README, independent of Git diff. No whole-tree formatting or frontend TypeScript migration is performed. The documented ESLint 9 support limitation follows the current React plugin's peer range; runtime dependencies remain unchanged. 05B/05C subsequently complete isolated integration and CI.

Session 05B.1 keeps `npm test` database-free (218 cases, explicit discovery and real connection guards) and adds separate `npm run test:integration`. The latter requires the pinned image and a local Docker daemon, owns one temporary loopback replica set per run, and isolates each test's database/default connection/application in its own process. Container/target ownership and cleanup are guarded; identical unique synthetic fields in two contexts remain independent. See [backend instructions](backend/README.md#session-05b1---guarded-integration-infrastructure) for image installation, resource limits and cleanup. Persistence/transaction/HTTP smoke remains 05B.2 and CI remains 05C; no production connection or existing model rewrite is involved.

Session 05B.2 adds three smoke scenarios for Mongoose Event persistence, infrastructure transaction commit/rollback and real loopback HTTP/public DTO plus guest denial. The full Docker suite has four independent scenarios on one container per run; allowlisted file selectors and --reverse support independence checks. Ordinary npm test now has 219 database-free cases. Production sources/dependencies are unchanged; Event/history commands are not made transactional. See [smoke-suite instructions](backend/README.md#session-05b2---minimal-integration-smoke-suite). CI remains 05C.

Session 05C adds [.github/workflows/ci.yml](.github/workflows/ci.yml): backend checks/build/tests, frontend checks/build and guarded MongoDB integration on ubuntu-24.04. Official actions use full commit SHAs; contents access is read-only and checkout credentials are not persisted. npm ci uses each app's lockfile/cache path and checks do not change tracked files. Pushes to main/chore/project-setup and pull requests trigger both apps; integration follows backend checks. No application secrets or deployment are involved. Local workflow/command checks pass; [run 49045805392](https://github.com/jjbacnis/UniCon/actions/runs/49045805392) on b78c091 completes P4 remote acceptance. Session 06 does not rerun application checks.

The 214 tests include eleven configuration/import checks, nine isolated startup cases, three mocked connector checks, ten model/controller checks, sixteen auth/middleware cases, eighteen User-controller cases, fifteen Event-controller cases, nineteen routing cases, six auth and seven User service/controller boundary cases, eleven Event/audit boundary cases, thirty-six in-memory HTTP/error/privacy cases, eight logging/lifecycle cases, nine auth-validation cases, eight User-validation cases, ten Event-validation cases, eight claims/account-policy cases, two Event behavior cases, five DTO mapper cases, and three coordinate checks. They use synthetic config, mocked database operations and isolated children; none connect to MongoDB or read actual .env values. Auth settings are passed explicitly; startup tests stub dotenv/network effects. npm test builds first through pretest. These checks do not establish full API/security compliance.

```sh
cd frontend
npm run build
```

Frontend has no test script. Historical verification (Session 02E): backend typecheck, build from a clean dist and all 78 tests, frontend production build and development-only backend/frontend startup/proxy checks pass. Runtime checks disable automatic MongoDB collection/index creation through an external preload and call no data mutation endpoints; existing local services remain untouched. Controller/router suites were also checked against pre-migration HEAD modules to verify parity. The clean build emits exactly ten runtime JS files from TS, with no source JS/test/env copying. Known Event deletion/history/null-read defects remain documented and are not fixed by this migration. The existing large MapLibre bundle warning remains. No cloud deployment or browser visual review is asserted. Part 2 awards zero if either application cannot run: later coding sessions must check both apps regularly against safe development/test configuration.

Session 03B verification: backend typecheck/build and all 95 database-free tests pass; frontend build passes with its existing bundle-size warning. Development-only backend startup/HTTP, npm run dev/watch restart and frontend/proxy checks pass on temporary ports, with automatic collection/index creation disabled and no mutation requests. No production access, cloud deployment or browser visual review was performed. Models, API contracts, dependencies and frontend source/config remain unchanged. The private local development .env was migrated without printing secrets; it remains ignored.

Session 04A verification: backend typecheck, clean-output build and all 95 database-free tests pass; frontend build passes with the existing MapLibre warning. Source contents and generated runtime files are unchanged. Development rebuild/restart was checked using synthetic configuration and mocked database/HTTP effects; no real database connection, live HTTP/proxy check or browser review was performed.

Session 04B verification: backend typecheck, clean-output build and all 102 database-free tests pass; frontend build passes with the existing MapLibre warning. The existing sixteen auth regression cases also pass against the pre-extraction controller through an external adapter. App/startup isolation remains covered by mocked tests; no real database, live HTTP/proxy, browser or nodemon-watch check was performed. API behavior and known security limitations are preserved.

Session 04C verification: backend typecheck, clean-output build and all 112 database-free tests pass; frontend build passes with the existing MapLibre warning. The eighteen User regression cases also pass against the pre-extraction controller through an external adapter. The User model changes only its location and filename header. Isolated startup/import tests remain green; no real database, live HTTP/proxy, browser or nodemon-watch check was performed. Existing API/account behavior is preserved.

Session 04D verification: backend typecheck, clean-output build and all 126 database-free tests pass; frontend build passes with the existing MapLibre warning. The eighteen prior Event regression cases also pass against the pre-extraction controller through an external adapter. Event/history models change only location and filename headers. Existing startup/import checks pass; no real database, live HTTP/proxy, browser or nodemon-watch check was performed. Known Event authorization/deletion/null-read/audit-consistency defects remain unchanged.

Session 04E verification: backend typecheck, clean-output build and all 142 database-free tests pass; frontend build passes with the existing MapLibre warning. Real Express/parser behavior is checked using in-memory HTTP streams without listening sockets. Errors/logs use fixed safe fields; completed/aborted requests log once with a server UUID and monotonic duration. No real database, live proxy/browser or watch check was performed. Authorization, request validation, schemas, successful DTOs and Event lifecycle remain unchanged.

Session 04F verification: backend typecheck, clean-output build and all 155 database-free tests pass; frontend build passes with the existing MapLibre warning. Auth validation rejects invalid requests before persistence, safely returns 400 and preserves current frontend payloads and password contents. No database or network listener was used; no live proxy/browser or watch check is asserted. User/Event validation, account/claims policies and DTOs remain separate work.

Session 04G verification: backend typecheck, clean-output build and all 165 database-free tests pass; frontend build passes with the existing MapLibre warning. User list/read/delete requests accept only absent/empty bodies and empty params/query; profile updates use strict parsed allowlists while preserving partial PATCH/PUT and the legacy non-atomic password/profile sequence. No database or network listener was used. Event validation, claims/current-account policies, behavior fixes and DTO/API boundaries remain 04H-04K.

Session 04H verification: backend typecheck/build and all 176 database-free tests pass; frontend build passes with the existing MapLibre warning. Event routes validate strict body/params/query sources, immutable/internal fields cannot reach persistence, and the current frontend Event payload remains accepted. Generated backend output contains 28 runtime files. No database or network listener was used. Claims/current-account policies, Event behavior fixes and DTO/API boundaries remain 04I-04K.

Session 04I verification: JWT claims and current account policies are implemented separately. Protected routes load only current account facts once, deny missing/deleted/inactive/unknown accounts, and apply current boolean admin independently of token roles. Existing tokens remain compatible; email changes preserve account ID. Backend typecheck, normal/isolated clean builds (30 runtime files), all 190 database-free tests and frontend build pass with the existing MapLibre warning. No real database/listener/browser/proxy/watch check was performed. Per-request account checks do not implement server sessions or atomic concurrent authorization. Event fixes and DTO boundaries remain 04J-04K; OTP/refresh/revocation remain P5.

Session 04J verification: Event editing is owner-only, physical deletion is removed, and Event statuses are published/cancelled only. Cancellation retains Event identity/history; missing records return safe 404. Backend typecheck, normal/isolated clean builds (30 runtime files), all 191 database-free tests, frontend build and Event form/card SSR checks pass. The existing MapLibre warning remains. No real database/data migration or browser/live proxy/watch check was performed. Old Event records will not be imported and no compatibility layer is added. DTO/public boundaries remain 04K; full lifecycle and atomic/detailed history remain P8.

Session 04K verification: five feature DTOs now cover every entity response with string IDs and explicit ISO dates. Public Event reads moved to /api/public/events; /api/events reads require the current account and add owner-policy canEdit. Sensitive responses are private, no-store; frontend uses id/canEdit. Backend typecheck, normal/isolated clean builds (34 runtime files), all 214 database-free tests, frontend build and synthetic DTO SSR checks pass. No real DB/network listener/data migration or browser/watch check was used. Public reads are restricted to safe synthetic test data until visibility policy exists. The P3 scoped acceptance audit and subsequent completed P4 remote acceptance are recorded in Implementation Plan. Existing MapLibre warning remains.

## Deployment overview

One repository can technically host two independently deployed applications. Proposed Render service roots: `backend/` as a Node web service and `frontend/` as a static site. Current backend build/install `npm ci && npm run build` (include development dependencies in the build environment), start `npm start`; frontend build `npm ci && npm run build`, publish `dist`. Set production secrets only in backend hosting, the public backend origin as frontend `VITE_API_URL`, and a restricted backend CORS policy in a later change. `/api/health` is currently a static liveness response, not database readiness. Frontend `preview` is local inspection, not a production static hosting server.

Part 2 requires separate frontend/backend ZIPs, GitHub links and live links. Confirm whether links to two directories of this repository satisfy the GitHub wording. No new repository or deployment is authorized by this document.

## Design references

All 27 screen PNGs and the chat-background PNG were opened during review. SVG source for logo, icon and default avatar was inspected, but SVG assets were not rendered independently. Keep originals in `design/`; copy selected assets into frontend asset directories only during implementation. References include apparently personal email, photos and profile details: replace or obtain appropriate permission before public publication, without copying those values into documentation, fixtures or seeds. See Product specification for the exact inventory and design conflicts.

## 06C.2 implementation checkpoint

Unmounted transactional email adapters/reservations and shared OTP/New Sign-in/Security Alert HTML/plain-text templates are implemented against the approved email mockup. Ledger and Security events have 30-day operational retention; native-fetch Resend runs only after confirmed commit, and automated checks use Fake. [Email contracts and sender activation](docs/EMAIL_DELIVERY.md) document new EMAIL_LOGO_URL/EMAIL_HTTP_REQUESTS_PER_SECOND settings, safe failures, independent budgets, crash limitations and local synthetic preview command. No live OTP endpoints, User/Session creation, real messages, provider/DNS provisioning or frontend authentication changes. Interactive visual and real-client smoke acceptance remain pending.

## 06D.1 implementation checkpoint

Unmounted Session creation now uses a guarded User fence and actual active count to enforce the hard limit of 20, with no eviction or Session TTL. Scope/deadline/cooldown policies and initial hardened-C commitment/post-confirmed-commit signing are implemented; no rotation, JWT middleware or OTP integration is mounted. [Session creation contract](docs/SESSION_CREATION.md) covers first-registration proof, missing identity facts, transaction ownership, counted slots after lost/failed issuance and later phase boundaries. Legacy User/password/qrToken behavior stays active; only a hidden User serialization field is added. No new environment keys or dependencies.

## 06D.2 implementation checkpoint

Unmounted P5 Access JWT/current Session/User authorization is implemented with exact claims, DB permissions, narrow projections and atomic activity updates that do not renew Session expiration. Historical onboarding deadlines constrain only onboarding scope, preserving full Sessions for future P6 transitions. [Access authorization](docs/ACCESS_AUTHORIZATION.md) documents validation/time/error ordering, route scope and race guarantees. Active routes still use legacy auth; cookie/rotation/OTP integration and frontend remain subsequent work. Local checks: 335 database-free and 78 integration passes, both builds; no new dependencies or environment settings.

## 06E.1 implementation checkpoint

Unmounted hardened-C refresh rotation/reuse containment is implemented. [docs/REFRESH_ROTATION.md](docs/REFRESH_ROTATION.md) defines bounded Session state, one-successor transactions, individually timed grace, shared confirmed-commit signing, retained-key migration and accepted limitations. Event persistence is independent of transport readiness; compromise revocation/event commit atomically and mail is best effort afterward. All live routes remain legacy; no refresh/logout/cookie handler, OTP integration or frontend change. No new dependency/collection/environment variable; refresh-specific staged key entries are supported. Local checks: 343 unit and 96 guarded integration passes, backend lint/format/typecheck/build and frontend lint/format/build; existing Vite advisory remains. No real email/provisioning/commit/push.
