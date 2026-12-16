# UniCon backend (current Part 1)

CommonJS Express API backed by MongoDB/Mongoose. Sessions 02A-02E complete the initial TypeScript migration for all backend application code, retaining CommonJS output. Tests remain JavaScript and import compiled modules. Current behavior is still Part 1, not the planned Part 2 API. Read [root instructions](../AGENTS.md), [Architecture](../docs/ARCHITECTURE.md) and [academic gaps](../docs/ACADEMIC_REQUIREMENTS.md) before changes.

## Session 06 status and P5 transition (planned)

P4 is closed: [Actions run 49045805392](https://github.com/jjbacnis/UniCon/actions/runs/49045805392), commit `b78c09101816cab5a101f8734df5e3c4cec4042d`, succeeded in all three jobs. Owner-reported totals are 219/219 backend database-free tests and 4/4 integration scenarios; Session 06 checked remote job summaries and changed documentation only. Scripts/current API below describe implemented code; the 06A.1–06E.1 checkpoints are recorded below, while mounted OTP/session functionality remains planned. Rate-limit primitives are unmounted, not active request enforcement.

See [P5 architecture/review register](../docs/ARCHITECTURE.md#p5-architecture-session-06-planned) and [implementation iterations](../docs/IMPLEMENTATION_PLAN.md#p5---institutions-otp-authentication-jwt-and-sessions-planned). P5 selects institutional OTP, Resend through a small adapter, persistent MongoDB admission limits and JWT/refresh/server sessions. Final owner review approves D01-D18 targets; Institution provisioning is operator-only with no P5 Admin HTTP API. D12 selects hardened C in the [refresh architecture decision](../docs/D12_REFRESH_TOKEN_REVIEW.md): constant-size Session state, no refreshTokens history collection, post-commit HMAC signing, eight-entry grace ring and bounded key lifecycle. D18 retains GET me, schedules PATCH in P6 and removes legacy PUT/DELETE self at cutover. These are approved future contracts, not implemented routes; 06A.1 configuration/contracts, 06A.2 browser security and 06B.1 Institution identity primitives and the 06B.1.1 guarded command are implemented; later iterations remain separately scoped. P6 owns completion/profile APIs; P7 owns frontend auth; P13 owns Sessions UI/in-app notifications; P14 owns remote loads/deployment acceptance.

The reviewed P5 backend cutover removes passwords/legacy JWTs with no compatibility/data migration. Until P7, backend must run/tests pass and frontend must build, while legacy frontend authentication may fail. No temporary authentication UI or bypass; P7 removes localStorage credentials and restores the complete in-memory-JWT/browser session flow. Do not treat the intermediate state as public-production/submission ready.

## 06B.2 - Implemented persistent rate-limit primitives (unmounted)

shared/rate-limit provides exact GCRA (BigInt/integral Decimal128), bounded strict rolling windows, cooldown and UTC counter primitives. createRateLimitService receives a connection, validated environment/pseudonym key and typed operational settings; createAuthenticationRateLimitPolicies adapts existing settings. Algorithms, Mongo storage and policy mapping are separate. No env reads, auto connection/index provisioning, Redis, memory fallback or endpoint mutation. Legacy authentication remains unchanged.

reserve owns a transaction and returns allowed/denied; withReservations joins limits/business callback writes atomically and returns only after confirmed commit; reserveInTransaction joins an existing caller transaction and aborts it on rejection/failure. Callbacks may retry and must use the supplied session with no network/provider/credential issuance or manual commit. Limits use DB-authority time, deterministic write fences/atomic predicates and maximum known rounded Retry-After. Conservative read-only checks may deny only. Storage failures/unknown commits fail closed with AUTHENTICATION_UNAVAILABLE; unknown commit retries never replay callback work.

Before later integration, explicitly establish/verify indexes using ensureRateLimitIndexes on the correctly guarded target; service.ready checks only and fails 503 when infrastructure is absent. State contains no raw email/IP; email uses users.identity.ts and IP normalization expects the trusted req.ip, never raw forwarding headers. Non-TTL per-environment key commitments prevent accidental RATE_LIMIT_KEY rotation from resetting buckets. Do not delete bindings or change policy IDs/algorithms/namespace to bypass live limits. No new .env variable is required; keep the existing pseudonym secret stable. Reviewed online rotation/maintenance remains separate scope.

See [RATE_LIMITING.md](../docs/RATE_LIMITING.md) for concrete APIs, state schemas, UTC rollover, clock/cleanup/retry bounds, numerical policy transitions and testing. Guards/quotas are foundation only: new OTP/email/refresh handlers and their complete traffic classification/reservation bundles arrive in later iterations. Automated checks use synthetic run-owned state; no actual development/production DB or real email is accessed.

## 06B.1.1 - Implemented guarded Institution operator command

Build then invoke node dist/operator/run.js institutions:create explicitly; default is offline plan with zero connection/index/data operations. --apply requires matching environment/database, a separately reviewed OPERATOR_TARGETS_JSON registry and --expect-target fingerprint; production also requires --allow-production and --confirm-target. Only narrow database settings are needed, not JWT/OTP/refresh/rate/Resend secrets. Full server configuration validation is unchanged; both entrypoints reuse the extracted pure database guards. See [Operator runbook](../docs/OPERATOR_RUNBOOK.md) for exact flags, safe URI options/TLS, input file/size bounds, fingerprint review, audit/exit codes, scope/grants and controlled invocation.

Apply explicitly establishes/verifies unique indexes, then creates or returns identical noop (domains compared as a set); conflicting fields/domain ownership return conflict without modifying existing Institutions. Unexpected apply/acknowledgment failures are uncertain, never a success or rollback claim. Deadline/cleanup failure after an acknowledged creation retains that known created status. Audit omits URI/host/credentials/input/name/domain/path/raw errors and must be captured externally; stdout is not a DB ledger. Only an owned connection is closed.

No command was executed against development/production during implementation; tests use synthetic owned Docker data or mocked CLI I/O. No automatic startup provisioning, Institution HTTP API, User/admin promotion, User model/legacy-auth change, new dependency or migration. The command is an available tool, not authorization to provision Centennial. Future operator apply must be independently authorized and reviewed; 06G.1.1 owns admin promotion.

## 06B.1 - Implemented internal Institution identity primitives

Institutions have name, shortName, unique normalized slug, multiple exact normalized emailDomains, explicit registrationEnabled and createdAt/updatedAt timestamps. Internal modules provide strict creation validation, Mongoose validate/save normalization, allowlisted DTO and createInstitution(input, session?) / findInstitutionByEmail(email, session?). Both accept a caller-owned MongoDB ClientSession; no hidden transaction, connection or retry. Unsupported exact domains resolve to null; invalid mailbox input fails VALIDATION_ERROR; creation conflicts use DUPLICATE_RESOURCE. Other driver errors retain transaction labels and must pass through safe boundary mapping before external output.

Domain ownership uses an unconditional unique multikey index, including registrationEnabled=false. Disabling registration neither frees a domain nor hides its Institution from identity resolution. Future verification blocks new User creation after proof while existing active/incomplete accounts retain sign-in/onboarding. No such OTP/account flow is mounted yet.

Shared users.identity.ts holds normalizedEmailSchema/normalizeEmail/getEmailDomain: raw ASCII/control check, surrounding-space trim, whole-email lowercase, normalized maximum 254 bytes/raw bound 320, no plus/dot rewriting. Future OTP contracts alias this exact schema and Institution lookup uses it; future rate keys must use it too. Strict input bounds and [User inventory](../docs/ARCHITECTURE.md#existing-user-inventory-and-deferred-identity-contract-06b1) are recorded in Architecture. Names/shortName are bounded, slugs canonical and domains require bounded ASCII DNS labels; intra-array duplicates after normalization fail validation rather than being silently deduplicated.

This module is not mounted by the app and has no HTTP API. 06B.1.1 now supplies the separate guarded operator runner. autoCreate/autoIndex are false: future guarded operator apply must explicitly establish/verify unique indexes before writing. Tests await index creation and inspect real index definitions before races. Do not run manual provisioning as part of local startup or import, call syncIndexes destructively, or bypass validation with raw-driver writes/query updates. The 06B.1.1 plan/apply command is documented above; actual provisioning is not part of these implementation checkpoints. The approved Centennial input and official references remain in Architecture; automated fixtures use synthetic .invalid domains only.

The active User model, legacy password auth and User routes remain unchanged. qrToken is retained and excluded from DTOs; only model/test consumers were found. Owner approved model/default/index-declaration removal for 06G.1 Step 2B; physical database index removal is forbidden. fullName is used by the frontend and remains derived. No database migration, new runtime dependency, .env update, real email or development/production collection/index/data operation is needed for 06B.1.

## 06A.2 - Implemented browser security boundary

Remote acceptance: [CI run 49158008481](https://github.com/jjbacnis/UniCon/actions/runs/49158008481) completed successfully for e33ff85bc18679eaa0744753275a46bac37dd030; result independently checked during 06B.1.

The app factory receives only validated NODE_ENV, browser settings and legacy JWT_SECRET; startup forwards these explicitly. Router/auth factories retain JWT_SECRET only. No services read environment globals, and app imports/construction remain independent of dotenv, database connections and HTTP listeners.

- CORS allows only configured literal origins, credentials, methods GET/HEAD/POST/PUT/PATCH/DELETE/OPTIONS, request headers Content-Type/Authorization/X-UniCon-Client and exposed Retry-After/X-Request-ID. Vary: Origin is present even without an Origin. Allowlisted preflights return 204 before auth/parsing; untrusted/missing/multiple Origin preflights return safe 403, unsupported method/requested headers return safe 400. Ordinary requests without trusted Origin receive no CORS permission and continue through normal route authorization; CORS is not authentication.
- Reusable browser-auth guards require exactly one trusted Origin and X-UniCon-Client: web, plus application/json for body-bearing operations. Missing/null/malformed/multiple/untrusted origins fail AUTH_ORIGIN_FORBIDDEN; missing/wrong/duplicated marker fails AUTH_CLIENT_REQUIRED; other media types fail UNSUPPORTED_MEDIA_TYPE. Development has the same checks. These guards are exercised only in private test composition until 06G.1; they are not attached to legacy password endpoints.
- Explicit body limits: 8192 bytes (8 KiB) under /api/auth, 102400 bytes (100 KiB) elsewhere. Legacy JSON/urlencoded parsing stays until cutover. Parser failures use existing safe errors; /api/auth responses are private, no-store before CORS/parsing, including failures. No raw body, cookie or credential logging is added.
- Helmet 9.0.0 is the only new runtime dependency, requires Node >=22 and retains CommonJS compatibility. API responses set nosniff/frame/CSP and other default security headers; CORP is same-site. HSTS (31536000 seconds) and CSP upgrade-insecure-requests are enabled only in production, avoiding localhost HTTPS upgrades. Frontend CSP remains P7.
- Express trust proxy is false for the empty list, otherwise only configured IP/CIDRs. Arbitrary X-Forwarded-For from untrusted peers cannot select the client IP. This requires the real proxy chain to sanitize forwarding headers; production topology review remains P14. No unconditional true or hop-count shortcut.
- Refresh transport helpers set __Host-unicon-refresh in production, unicon-refresh-dev otherwise; HttpOnly, SameSite=Strict, Path=/, no Domain. Secure is mandatory in production and HTTPS development. The caller supplies the effective Session expiry (including the onboarding cap); Max-Age follows remaining lifetime. Clear uses the identical profile and Express 5 expiry in the past (no positive Max-Age). Helpers create no credentials, validate no Session and are not mounted on live handlers. Session state/deadlines remain authoritative when implemented.

Use FRONTEND_ORIGINS_JSON for the actual frontend port/origin (default http://localhost:5173); configure API_ORIGIN consistently. No new environment variable or secret is required beyond 06A.1. Automated tests use in-memory HTTP plus private fixtures over isolated loopback HTTP; those fixtures are not public endpoints. Real browser OTP/cookie behavior is P7/cutover acceptance. See [Helmet documentation](https://helmet.js.org/) and [Express proxy guidance](https://expressjs.com/en/guide/behind-proxies/).

## 06A.1 - Implemented configuration and contract foundation

06A.1 implements pure P5 settings/policy validation, future OTP request/response schemas, the public error-code contract and [planned OpenAPI](../docs/openapi.yaml). OTP/email/rate limiting/Session handlers are **not implemented or mounted**. Password routes, 20-minute legacy JWT issuance/claims and current frontend behavior stay until 06G.1; P5 15-minute access policy is configured now, not applied to legacy issuance. 06A.2 connects CORS/body/Helmet/proxy protections and provides unmounted browser-auth guards/cookie helpers as documented below.

Startup now requires independent `OTP_KEYS_JSON`, `REFRESH_KEYS_JSON` and `RATE_LIMIT_KEY` in addition to the existing database/JWT settings. Existing private `.env` files are not rewritten by this iteration; provision missing keys privately using the updated [.env.example](.env.example) before starting. The example intentionally contains blank keys and cannot start until populated. Generate each secret independently with crypto.randomBytes(32).toString('base64url'); do not reuse a key across purposes, versions or environments. Never log or commit settings/key-ring objects.

| Setting | Validated contract / default |
| --- | --- |
| JWT_ISSUER / JWT_AUDIENCE | Bounded nonempty ASCII; default unicon:<NODE_ENV> / unicon:web:<NODE_ENV>. Future P5 issuance/verification consumes them in 06D.2 |
| OTP_KEYS_JSON | Strict {activeKeyId,keys:[{id,secret,lastSignedAt?}]}; one active member, unique bounded IDs, at most eight keys; ≥32 UTF-8 secret bytes |
| REFRESH_KEYS_JSON | Refresh-specific shape, at most three keys. Active: no staged/cutoff; nonactive staged:true: no cutoff; retired: UTC ISO lastSignedAt. See REFRESH_ROTATION.md for implemented signing/verification and rollout |
| RATE_LIMIT_KEY | Independent ≥32-byte pseudonym secret; no empty/control-only secrets |
| AUTH_POLICIES_JSON | Optional strict nested overrides; absent means the approved initial policies. Integer types only, no coercion/unknown keys; approved OTP/session lifetimes, limits/cooldown and signing cadence are fixed; initial rate/email policies and grace timing are tunable within validated bounds |
| API_ORIGIN / FRONTEND_ORIGINS_JSON | Exact serialized origins without paths/userinfo/query/fragment. Defaults http://localhost:3000 and [http://localhost:5173]. HTTP is localhost-only; duplicate/wildcard origins rejected |
| AUTH_SITE_DOMAIN | Production-required lowercase domain binding API/frontend hostnames at label boundaries; e.g. unicon.example is illustrative. It must be an owned site, not a public suffix; parser does not prove domain ownership/PSL registration, DNS, TLS or sender verification |
| TRUSTED_PROXY_CIDRS_JSON | Bounded unique IP/CIDR list; default []; no hostnames, true or /0. Express trusts only this explicit IP/CIDR list (empty means false); configure the actual hosting proxy topology before deployment |
| EMAIL_ADAPTER | fake in development/test, resend in production; production cannot select fake |
| EMAIL_FROM / RESEND_API_KEY | Required in resend mode; sender is a bounded ASCII mailbox on an owned/verified domain. Fake needs no provider credential; tests never send actual mail |
| EMAIL_TIMEOUT_MS / EMAIL_MAX_RETRIES | Defaults 5000 ms / 1; bounds 100..30000 ms / 0..2. Delivery adapter implementation remains 06C.2 |

Key-ring IDs use [a-z0-9_-]{1,16}. A retired entry's lastSignedAt is the last permitted signing cutoff, not a timestamp to reset on restart. Settings validate membership/cutoff syntax and isolation, not runtime key age or cryptographic randomness. Secret comparison uses UTF-8 bytes. Only explicit startup reads environment; config modules are import-safe and pure, returned settings/policies are immutable and isolated per parse. The app factory receives NODE_ENV/browser settings and legacy JWT_SECRET; router/auth factories still receive only JWT_SECRET; future services receive only relevant typed subsettings, not a global config singleton or DB credentials.

Initial policy defaults are in src/config/authentication-policies.ts: OTP 6 digits/600 seconds/five failures/60-second resend/three resends/300-second lock; full idle 30 days, onboarding/cooldown 24 hours, access 900 seconds, 20 Sessions, activity writes 300 seconds; five-second grace/eight entries, signer rotation 90 days/retired retention 35 days. No absolute full-session lifetime setting exists. GCRA defaults are request-email 5/hour B2, request-IP 30/10min B10, resend-IP 30/10min B10, verify-IP 100/10min B20, refresh-Session 6/min B2 and refresh-IP 120/min B20. Strict rolling defaults are 15 failed verifications/email/hour, 10 OTP send attempts/email/hour and five Security sends/User/hour. Global UTC quotas are 30/90/2700, OTP 24/72/2160; events/ledger operational retention is 30 days. No enforcement/storage is claimed yet.

Overrides cannot spend the reserved ≥20% Security headroom or configure refresh admission beyond the bounded grace ring. Approved fixed OTP/session/key-lifecycle values cannot be silently overridden; activity updates cannot become more frequent than once per five minutes. Defaults apply only when a value is absent, never to explicit null. Changing defaults is a reviewed policy/deployment action; configuration validation does not approve product changes. Production checks HTTPS, configured site boundary and Resend before connecting, while existing environment/database URI guards stay unchanged. Provider reset semantics, campus NAT tuning and deployment topology still need their planned acceptance.

Errors now contain `{success:false,code,message}`; the code is allowlisted and messages remain fixed. VALIDATION_ERROR is canonical (INVALID_INPUT removed). Legacy password-only errors remain until cutover. Bearer syntax/claim shape failures use ACCESS_TOKEN_MALFORMED, signature/algorithm/not-before failures ACCESS_TOKEN_INVALID, and genuine expired tokens with valid signature/legacy claims ACCESS_TOKEN_EXPIRED; expired classification never treats forged/invalid claims as trustworthy. Database/account failures remain separate. This does not activate P5 sub/sid/purpose/epoch/issuer/audience checks before 06D.2/cutover. Bounded Retry-After is supported only for trusted catalog 429/503 errors; arbitrary error metadata cannot control headers. REFRESH_CONFLICT never sets/clears a cookie or adds a retry header here. Clients must not refresh on every 401.

Future OTP schemas in src/modules/auth/otp-auth.validation.ts are **unmounted**, separate from live password schemas. They reject raw Unicode/control email input before trim/lowercase, preserve plus/dot aliases, require a canonical 43-character base64url challenge ID and exactly six ASCII code digits, reject unknown fields/params/query, and accept no body (including no empty JSON object) for refresh/logout. Domain eligibility remains Institutions' responsibility. Response allowlists expose only challenge metadata or accessToken/expiresIn/scope, never refresh credentials/digests. Existing User DTOs/models are unchanged.

OpenAPI 3.1 describes future P5 paths with x-implementation-status:planned and explicitly defers P6 operations; it is not a claim those handlers exist. Institution operator commands have no HTTP paths. The spec is syntax-checked by the scoped formatter; no Swagger UI, OpenAPI runtime package or new dependency is installed. References: [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0.html), [Zod schema API](https://zod.dev/api), [jsonwebtoken verification](https://github.com/auth0/node-jsonwebtoken#jwtverifytoken-secretorpublickey-options-callback). These references inform library usage; no external source code is copied.

06A.1 verification: backend lint/scoped format/typecheck/build and 235 database-free tests pass; four guarded Docker integration scenarios pass with the updated real-HTTP error contract. Frontend lint/format/build pass with the existing MapLibre bundle-size warning. No production/Atlas, real email, private .env mutation, actual development startup, browser/watch or provider delivery verification; no OTP/Session endpoint availability is claimed.

## Structure and initialization

```text
src/server.ts                                       Exports start(); explicit startup loads dotenv, validates, connects/listens
src/config/db.ts                                    mongoose.connect(MONGODB_URI, { dbName }) with safe failures
src/config/environment.ts                           Pure Zod parser and target guards used before connection
src/config/express.ts                               createApplication({ JWT_SECRET }); no startup side effects
src/app/routers/index.ts                            createRouter(config); same routes/protection order
src/modules/auth/auth.routes.ts                     Public /register and /login routes
src/modules/auth/auth.controller.ts                 HTTP responses/errors; receives the auth service
src/modules/auth/auth.service.ts                    Password registration/sign-in and JWT issuance
src/modules/auth/auth.validation.ts                 Strict body/params/query schemas and parsed input types
src/modules/auth/auth-claims.validation.ts          JWT claim schema and verified payload type
src/middleware/validate-request.ts                  Parsed locals boundary without raw request mutation
src/middleware/private-response.ts                  private, no-store for credentials/personalized routes
src/middleware/authenticate.ts                      HS256/claims verification and one current-account lookup
src/middleware/require-admin.ts                     Strict administrator policy using the current account
src/shared/errors.ts                                Fixed error catalog and persistence-error mapping
src/shared/authorization.ts                         Current-account, administrator and Event update policies
src/middleware/request-context.ts                   Server UUID and monotonic request start time
src/middleware/request-logger.ts                    One safe JSON completion/abort record
src/middleware/error-handler.ts                     Parser boundary and safe final error handler
src/app/types/auth.d.ts                             Separate issued/verified claims and current request actor
src/modules/users/users.routes.ts                   Per-route token/admin gates for account operations
src/modules/users/users.controller.ts               HTTP responses using the current account actor
src/modules/users/users.service.ts                  Narrow account facts, listing, self-update and soft deletion
src/modules/users/users.validation.ts               Strict body/params/query schemas and update input type
src/modules/users/users.dto.ts                      SelfUserDTO and AdminUserDTO explicit allowlists
src/modules/events/events.routes.ts                 Separate public/authenticated reads, owner updates and admin history
src/modules/events/events.controller.ts             HTTP responses using the current account actor
src/modules/events/events.service.ts                Event operations and audit orchestration
src/modules/events/events.validation.ts             Strict Event request schemas and input types
src/modules/events/events.dto.ts                    PublicEventDTO and owner-aware AuthenticatedEventDTO
src/modules/users/users.model.ts                    User, bcrypt password virtual and admin/status fields
src/modules/events/events.model.ts                  Event including required map coordinates
src/modules/event-history/event-history.model.ts    Event/actor references, action and timestamps
src/modules/event-history/event-history.service.ts  Append/read audit records without Event commands
src/modules/event-history/event-history.dto.ts      Authorized audit allowlist with ISO createdAt
test/events.test.js                                 Three database-free schema validation tests
test/startup.test.js                                Nine isolated compiled startup/import/fail-closed tests
test/db.test.js                                     Three mocked connector/safe-error tests
test/environment.test.js                            Eleven pure configuration/import tests
test/models.test.js                                 Ten compiled model/controller behavior regressions
test/auth.test.js                                   Sixteen legacy auth/middleware regressions
test/users.test.js                                  Eighteen User controller parity regressions
test/event-controller.test.js                       Fifteen Event/history controller/service regressions
test/routes.test.js                                 Nineteen real router/middleware dispatch cases
test/auth-boundaries.test.js                        Six auth service/controller boundary checks
test/auth-policies.test.js                          Eight JWT/account/projection/authorization cases
test/users-boundaries.test.js                       Seven User service/controller boundary checks
test/event-boundaries.test.js                       Eleven Event/controller/service/audit checks
test/event-behavior.test.js                         Two ownership/cancellation preservation cases
test/errors-http.test.js                            Thirty-six in-memory Express/parser/error/privacy cases
test/request-logging.test.js                        Eight request-lifecycle/timing/error cases
test/auth-validation.test.js                        Nine schema/validator/parsed-controller boundary cases
test/users-validation.test.js                       Eight User schema/parsed-controller boundary cases
test/events-validation.test.js                      Ten Event schema/controller/service boundary cases
test/dtos.test.js                                   Five DTO allowlist/serialization/ownership cases
tsconfig.json                                       Strict TS, TS-only runtime sources, no JS interoperability
dist/                                               Generated CommonJS runtime files (ignored)
```

Session 04A moves all application sources under `src/`, with `rootDir: "src"` and compiler input `src/**/*.ts`. Compiled paths remain `dist/server.js`, `dist/config/` and `dist/app/`; tests keep their existing compiled imports. `.env` stays at the backend package root and is not copied into `src/` or `dist/`.

Session 04B extracts the first feature module: auth routes construct a controller with an explicitly configured auth service. The controller handles HTTP responses and forwards failures; the service performs User operations and JWT issuance without Express objects. Bearer verification and the admin gate are reusable middleware. Session 04C extracts User routes/controller/service/model into src/modules/users/. Session 04D extracts Event routes/controller/service/model and a separate Event History service/model. All existing feature controllers now delegate persistence to services. Event service calls the narrow history writer sequentially, with no reverse history-to-Event dependency. User routes receive the existing token middleware, while the controller receives the stateless service and uses the current account actor. Auth now imports the moved User model without a reverse Users-to-Auth dependency. CommonJS factories remain: config/express exports createApplication({ JWT_SECRET }), the router constructs authentication components with the same narrow settings, and server exports async start(). Importing any of these modules loads no .env, validates no runtime config, connects to no database and starts no listener. Tests supply synthetic settings explicitly. Only start() loads dotenv quietly, validates process.env, constructs the app and awaits MongoDB before listening. No graceful shutdown/readiness redesign is implemented.

## Installation and running

From `backend/`, use `npm ci`, privately create `.env` from `.env.example` if absent, and run `npm run dev`. Do not overwrite an existing environment file. Use the following scripts.

| Script | Current behavior |
| --- | --- |
| `npm run clean` | Removes only this package's generated dist directory using node:fs |
| `npm run build` | Cleans dist, then runs `tsc -p tsconfig.json` to emit runtime files |
| `npm run typecheck` | `tsc -p tsconfig.json --noEmit` |
| `npm start` | `node dist/server.js`; run build first |
| `npm run dev` | nodemon watches src/**/*.ts, runs build then start |
| `npm test` | pretest builds, then the guarded runner selects only test/*.test.js (219 database-free tests) |
| `npm run test:integration` | Builds, creates one disposable Docker replica set, runs test/integration/*.test.cjs and cleans up |
| `npm run lint` | ESLint checks all src TypeScript, CommonJS tests/scripts and its own config; zero warnings allowed |
| `npm run format:check` | Prettier checks the explicit file list below without writing |
| `npm run format` | Formats only that same explicit list |

Production-style local startup: `npm run build` followed by `npm start`. Keep the working directory at backend/; .env is not copied into dist. Development builds require development dependencies installed. Node 22.19.0 is pinned in the repository-root .nvmrc; use npm 10.9.3, bundled with that release. Run nvm install/nvm use from the root before entering backend/. Mongoose lockfile engine minimum is 20.19.0. This pins the retained baseline, without claiming it is a current secure patch; runtime upgrades remain separate reviewed work.

Session 05A.1 adds clean-before-build through scripts/clean.cjs, anchored to the backend package rather than the caller's working directory. Failed compilation leaves no previous build to start; npm start still requires a successful build. npm test and nodemon rebuilds use the same build command. CommonJS, TypeScript settings and application behavior are unchanged.

Unused direct dependencies morgan/uuid and @types/morgan are removed. Nodemon and the test-only direct use of http-errors belong to devDependencies. The unused direct @types/http-errors declaration is removed; Express types still require it transitively. Express also retains http-errors as a runtime dependency. Debug remains required by startup. Retained package versions are unchanged; the lockfile loses eight package entries. ESLint/Prettier, integration infrastructure and CI remain subsequent P4 steps.

05A.1 verification: npm ci, backend typecheck/clean builds/all 214 database-free tests and frontend build pass. Clean builds remove a synthetic stale artifact and emit exactly 34 runtime files; cleanup also succeeds repeatedly from another working directory with absent output. The existing MapLibre bundle warning remains. No real database, live HTTP/proxy, browser or nodemon-watch check was performed.

### Session 05A.2 - Code quality tooling

ESLint flat configuration uses @eslint/js recommended rules for CommonJS tooling/tests and typescript-eslint recommended rules for src/**/*.ts. Type-aware linting is not enabled; strict tsc remains the separate typecheck. Node globals are explicit; generated dist, node_modules and coverage are excluded. TypeScript import-equals is permitted for the approved CommonJS build, and ambient namespace declarations are permitted for Express Request augmentation. Two line-level Mongoose empty query-helper generic exceptions preserve the existing type contract. Unused error middleware next is renamed _next, retaining four parameters so Express still recognizes an error handler; a never-reassigned local becomes const.

Prettier runs independently of ESLint, with eslint-config-prettier disabling conflicting style rules. The initial format/format:check scope is exactly `eslint.config.cjs`, `.prettierrc.json`, `package.json`, and `scripts/clean.cjs`, spelled out identically in both package scripts. It never depends on Git status/diff. .prettierignore excludes generated output, dependencies, coverage, lockfiles and environment files. Existing application sources, tests and Markdown are not in the initial formatting baseline. Expand both explicit script lists together when a small formatting change is reviewed; no whole-tree formatting is implied.

Exact development versions: ESLint/@eslint/js 9.39.5, typescript-eslint 8.48.1, Prettier 3.7.4, eslint-config-prettier 10.1.8 and globals 16.5.0. Metadata/peer ranges and actual installation/checks are verified on Node 22.19.0, npm 10.9.3 and TypeScript 5.9.3. Both apps use ESLint 9 to satisfy eslint-plugin-react 7.37.5's declared peer range; npm marks ESLint 9.39.5 unsupported. This is a recorded tooling maintenance limitation, not a claim of current support or security status. Revisit the major when React-plugin compatibility permits; no runtime/module-system upgrade is part of this session.

| Current variable | Behavior |
| --- | --- |
| `NODE_ENV` | Required: development, test or production; no default |
| `MONGODB_URI` | Required mongodb:// or mongodb+srv:// URI, including seed-list support |
| `MONGODB_DATABASE_NAME` | Required target database; passed explicitly as dbName |
| `JWT_SECRET` | Required, at least 32 UTF-8 bytes |
| `PORT` | Integer 1..65535; defaults to 3000 only when absent |

### P2 configuration transition

Sessions 03A-03B implement the pure parseEnvironment(variables) parser and its startup integration. ATLASDB and SECRETKEY are no longer supported; there are no legacy fallbacks. Existing environments and cloud service settings must migrate before starting the new build. Example values deliberately omit credentials/secret and will fail validation until privately configured.

Target mapping: development -> unicon_dev, test -> unicon_test, production -> unicon. A URI database path, if present, must match MONGODB_DATABASE_NAME; an absent path is allowed because dbName is explicit. authSource is independent. Database names and syntactic URI checks cannot prove Atlas grants, network authorization or cross-environment secret uniqueness. Each Database User must retain readWrite only on its assigned database.

Provision cryptographically random JWT secrets separately per environment using Node crypto.randomBytes(32).toString('base64url'), saving the result privately without exposing it in logs or Git. The parser measures UTF-8 bytes, preserves secret contents and cannot establish randomness. Rotating a secret invalidates existing local JWTs; sign in again when intentionally replacing it. Keep the URI separate from the target name; do not move authentication query options into dbName. The ignored local development .env was migrated privately in 03B; its existing sufficiently long JWT secret was retained.

Only server.start() reads process.env or calls dotenv.config({ quiet: true }). Database and auth consumers receive explicit narrow settings. The app captures NODE_ENV/browser/JWT settings and router/auth factories capture only JWT_SECRET, never MongoDB settings; no global mutable config or DI container is introduced. Never log config objects, URI or secrets. Driver failures are replaced by a fixed error without a raw cause; entry-point failure logs allow safe EnvironmentError messages and otherwise use a fixed startup message. Session 04E now supplies safe request errors and structured lifecycle logging; broader security work remains separate. 06A.2 supersedes unrestricted CORS with the explicit allowlist above; P2 alone did not establish production readiness.

For database-free tests, import and call the app factory with a synthetic secret:

```js
const createApplication = require('./dist/config/express');
const app = createApplication({ JWT_SECRET: 'synthetic-test-only-secret-at-least-32-bytes' });
```

No .env, database connection or HTTP listener is required to construct that app. This replaces the earlier singleton app/server exports; HTTP routes and response contracts remain unchanged. No dependencies, scripts, runtime versions or model schemas changed in 03B. Zod and the directly declared mongodb-connection-string-url dependency were added in 03A.

## Actual API contract

Base `/api`; JSON successes generally contain `success: true`. Event reads use `events`/`event`; user routes use `data`; authentication returns `token` and `user`. Errors contain `{ success: false, code, message }` after 06A.1; other current success envelopes remain; all entities use explicit DTOs with string id and ISO dates.

| Method and path | Access | Current behavior |
| --- | --- | --- |
| `GET /` (outside `/api`) | Public | API name/success |
| `GET /api/health` | Public | Static status `ok`, no DB check |
| `POST /api/auth/register` | Public | firstName, lastName, email, password; creates non-admin, 201 + token/user |
| `POST /api/auth/login` | Public | email/password; active account only, 200 + token/user |
| `GET /api/users` | JWT + admin | AdminUserDTO list, no pagination |
| `GET /api/users/me` | JWT | Self profile; requires a current active account |
| `PATCH /api/users/me` | JWT | Allows firstName/lastName/email and optional password |
| `PUT /api/users/me` | JWT | Same partial-update implementation as PATCH |
| `DELETE /api/users/me` | JWT | Sets status `deleted`; subsequent protected requests are denied |
| `GET /api/public/events` | Public | PublicEventDTO list; synthetic test data only until visibility policy exists |
| `GET /api/public/events/:id` | Public | PublicEventDTO; valid missing ID returns 404 |
| `GET /api/events` | JWT/current active account | AuthenticatedEventDTO list; no visibility/status filter or pagination |
| `GET /api/events/:id` | JWT/current active account | AuthenticatedEventDTO; valid missing ID returns 404 |
| `POST /api/events` | JWT | Creates validated event with current actor ownership; separate history write |
| `PATCH /api/events/:id` | JWT | Owner only, including owners who are admin; mutable-field allowlist and separate history write |
| `DELETE /api/events/:id` | Unavailable | Route removed; safe 404 for all callers without persistence |
| `GET /api/events/:id/history` | JWT + admin | Unpaginated EventHistoryDTO list; no GUI |

There is no API logout, participation, check-in, post, messaging or OTP endpoint. Do not document planned routes as already available.

All entity JSON fields are explicitly allowlisted below. Optional fields are omitted when absent; supplied empty string names/location remain strings. Entity identifiers use string id only, references retain string eventId/userId, and returned dates are explicitly formatted as ISO strings. No mapper spreads or serializes a full document. Safe DTO reuse is intentional.

| DTO | Exact fields | Endpoints |
| --- | --- | --- |
| SelfUserDTO | id, email, optional firstName, optional lastName, fullName | login/register user; GET/PATCH/PUT/DELETE /api/users/me data |
| AdminUserDTO | SelfUserDTO fields + status, admin | GET /api/users data[]; admin-only |
| PublicEventDTO | id, title, description, optional location, date (ISO), lat, lng, status | GET /api/public/events events[] and /:id event |
| AuthenticatedEventDTO | PublicEventDTO fields + canEdit (boolean owner policy) | GET /api/events events[], GET /:id and POST/PATCH event |
| EventHistoryDTO | id, eventId, userId, action, createdAt (ISO) | GET /api/events/:id/history history[]; admin-only |

Credential/account/authenticated Event routes set Cache-Control: private, no-store before validation/access work, including route-level failures. Public Event routes never choose a personalized DTO based on an optional Authorization header and perform no account lookup. No former public aliases exist at /api/events: guest reads there receive 401. Public reads retain the existing unfiltered Event set, including cancelled records; this is not a visibility policy. Use safe synthetic test data only until actual visibility is implemented. User-authored text/location may itself contain personal information; DTO allowlists cannot sanitize it.

Event creation requests require title (<=150), description (<=2000), an ISO datetime with explicit timezone, and geographic lat/lng. Location text is optional (<=250). Status enum is `published`, `cancelled`, default `published`; createdBy comes only from the authenticated actor and createdAt/updatedAt are automatic. There is no end time, activation enforcement, attendance or capacity model.

History stores eventId, userId, action and timestamps; generic action strings are not detailed diffs, and no actor-name snapshot is stored. Event and audit writes are not atomic.

## Authentication and security limitations

Passwords are synchronously hashed with bcrypt cost 12 (minimum six characters); password hash is excluded from queries by default and removed by serialization. Registration does not verify institutional email. JWT HS256 includes ID, email and admin, expires after 20 minutes; Bearer header required. Session 04I validates claims and resolves current account facts once per protected request. Missing/deleted accounts receive 401; suspended/unknown states or malformed stored admin receive 403. Role grants/revocations take effect on subsequent requests using current DB roles, independently of token email/admin. No server-side logout/session revocation, request rate limiting or OTP security exists.

Public Event DTOs exclude author identity and internal fields. SelfUserDTO excludes qrToken/password/hash/admin/status; only the admin listing includes allowed admin/status fields. Session 04E supplies safe errors/logs and 04K explicit response allowlists. 06A.2 now enforces exact-origin CORS; full visibility/privacy policies remain pending; public reads must use safe synthetic test data only until visibility is implemented. Sessions 04F-04H validate auth, User and Event requests through strict Zod schemas; invalid bodies, params, types, extra fields and queries fail before feature persistence. Event ownership/internal fields are excluded at both request and service boundaries. Claims/current-account policies and owner-only Event editing are enforced. Physical Event deletion and the deleted Event status are removed in 04J. These are findings to fix in scoped sessions, not changes made here.

## Tests and deployment

`npm test` runs 235 database-free cases (219 P4 regressions plus 16 configuration/contract/error/startup cases from 06A.1): pure config/target guards, connector argument/awaiting/safe-error checks, isolated startup/import/config-failure cases, model/controller regressions and router/middleware behavior. Nine startup cases run in isolated children with fake dotenv/database/network effects. Auth tests supply explicit synthetic secrets and verify independent services/middleware retain their own signing/verification settings. No database connection or writes occur in these tests. Do not run future integration suites against production; use a guarded isolated test database and synthetic identities. Session 01 only inspected tests; Session 02A ran all six tests successfully, plus typecheck and backend/frontend builds. Development-only runtime smoke checks verified npm start, npm run dev/restart, root/health/401/404 responses and the frontend Vite proxy. Automatic collection/index creation was disabled through a temporary preload outside the repository; no data mutation requests were sent. These runtime checks are not part of npm test, and no production database or browser visual review was used.

Session 02B additionally passed typecheck/build/all nine tests, frontend build and development-only backend/frontend startup/proxy checks. Existing services on ports 3000/5173 were preserved; temporary external configuration used 3100/5174 for the smoke check. Automatic MongoDB collection/index creation was disabled; no mutation requests were sent. At the historical 02B checkpoint, the connector loaded dotenv at import and required ATLASDB (superseded by 03B below); it returned Mongoose and rethrew failures; caught values are narrowed without unchecked casts. No dependencies, compiler configuration, environment files, models or API contracts changed.

Proposed current-code Render configuration: root `backend`, build `npm ci && npm run build` with development dependencies available for compilation, start `npm start`, appropriate Node runtime and `PORT` supplied by hosting, `NODE_ENV=production`, `MONGODB_DATABASE_NAME=unicon`, private `MONGODB_URI` and an independent `JWT_SECRET` of at least 32 bytes, health path `/api/health`. No Render configuration file or verified live backend link exists in the inspected tree. Production origin/proxy topology and database readiness require deployment acceptance before final release.

03B verification: backend typecheck/build and all 95 database-free tests pass; frontend production build passes with its existing large-chunk warning. Development-only npm start plus root/health/401/404 and frontend/Vite proxy smoke pass on ports 3100/5174, with automatic collection/index creation disabled and no mutation requests. No browser visual review, production access or deployment was performed. Existing local services were left untouched. npm run dev and one nodemon source-watch rebuild/restart also pass against development with the same no-write safeguards.

## TypeScript transition (Sessions 02A-02E)

This section records historical migration checkpoints. Their preserved legacy environment/export behavior was intentionally replaced by the current 03B configuration/factory contract above.

TypeScript 5.9.3, strict checking, ES2022 target and Node16 module/resolution settings retain CommonJS output because package type remains commonjs. import-equals/export-equals preserve direct require/module.exports behavior. The temporary allowJs/checkJs false setup used during migration has been removed: allowJs is now false. Since Session 04A, compiler inputs are src/**/*.ts with rootDir src; the earlier server.ts/config/**/*.ts/app/**/*.ts inputs are historical. No application JavaScript sources remain. Tests remain JavaScript outside the compiler input. skipLibCheck skips dependency declaration checking, not migrated TS source checks. Tests and node_modules are excluded from emit; dist must not be a nodemon watch source. Reuse existing nodemon; no TS runtime loader was added.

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

P1 application migration is complete; frontend migration and test-source typing are separate work. P2 configuration/database-target integration is now implemented in 03A-03B; operational readiness/shutdown remain separate. No dependencies, scripts, Node runtime, schemas, auth/User modules, actual environment files or frontend configuration changed in 02E.

## Planned Part 2 changes

Backend application TypeScript/CommonJS, validated startup configuration, extracted feature modules, strict auth/User/Event request validation, current-account JWT policies, owner-only/no-delete Event rules, explicit DTOs and P4 lint/format/guarded tests/CI are implemented. Planned P5 identity/OTP/Resend/rate limits/sessions, P6 profiles/onboarding, P7 frontend foundations/auth and later Event/social functionality are detailed in the current Architecture/Plan. Passwords/bcrypt stay only until reviewed P5 backend cutover; no runtime/dependency changes occur in documentation Session 06.

## Session 04A - Backend source root

All twelve application TypeScript files move unchanged into `src/`: `server.ts`, `config/` and `app/`. TypeScript uses `rootDir: "src"`, emits to the existing `dist/`, and nodemon watches `src/` for TypeScript changes. CommonJS, startup factories, configuration/database guards, API behavior and model schemas are unchanged. Feature-module extraction has not started. Dependencies, lockfiles, test sources, frontend sources and environment files are unchanged.

Verification: backend typecheck, build from an absent dist and all 95 database-free tests pass; frontend production build passes with its existing MapLibre chunk-size warning. All eleven emitted runtime JS files are byte-identical to the previous local build; all twelve moved TS files are byte-identical to their originals. Output contains no tests, environment files or extra src directory. Existing startup/import tests pass, and npm run dev completes initial build/start plus one source-watch rebuild/restart outside the filesystem sandbox with synthetic configuration and mocked MongoDB/HTTP. No real database, live HTTP/proxy or browser smoke check was performed in 04A. The previous dist is preserved outside the repository.

## Session 04B - Legacy authentication module

Password authentication now lives in `src/modules/auth/` as routes, controller and service. The root API router mounts the auth router at `/auth` and constructs `createAuthenticate({ JWT_SECRET })` for protected User/Event routes; require-admin is stateless middleware. The auth router constructs `createAuthController(createAuthService(config))`. No global configuration, repository, DI container, service interface or extra dependency is introduced. The User model and unvalidated request auth context remain in `src/app/`. The former src/app/controllers/auth.ts is removed; compiled imports use dist/modules/auth/ and dist/middleware/.

This iteration preserves the password API, response serialization/status/messages, non-admin registration, active-email lookup, bcrypt behavior, HS256/20-minute JWT, middleware order and legacy logging/error behavior. Signed string/incomplete claims, truthy admin claims, stale account privileges, raw error/log disclosures and missing runtime request validation remain known issues for separate P3 fixes. OTP, refresh sessions, DTOs and User/Event extraction are not implemented.

Verification: backend typecheck, build from an absent dist and all 102 database-free tests pass. Seven added cases cover controller delegation/response/error behavior, service signing isolation and no JWT issuance after failed persistence, and successful mounted public login/register routes. All sixteen existing auth cases also pass against the pre-extraction HEAD controller through a temporary external export adapter. Existing isolated startup/import tests pass without real .env, database or HTTP listener. Clean output contains exactly fifteen runtime JS files, with no stale auth controller, tests or environment files. Frontend production build passes with its existing MapLibre chunk warning. No real database, live HTTP/proxy, browser or nodemon-watch check was performed in 04B. Dependencies, scripts, compiler options, environment files, models and frontend sources are unchanged.

## Session 04C - User module extraction

`src/modules/users/` now owns users.model.ts, users.service.ts, users.controller.ts and users.routes.ts. The root router mounts `createUsersRouter(validateToken)` at `/users`; each recognized route keeps authentication before its handler, and listing also keeps require-admin. The route factory constructs the controller with the stateless service. Unknown paths/methods still fall through without a new router-wide auth gate. Services accept actor IDs and input without Express objects; the controller retains the legacy req.auth narrowing, response messages/envelopes and listing-error logging.

The model moves with only its @file header changed; model name Users, collection users, schema/indexes, hooks, virtuals and bcrypt behavior remain unchanged. Auth imports this model from the Users module; Users does not import Auth. No account-facts helper or new abstraction is added without a consumer. Legacy account-status behavior, unknown actor IDs, self-update allowlist, partial PATCH/PUT, separate password/profile writes, raw errors and status-only soft deletion are preserved. Validation, account checks, atomic updates, DTOs and Event extraction remain separate work.

Verification: backend typecheck, build from an absent dist and all 112 database-free tests pass. Ten new cases cover controller/service boundaries and mounted self-profile read/PATCH/PUT/delete; existing middleware tests retain guest/admin coverage. The eighteen existing User regressions also pass against the pre-extraction HEAD controller through a temporary external adapter. Model source matches HEAD except its filename header; clean output contains exactly seventeen runtime JS files with no old User model/controller, tests or environment files. Existing isolated startup/import checks pass; frontend build passes with the existing MapLibre warning. No real database, live HTTP/proxy, browser or nodemon-watch check was performed. Dependencies, scripts, compiler options, environment files and frontend sources are unchanged.

## Session 04D - Event and audit module extraction

`src/modules/events/` owns events.model.ts, events.service.ts, events.controller.ts and events.routes.ts; `src/modules/event-history/` owns the audit model and append/read service. The root API router mounts createEventsRouter(validateToken) at /events, preserving public reads and route-specific token/admin gates. History remains a nested Event endpoint without its own controller/router. The former app/controllers/events.ts and app/models Event files are removed. app/ now contains the root router and auth types.

Services use Mongoose directly and receive inputs/actor context without HTTP objects. The controller converts signed string payloads to empty actor context; optional id/admin values remain unknown. The Event service accesses absent context at the legacy operation stage, so missing mutations still return 404 before actor access. Update outcomes (updated/not-found/forbidden) are typed internal results mapped by the controller to the existing 200/404/403 responses. Database/audit failures are still forwarded unchanged. History service maps explicit eventId/actorId/action to legacy eventId/userId/action fields and never calls Event commands.

This structural step preserves model/collection names, schemas/references/indexes/timestamps/serialization, public full-document reads, missing-detail TypeError/500, owner-or-admin update, broad body assignment, physical admin deletion, admin-only history and separate Event/history writes. These known defects remain for scoped P3/P8 fixes. No transactions, lifecycle fields, DTOs, validation, authorization hardening or dependencies are added.

Verification: backend typecheck, build from an absent dist and all 126 database-free tests pass; frontend build passes with its existing MapLibre chunk warning. Fourteen new cases cover HTTP/service/audit boundaries and mounted Event update/delete paths. All eighteen prior Event cases also pass against the pre-extraction HEAD controller through a temporary external adapter. Both model sources differ only in their filename headers; clean output contains exactly twenty runtime JS files with no stale layer models/controllers, tests or environment copies. Existing isolated app/startup checks pass. No real database, live HTTP/proxy, browser or nodemon-watch check was performed. Scripts, compiler settings, configuration, middleware, auth/User modules, dependencies and frontend sources are unchanged.

## Session 04E - Safe errors and request logging

Application errors select status/message from a fixed catalog in src/shared/errors.ts. The final handler ignores arbitrary error.status/statusCode/message/name/code fields. Actual Mongoose ValidationError/CastError instances map to safe 400; actual MongoServerError code 11000 maps to a neutral 409; unknown failures map to 500 Internal server error. Known auth/User errors retain their existing status/message. HTTP controllers preserve actual Error instances for central classification and wrap non-Error rejections, including null and Express control strings, as INTERNAL_ERROR. The registration controller no longer mutates driver errors.

A parser-only error boundary sits immediately after express.json/urlencoded and before routes. It converts known parser categories into catalog errors: malformed JSON 400, oversized body/too many form parameters 413, unsupported encoding/charset 415, interrupted/invalid-length body 400. Matching metadata supplied by a later route is not treated as parser provenance. Existing parser options/limits and request validation policy are unchanged. Unknown parser failures are safe 500.

The response envelope remains { success: false, message }; internal errorCode stays in server logs. Each request gets a server-generated crypto.randomUUID in X-Request-ID, ignoring client-provided IDs. Context/logging run before CORS/parsers/routes. One JSON console.info record contains event, requestId, allowlisted method, statusCode, completed/aborted outcome, monotonic hrtime.bigint durationMs and optional controlled errorCode. Raw URL/query, headers, body, account IDs/email, titles, credentials, raw errors and stacks are omitted. Morgan middleware and per-controller logs are removed; dependencies, including morgan/http-errors, remain for P4 cleanup.

Finish/close/aborted listeners share one completion guard and are removed after logging. Aborts before headers log statusCode null; partial responses retain the committed status plus an error code. If headers are already sent or the response/request is destroyed/aborted, the handler closes without another JSON write or delegation to Express's default stack logger. An error arriving after finish cannot amend the already emitted record and does not produce a second request log.

Verification: backend typecheck, build from an absent dist and all 142 database-free tests pass; frontend build passes with the existing MapLibre warning. Sixteen new cases cover the real Express/parser pipeline over in-memory HTTP streams, genuine versus forged library errors, request-ID correlation, sentinel redaction, controller-log removal, monotonic timing, finish/close/abort deduplication and headersSent behavior. Existing error/logging regressions are updated for intentional changes. Clean output has twenty-four runtime files without test/env copies. No network listener, real database, live proxy/browser or nodemon-watch check was used. Models, routes, access decisions, DTOs, Event lifecycle, startup/configuration, dependencies and frontend sources are unchanged. Missing Event details and some invalid input types still return a sanitized 500; validation, authorization and audit-consistency fixes remain later work.

## Session 04F - Password-auth request validation

Both POST /api/auth/login and /api/auth/register now run validateRequest(schema) before the controller. The reusable middleware parses { body, params, query } from raw request sources into explicit ValidatedLocals<ParsedRequest>; it never rewrites req.body/params/query. Controllers read only res.locals.validated, and a missing validation result is INTERNAL_ERROR rather than a fallback to raw input. Service input types derive from schema outputs through type-only imports; existing service credential checks, forced non-admin registration, active-email lookup, hashing and JWT issuance remain unchanged.

Registration accepts email/password and optional string firstName/lastName. Email is trimmed/lowercased and checked with Zod email syntax, with no institutional/domain restriction or dot/plus rewriting. Password is a string of at least six JavaScript characters, preserving its exact contents. Login requires a nonempty string password without imposing registration length policy; optional name strings from the current frontend are accepted and removed from sign-in input. No mandatory names/onboarding fields or new name-length limits are introduced.

Both endpoints reject unknown body keys (including admin/status/hash/identifiers), nonempty query/params and invalid input types. Zod failures return 400 { success: false, message: 'Invalid request data' } with controlled INVALID_INPUT logging; no raw issues, input values or causes are retained on the application error. Existing parser-level failures still use 04E safe messages/codes. Missing credentials now fail at HTTP validation with this generic 400; CREDENTIALS_REQUIRED remains a defensive service error for direct callers. Existing success envelopes/statuses are preserved.

Verification: backend typecheck, build from an absent dist and all 155 database-free tests pass; frontend build passes with the existing MapLibre warning. Thirteen added cases cover schema type/length/allowlist boundaries, parsed locals and raw getters, missing-middleware failure, retained service non-admin enforcement and real in-memory HTTP rejection/compatibility paths. Invalid bodies/queries cause no User lookup/save calls; current frontend payloads succeed, normalized email reaches lookup/storage, and password bytes/hashing remain intact. Sensitive validation sentinels are absent from responses/logs and error metadata. Existing auth/controller/router/error regressions are updated for the reviewed changes. Clean output contains twenty-six runtime files, no test/env copies. No database, network listener, live proxy/browser or watch check was used. JWT claims/account policies, User/Event requests, DTOs, schemas, lifecycle, config, scripts, dependencies/lockfiles and frontend sources are unchanged.

## Session 04G - User request validation

Existing User list, self-read, self-update and soft-delete routes now reuse validateRequest after their existing token/admin gates. One shared bodyless schema accepts an absent body or strict empty object; another strict schema allows only optional firstName, lastName, email and password for both PATCH and legacy-partial PUT. All User routes reject nonempty params/query. Email is trimmed/lowercased and syntax-checked; password is at least six characters without trimming/coercion; names remain optional strings without new length rules.

The update controller reads only typed res.locals.validated and treats missing validation as INTERNAL_ERROR. Its service input derives from the schema output while the service retains its explicit firstName/lastName/email allowlist, forced actor ownership and existing password handling. Empty profile updates, partial PUT, email mutation, soft deletion, suspended-account behavior and the non-atomic password-save/profile-update sequence remain unchanged. JWT claims/current-account checks, DTO filtering and Event behavior are not introduced.

Verification: backend typecheck, build from an absent output directory and all 165 database-free tests pass; frontend build passes with the existing MapLibre warning. Ten added cases cover bodyless and update schemas, raw-body isolation, missing middleware, access-before-validation ordering, persistence short-circuiting, safe logs, normalized email and exact password hashing. Clean output contains twenty-seven runtime files without tests/env. No database, network listener, live proxy/browser or watch check was used. Sessions 04H-04K retain Event validation, claims/current-account and authorization policies, Event behavior fixes, and DTO/public-authenticated API boundaries respectively.

## Session 04H - Event request validation

All Event routes now reuse validateRequest. Public list/detail requests and protected delete/history requests accept only an absent or strict empty body and reject nonempty query data. Routes with an Event identifier require an exact 24-character hexadecimal ObjectId string. Authentication/admin gates retain their existing order before validation on protected routes.

Create and update share strict field rules for title, description, optional location, ISO datetime with explicit offset, bounded numeric latitude/longitude and the existing status enum. Create requires title, description, date and coordinates; PATCH remains partial and permits the legacy empty operation. Unknown and internal fields, including createdBy and timestamps, are rejected. Controllers read only typed parsed locals, while the service independently allowlists writable fields and always derives ownership from the actor context.

Verification: backend typecheck/build and all 176 database-free tests pass; frontend build passes with the existing MapLibre warning. Eleven added cases cover schema/source/ID/boundary/frontend-payload behavior, parsed-only controller flow, fail-closed wiring, persistence short-circuiting and the service allowlist. Generated output contains twenty-eight runtime files. No database, network listener, live proxy/browser or watch check was used. Claims/account policies, missing-detail behavior, owner/admin policy, physical deletion, non-atomic history and response DTO privacy remain for Sessions 04I-04K.

## Session 04I - JWT claims and current-account authorization

Protected routes verify HS256 signature/expiry and validate id (24-hex), email syntax, boolean admin and finite integer iat/exp with exp > iat, without coercion. Unknown extra JWT claims are stripped from parsed context; jsonwebtoken still enforces nbf when present. Correct tokens issued by current login/register remain compatible. String/incomplete/wrong-type payloads fail with safe 401 INVALID_TOKEN before account lookup.

Verified token snapshots live in req.auth. Authentication receives the narrow Users getAccountFacts function, loads facts once by account ID using the inclusive MongoDB projection `{ _id: 1, email: 1, status: 1, admin: 1 }` and lean(), then applies pure shared policies to construct req.actor. Password hash, qrToken and unrelated profile fields are not loaded. Lean prevents Mongoose hydration from defaulting missing states/roles or casting stored truthy role values. Missing/deleted accounts return 401 ACCOUNT_UNAVAILABLE; suspended/unknown states or non-boolean stored admin return 403 ACCOUNT_INACTIVE. Existing error envelopes stay unchanged. Lookup errors propagate to centralized classification outside the JWT catch.

Authorization and feature operations use only current actor ID/admin/email; claims.admin/email never supply current account data or permissions. Admin grants/revocations apply with the same JWT on subsequent requests; email changes do not invalidate the stable account ID. The admin middleware reuses req.actor without a second account-facts query. Profile reads and password updates may still perform their own necessary document reads. Controllers fail with INTERNAL_ERROR if actor context is missing. Event update uses the reusable owner-or-admin policy with a strict boolean role; owner-only editing and removal of physical deletion remain 04J.

Verification: typecheck, backend build, an isolated clean-output build (30 runtime files matching dist), all 190 database-free tests and frontend build pass. The existing MapLibre chunk warning remains. Fourteen new cases cover NumericDate validation, invalid-token short-circuiting, account projection/lean, lookup error classification, changing roles/email, inactive route denials, Event policies and safe HTTP logs. Import/startup isolation tests pass with synthetic configuration and mocked DB/listener effects. No real database, network listener, browser/proxy or watch check was used. Current account facts are a request-time snapshot; concurrent role/state changes during an operation are not made atomic. Refresh/server sessions, revocation/logout, OTP, DTO/privacy, Event lifecycle/audit fixes and legacy non-atomic password/profile writes remain separate work.

## Session 04J - Owner-only Event editing and cancellation

Event updates require a valid matching owner ID. Admin privileges never override ownership; missing/malformed owners deny edits before save/audit. Missing Event detail/update requests use catalog EVENT_NOT_FOUND (404), forbidden updates use EVENT_FORBIDDEN (403), and malformed IDs still fail request validation (400). Existing response envelopes are preserved through the central handler and controlled log codes.

Event DELETE routing/controller/service operations and frontend deletion button/handler/API helper are removed. DELETE requests fall through to safe ROUTE_NOT_FOUND 404 for all callers with no persistence. The Mongoose enum and Zod schema now accept only published/cancelled; TypeScript status types derive from these schemas. The frontend form/CSS use the same two statuses and Edit is shown only for a matching owner. Cancellation uses the existing PATCH flow, preserves the Event ID/owner/details and previous history, and appends the existing Event updated audit action.

No old Event records will be imported: no legacy deleted-status support, migration/backfill or compatibility layer is added. No existing MongoDB records are modified. User account deleted state is independent and remains supported. Full lifecycle and detailed/atomic audit remain P8; admin-only history access, unfiltered public reads and full serialized responses remain pending separate work, including 04K DTO/API boundaries.

Verification: all 191 database-free tests, backend typecheck/build, isolated clean-output comparison (30 runtime files), frontend build and Event form/card SSR checks pass. Four obsolete deletion regressions are removed and five ownership/cancellation/HTTP regressions added; existing tests now assert owner-only access, two-status validation and controlled 404/403. SSR checks render actual Event form/card components with listeners disabled and do not establish browser interaction or responsive layout correctness. The existing MapLibre bundle warning remains. No real database or data migration, live HTTP/proxy/browser/watch check was performed.

## Session 04K - DTOs and public/authenticated Event boundary

The feature DTOs documented above now cover every existing entity success response. Auth reuses the Users self mapper; no duplicate AuthUserDTO or generic mapper infrastructure exists. Controllers map service documents explicitly; services retain commands, ownership checks and the persistence model. Public/authenticated Event routers are composed once from the Event module and mounted separately. Frontend uses authenticated Event DTOs with id/canEdit; save/refetch flows no longer depend on _id or author identity. Private cache middleware covers login/register, User and authenticated Event routes.

Verification: all 214 database-free tests, backend typecheck/normal build, isolated clean-output comparison (34 runtime files), frontend build and synthetic DTO-driven SSR checks pass. Twenty-three added tests cover five mapper contracts, exact JSON and cache headers for all 14 corresponding endpoints, guest/inactive denial, no public aliases and foreign-admin canEdit false. Extra synthetic sensitive fields and throwing toJSON/toObject functions test that full-document serialization is not used. Existing request/error/ownership/startup regressions remain green. SSR checks exercise id-only Event rendering, server canEdit true/false and the two-status form with synthetic initial state and HTTP/WebSocket listeners disabled. No real database, live network listener, data migration, browser/responsive or watch check was used; the existing MapLibre warning remains.

The full scoped P3 acceptance review is in Implementation Plan. It does not establish production readiness, complete visibility/privacy, DB transaction correctness or browser end-to-end behavior. Existing admin-only history, generic audit actions/non-atomic Event-history writes and password/profile writes remain known limits; sessions/OTP stay P5 and lifecycle/history redesign P8. No dependency, compiler/runtime or database-schema change is part of 04K, and no commit/push/P4 continuation is automatic.

## Session 05B.1 - Guarded integration infrastructure

Database-free `npm test` still builds first and uses node:test. scripts/test-unit.cjs explicitly selects only top-level test/*.test.js, excluding integration tests/helpers. The preload rejects real Mongoose/default-instance connections and raw TCP/TLS connections in these test processes; existing mocks remain usable. Startup child tests continue to stub their own external effects. The runner passes a small OS environment allowlist, not application/database variables or NODE_OPTIONS. 05B.1 established 218 database-free tests: the previous 214 plus four guard/pre-connect/network cases; 05B.2 adds one CLI case for a current total of 219. No Docker installation or daemon is needed for this command.

Integration prerequisites: the retained Node/npm versions, a running local Unix-socket Docker daemon, and the official image installed explicitly. Windows Docker endpoints and remote Docker daemons are not supported by this initial harness. Run from backend/:

```sh
docker pull mongo:8.0.17@sha256:9814652e33f0cf8b9fddea8b46dfc9d8e19b130dcfdd7b510ca58bb0d40c8b71
npm run test:integration
```

The runner uses --pull=never and creates exactly one container/replica set per run. It has a random runId/name/label, a dynamically assigned 127.0.0.1 host port and tmpfs at /data/db (1 GiB) and /data/configdb (32 MiB), without volumes or bind mounts. Container memory is limited to 1 GiB and WiredTiger cache to 256 MiB. The tmpfs size leaves room for MongoDB's index-build free-space requirement. Image version and multi-platform digest are pinned; neither production MongoDB nor runtime dependencies are changed. Only the run-owned container is removed, not the installed image or unrelated containers.

test/support/docker.cjs checks container ID/name/run label/image ID, running state, actual Docker port mapping, loopback binding, tmpfs/no persistent mounts and replica-set command before a connection. The URI is generated only from that verified descriptor, with directConnection=true for the container's single published endpoint. See [MongoDB Docker replica-set connection guidance](https://www.mongodb.com/docs/drivers/node/current/connect/connection-targets/). No arbitrary URI, .env, Atlas, MONGODB_URI or MONGODB_DATABASE_NAME fallback exists. Production parseEnvironment and its fixed database mapping are unchanged; only this test helper accepts names of the exact form unicon_it_<16-hex-runId>_<12-hex-testId>.

Every standalone integration test file uses node:test's default process isolation. Call useTestDatabase() once at file scope in a file containing one standalone scenario: its before/after hooks own a fresh default Mongoose connection, database and createApplication instance. Do not add concurrent database-switching tests in the same process. Each scenario creates all of its fixtures independently. Cleanup rechecks the live container, exact database name and an ownership marker before dropping only that test database, then disconnects. Failed partial setup also disconnects its own connection; container removal disposes of any residual temporary data. Applications/models are not refactored to connection factories.

The infrastructure isolation scenario deliberately starts two separate node:test worker processes with identical synthetic email/qrToken values and initialized unique indexes. Both create their own fixtures; a duplicate within each database is rejected. A change in one context does not affect the other; after the first context drops its database, the second still reads its unchanged fixtures. This is infrastructure evidence, not expanded legacy password-auth coverage. Persistence/transaction/HTTP smoke scenarios remain 05B.2.

Timeouts: Docker commands 5 seconds, individual readiness probes 3 seconds and readiness deadline 40 seconds; connection/server selection/socket inactivity 3 seconds; setup/cleanup hooks 20 seconds; IPC responses 10 seconds; the isolation scenario 60 seconds and whole test subprocess group 90 seconds. Container removal has a 10-second command timeout. These are bounded phases, not one shared 90-second wall-clock budget. Test failures and missing image/daemon/target are failures, never successful skips. The runner kills its isolated child process group and removes its own container in finally, and handles SIGINT/SIGTERM. SIGKILL, host failure or an unavailable Docker daemon cannot guarantee cleanup; any surviving container is identifiable by its printed name/run label and contains temporary synthetic data only. Never use broad Docker prune or clear a shared database as cleanup.

05B.1 verification: backend lint/format/typecheck/build and all 218 database-free cases pass; the Docker isolation run passes. Temporary failure probes confirm that a failed test's after hook drops its database and disconnects, runner failure removes its container, and SIGTERM removes the interrupted container. No integration containers remain. Frontend lint/format/build pass with the existing MapLibre warning. No application HTTP listener/browser, Atlas, production data, real email, transaction or 05B.2 HTTP smoke was used. No dependencies or lockfiles changed. Formatting scope now additionally lists all new 05B.1 JS/CJS files explicitly in both package scripts; existing source/tests remain unformatted.

## Session 05B.2 - Minimal integration smoke suite

The suite now contains four standalone integration scenarios: the existing two-context isolation check plus persistence.test.cjs, transactions.test.cjs and http-dto.test.cjs. Every scenario uses a separate process/database with its own setup/cleanup hooks and synthetic fixtures; the full suite shares only the one run-owned container/replica set. No new test framework or dependency is installed. Production sources, Mongoose models and password authentication are unchanged.

Persistence saves a synthetic Event through Mongoose, then queries a fresh document and verifies persisted identity, ownership, content, date and timestamps. Transactions use a dedicated test-only collection/session: committed data is visible outside the transaction; a synthetic callback error rolls back both an insert and an update, preserving the earlier committed record. The session is closed in finally. This demonstrates replica-set transaction capability, not atomic Event/history commands; existing non-atomic application operations remain unchanged. The transaction API reference is [MongoDB driver transactions](https://www.mongodb.com/docs/drivers/node/current/crud/transactions/).

HTTP smoke seeds its own synthetic Event, starts createApplication on a dynamic 127.0.0.1 port and uses native fetch. Public detail returns exact DTO JSON with string id/ISO date and no owner/internal fields; the authenticated detail route rejects a guest with 401 and private, no-store. Requests have 3-second abort signals; a test after hook closes the HTTP server/connections with a 5-second timeout. Each new standalone test has a 15-second timeout. This is a narrow API read smoke, not browser coverage, full visibility policy, password authentication or Event lifecycle/audit acceptance.

```sh
npm run test:integration
npm run test:integration -- persistence.test.cjs
npm run test:integration -- transactions.test.cjs
npm run test:integration -- http-dto.test.cjs
npm run test:integration -- --reverse
```

Only existing unique test basenames are accepted as selectors; paths, extra Node options and duplicate names are rejected before Docker starts. --reverse must be the first option; it runs the selected files sequentially in reverse order in separate node:test invocations, still on one shared container and within one total 90-second test budget. Separate invocations are necessary because the native CLI sorts file lists itself. The default run retains concurrent process isolation. No URI/environment or database-guard overrides are added. An additional database-free CLI test verifies unsafe selections and unavailable Docker fail without fallback or a successful skip (219 database-free tests total).

Formatting lists explicitly include the three new test files. No whole-tree formatting, new dependencies or lockfile changes; all previous 05B.1 container/target/database cleanup guards and documented SIGKILL/daemon limitations remain. CI and real GitHub Actions evidence remain 05C.

05B.2 verification: backend lint/format/typecheck/clean build and all 219 database-free tests pass. All four integration scenarios pass together on a fresh container, the three new scenarios pass individually, and all four pass sequentially in actual reverse order on one shared container. A subsequent default run on another fresh container also passes. Frontend lint/format/build pass with the existing MapLibre warning. Local application HTTP reads are now exercised; no browser, Vite proxy/watch, Atlas/production, real email or application transaction/audit acceptance is claimed. No integration containers remain; no commit/push or 05C continuation.

## Session 05C - Continuous integration

The root workflow has three jobs on ubuntu-24.04, each with a 10-minute timeout. Backend performs npm ci, lint, explicit format check (now including the workflow YAML), strict typecheck and npm test, whose pretest performs a clean build. Frontend independently installs/checks/builds its existing JavaScript app. Integration waits for backend, independently installs, pulls the image pinned in test/support/docker.cjs (3-minute pull-step limit) and runs the existing guarded four-scenario suite. No separate Mongo service or model/config rewrite is introduced. Every job verifies tracked files/index are unchanged after install/check/build. This checks clean-install reproducibility, not byte-identical builds across platforms.

actions/checkout v6.1.0 and actions/setup-node v7.1.0 are pinned to verified full commit SHAs, with persist-credentials: false, contents: read and app-specific npm lockfile/cache paths. setup-node selects application Node 22.19.0 from root .nvmrc; each job checks npm 10.9.3. The actions' own Node runtime is internal to GitHub Actions and does not upgrade the application runtime. Pushes to main/chore/project-setup and all pull requests trigger checks without path-based exclusions; newer runs for the same ref cancel older ones. No pull_request_target, application secrets, production database, real email or deployment.

Owner setup: the workflow file is delivered through a separately authorized commit/push; it does not need to be created in GitHub's UI. Actions must be enabled and official GitHub-created actions permitted in Settings -> Actions -> General. Read-only workflow permissions are sufficient; application secrets are not required. Repository-policy inspection returned 403 with the available credentials, which does not establish that Actions are disabled; a repository owner/admin may need to check those settings if the run is blocked. Branch protection is not changed by this session.

Local evidence: official action tags/manifests/SHAs checked, checksum-verified temporary actionlint 1.7.12 accepts the workflow, clean npm ci/lint/format/typecheck/219 database-free tests/builds and all four Docker integration scenarios pass. Hash snapshots of all tracked files plus the new workflow/.nvmrc remain unchanged through installation/checks/builds. Existing ESLint support and MapLibre size warnings remain. No dependencies/lockfiles, production sources or runtime versions are changed. This was the historical local-review checkpoint. Session 06 records successful remote acceptance for the exact P4 commit and all three jobs above; P4 is closed. See [Actions runs](https://github.com/jjbacnis/UniCon/actions).

## 06C.1 — implemented internal OTP challenge lifecycle

The unmounted factory in modules/auth/otp-challenge.service.ts receives explicit keys/policies/connection/Institution lookup/rate-limit service. Import/construction performs no I/O. Explicit ensureOtpIndexes is reserved for authorized infrastructure setup and guarded isolated tests; ready verifies required indexes before operations. [OTP lifecycle contract](../docs/OTP_CHALLENGES.md) documents APIs, crypto encoding, outcomes, cleanup and caller obligations. Existing User model/password routes are unchanged.

Tests: 302/302 database-free and 40/40 Docker replica-set scenarios pass. New evidence covers deterministic vectors/rejection sampling/key retention, real-index races, single-use consumption, fifth failure, resend, replacement, same-key rolling guards, no failed-budget spending on missing keys, and business-write rollback in service-owned/caller-owned transactions. No email delivery, endpoints, User/Session creation or credentials issuance is present. No new environment variables, dependencies, lockfiles or CI changes. 06C.2 must add durable delivery attempts and complete sending budgets before any mail is sent; later phases integrate identity/session creation and cutover.

## 06C.2 — implemented internal transactional email

shared/email provides small Fake/native-fetch Resend adapters, a common inline-CSS layout and HTML/plain-text OTP/New Sign-in/Security Alert variants, durable reservation/outcome records and a future Security-event writer. modules/auth/otp-email.service.ts composes request/resend budgets, challenge mutation and ledger writes transactionally; calls the provider only after confirmed commit. Services are unmounted; existing User/password behavior remains active. No queue, worker, SDK or rendering dependency was introduced.

[EMAIL_DELIVERY.md](../docs/EMAIL_DELIVERY.md) documents API ownership, exact budgets, per-provider-attempt GCRA, safe outcomes, idempotency, retention, non-reclamation after crash and sender setup. New startup settings: EMAIL_LOGO_URL (controlled HTTPS versioned PNG; required in production) and EMAIL_HTTP_REQUESTS_PER_SECOND (default 2, range 1–100; burst one). Existing private .env files are preserved; update them privately from .env.example as needed. Publish src/shared/email/assets/unicon-logo-v1.png separately before activation; the illustrative URL hosts no asset. Production forbids Fake; tests/CI/load must use Fake, with mocked-fetch adapter unit tests only.

Run npm run email:preview to build/export synthetic HTML at 320/375/600px, image-disabled variants and plain text into a fresh temporary directory; it reads no environment and connects to no database/provider. Previews copy the PNG alongside HTML and use relative image paths; production messages use EMAIL_LOGO_URL. No browser was connected in this session, so interactive visual review remains pending. Controlled real-client deliverability/tracking/DNS/quota checks are separate activation gates, never automated real emails. Backend 311 database-free and 51 isolated integration scenarios pass, including concurrency/rollback/unknown-commit regressions. No HTTP routes or User/Session creation were added.

06C.2 review update: owner approved the overall design. Refreshed npm run email:preview output contains index.html, explicit image-disabled labels, a local PNG and iframe width previews. User-facing brand is Unicon, security timestamps are human-readable UTC and desktop OTP tracking increases without changing mobile fallback/copyability. OTP validity follows immutable original challenge timestamps. Fake capture defaults to 100 messages/4 MiB serialized payload, including in-flight capacity; no eviction and explicit clear between controlled synthetic scenarios. Current email operations aggregate limiter groups into one sorted reservation bundle; future callers must do likewise. Template revision is unicon-email-v2; unsupported old attempts fail closed rather than being silently re-rendered. Provider burst remains one until owner review of the documented burst-two/waiting proposal. [CI 49193114883](https://github.com/jjbacnis/UniCon/actions/runs/49193114883) passed all three jobs for c64042c (311 unit / 51 integration); follow-up changes are not pushed or covered by that CI run. See EMAIL_DELIVERY.md for details.

## 06D.1 — implemented internal Session creation

modules/sessions provides explicit Session schema/index setup, strict input/account/scope policies, initial canonical hardened-C body/commitment and a private post-commit signer. users/users.session-fence.ts supplies the guarded User → Session serialization protocol. Only hidden sessionMutationVersion is added to the existing User schema; missing P5 identity/onboarding facts safely deny Session creation. No User registration/migration, password removal, qrToken change, new endpoint or real provisioning is performed.

[SESSION_CREATION.md](../docs/SESSION_CREATION.md) defines create/withCreation APIs, caller-owned future registration callback, same-snapshot first-registration proof, hard-limit races, consistent time/lock order and post-commit failure semantics. ready verifies explicit indexes, never provisions. No TTL is installed; retained expired/revoked rows do not consume active capacity. Only the winning confirmed generation-zero candidate is signed. Unresolved commit/rollback never yields a credential; post-commit key/deadline failure retains the counted slot and provides no recovery/eviction shortcut. Existing validated refresh keys/audience/policies are injected; no new .env settings, runtime dependencies or global environment reads are introduced. Full JWT/rotation/revocation/OTP integration remains subsequent scope.

06D.1 verification: backend 326/326 database-free tests, 69/69 guarded replica-set scenarios and lint/format/typecheck/build pass; frontend lint/format/build passes with the existing Vite bundle advisory. No new remote CI result is claimed. Session tests include real index readiness, hard-limit races, caller-owned mutation rollback, registration proof and no-MAC-on-ambiguous-commit/key/deadline failures.

## 06D.2 — implemented internal Access JWT and current authorization

modules/auth/access-token.ts implements exact HS256 P5 claims, maximum 900-second validity, exact issuer/audience, future-iat and signature/shape/time classifications. modules/sessions/sessions.auth-facts.ts and users/users.auth-facts.ts read only authorization projections (no refresh/password/profile payloads), using MongoDB time. session-authenticate/session-scope middleware publish separate req.accessAuth/req.authSession plus current req.actor, enforce scope/epoch/status and touch only lastActiveAt with atomic eligibility/due predicates. They are unmounted; active routes retain legacy authentication.

[ACCESS_AUTHORIZATION.md](../docs/ACCESS_AUTHORIZATION.md) records the error/scope/projection matrix and race boundaries. The full-scope historical onboarding deadline no longer limits schema/count/permissions/JWT/activity; creation defaults and hard-20 serialization remain unchanged. No Cookie/refresh/OTP/Session handler, onboarding completion or frontend change is added. The pure Access issuer must be called only after confirmed business commit by later orchestration, not used as an alternate login/recovery API. Existing validated JWT settings are injected; no .env keys/dependencies are added.

Verification: backend 335/335 database-free tests and 78/78 guarded DB scenarios plus lint/format/typecheck/build pass; frontend lint/format/build passes with its existing Vite chunk warning. Tests cover strict claims/future iat, current account roles/status, old scope/epoch, actual unique indexes and full-history capacity, concurrent due touch/revoke/expiry and unchanged refresh fields. A fixture-only duplicate qrToken was corrected without weakening its index/model. No production/development provisioning, real email, cache, DI/repository infrastructure or new remote CI claim.

## 06E.1 implementation checkpoint

Unmounted hardened-C refresh rotation/reuse containment is implemented. [../docs/REFRESH_ROTATION.md](../docs/REFRESH_ROTATION.md) defines bounded Session state, one-successor transactions, individually timed grace, shared confirmed-commit signing, retained-key migration and accepted limitations. Event persistence is independent of transport readiness; compromise revocation/event commit atomically and mail is best effort afterward. All live routes remain legacy; no refresh/logout/cookie handler, OTP integration or frontend change. No new dependency/collection/environment variable; refresh-specific staged key entries are supported. Local checks: 343 unit and 96 guarded integration passes, backend lint/format/typecheck/build and frontend lint/format/build; existing Vite advisory remains. No real email/provisioning/commit/push.

## 06E.2 Step 1 checkpoint (unmounted)

The [common revocation primitive](../docs/SESSION_REVOCATION.md) joins an already User-fenced caller transaction, reads only narrow owned Session facts and guards the three-field logical revoke at current Mongo time. Existing refresh containment now shares it; no logout/cookie resolver, Bearer revocation command, bulk implementation or public handler is added. Terminal records retain original history and expiry. Steps 2–3 require separate approval; legacy auth, dependencies and private environment stay unchanged.

## 06E.2 Step 2 checkpoint (unmounted)

[LOGOUT.md](../docs/LOGOUT.md) documents credential-proven cleanup logout, isolated HTTP adapter and independent active/suspended/deleted cleanup policy. Body absence cannot be bypassed with unsupported Content-Type, duplicate refresh cookies never choose one value, and required storage/clock/facts/commit failures do not clear cookies. Shared bounded coordinator now lives in shared/database; rate-limit behavior remains intact and logout has no rate/email readiness dependency. No new .env keys/dependencies or active route change. Local checks: 357 unit/126 integration passes and both apps' quality/build checks. Owner reports Step 1 remote CI success for c467010; Step 2 remote acceptance is not claimed. Step 3 still needs approval.

## 06E.2 Step 3 checkpoint (unmounted)

[SESSION_COMMANDS.md](../docs/SESSION_COMMANDS.md) defines self/other/revoke-others commands using the existing Access verifier and shared account/Session/management validators inside User-fenced transactions. Self JWT deadline is guarded at mutation; other/bulk recheck before callback success. Bulk is atomic/sequential with complete checked membership; browser context governs optional self clearing only. No other-command credential read, compromise alert, public route, legacy/frontend or dependency change. Local checks: 363 unit/153 integration and both apps' quality/build checks pass. Owner reports Step 2 remote CI green for 82f846d; no Step 3 remote acceptance is claimed. List/rename (06E.3) has not started.

## 06E.3 — Session list/name foundation (unmounted)

[SESSION_MANAGEMENT.md](../docs/SESSION_MANAGEMENT.md) documents the implemented read-only snapshot list, exact DTOs and User-fenced name-only mutation. GET/PATCH compose with the existing unmounted revocation router in private test harnesses; they use shared current account/Session/JWT authorization and never read refresh cookies or require browser context. The main API remains legacy. Explicit formatting scripts include the new files; dependencies and lockfiles are unchanged. Full local evidence is recorded in the implementation plan, with no new remote CI claim or 06F.1 work.

## 06F.1 — OTP request/resend admission (unmounted)

[OTP_REQUESTS.md](../docs/OTP_REQUESTS.md) documents implemented otp-request.service.ts/otp-request.http.ts: independent trusted-IP admission followed by unchanged OtpEmailService orchestration, strict browser-auth/JSON contracts and exact ChallengeDTO responses. Only private test harnesses mount request/resend; main routes, User model, legacy authentication and frontend remain unchanged. Current provider burst one and all budgets are preserved. No real email, implicit resend/refund, queue/worker or 06F.2 verification/User/Session composition is included.

## 06F.2 Step 1 — Identity preparation and registration fence (unmounted)

[OTP_IDENTITIES.md](../docs/OTP_IDENTITIES.md) documents implemented narrow identity resolution, attempt-bound injected provisioning and the internal Institution registrationMutationVersion fence. SessionService still determines first registration and invokes provisioning after same-snapshot absence; no production insert adapter or second User model exists. Tests use explicit native synthetic P5 fixtures and real unique indexes/transactions. Existing logins read only current Institution identity facts to check existence/exact domain ownership and accept disabled registration without writing its fence. Provisioning draft/readback explicitly require sessionMutationVersion:0; the first User fence persists version one. The current User/password model and main routes remain unchanged; verification composition is separately implemented in Step 2, while issuance extensions and Security dispatch remain later steps.

## 06F.2 Step 2 — Atomic verification composition (unmounted)

[OTP_VERIFICATION.md](../docs/OTP_VERIFICATION.md) documents otp-verification.service.ts: independent verify/IP admission and one existing transaction for proof, identity, Session and optional durable newSignIn event. Rejections commit counters without credentials; Session/event share normalized metadata/Session time and only winning outcome IDs escape retries. The existing refresh gate is unchanged; its internal result has no Access JWT, HTTP adapter, cookie or Security email dispatch. Event-only readiness does not require delivery ledger/provider infrastructure. Legacy routing/User schema/frontend remain unchanged; final Access issuance is Step 3.

## 06F.2 Step 3 — guarded authentication issuance (unmounted)

[OTP_VERIFICATION.md](../docs/OTP_VERIFICATION.md) documents complete internal verification issuance: shared creation implementation, private winning identity/scope/epoch, shared one-shot Access helper and original issuance timer. An optional genuine request-local SecurityEventIntent holder exposes only the confirmed safe event ID before majority/signing/bound failures; no callback or credential recovery exists. No HTTP/cookie/dispatch or new environment key/dependency is added. Ordinary creation and refresh containment/delivery remain intact. Step 2 is accepted with owner-reported all-green CI for 7fdaf0d, run 49712771348. Step 4 has not started.

## 06F.2 Step 4 — verification HTTP and response-gated delivery (unmounted)

[OTP_VERIFICATION.md](../docs/OTP_VERIFICATION.md) defines the verify-code router: existing browser/JSON/schema boundary, exact validated AccessResponse before effective-deadline refresh cookie, no error-cookie mutation or writes to a closed response. A genuine confirmed event intent dispatches once only after verification settles AND response finish/close. A process-shared cap four bounds detached existing EmailService calls; no queue/retry/scanner/cancellation or delivery guarantee. Provider/ledger failure never gates authentication, and refresh compromise semantics stay unchanged. Root routing/User model/legacy authentication/frontend remain unchanged; real model-backed registration/public activation is 06G.1. Step 3 is owner-accepted with all three jobs green for 0c2d46b, run 49733969714. Local Step 4 checks: 413 unit/241 guarded integration tests and both apps' quality/build checks pass (existing Vite advisory). No new settings/dependencies or real email are required.

## 06G.1 Step 1 — unmounted refresh transport

[AUTH_CUTOVER.md](../docs/AUTH_CUTOVER.md) specifies the implemented private refresh router, exact DTO/successor-cookie boundary, error cookie preservation and closed-response behavior. The existing service still owns admission, transaction/classification, issuance and awaited compromise alerts. Composition/parser order and explicit index apply versus read-only readiness are documented future contracts; the index command and final User switch are not implemented. Current startup/routes/legacy auth/frontend remain unchanged; no new environment settings/dependencies are needed.

## 06G.1 Step 2A — guarded structural readiness

[Operator runbook](../docs/OPERATOR_RUNBOOK.md#authindexes--guarded-authentication-storage-preparation) documents the implemented auth:indexes command: offline plan, explicit target-guarded apply, complete read-only preflight, compatible-only additions and final build-aware verification. [AUTH_CUTOVER.md](../docs/AUTH_CUTOVER.md) covers the fixed ten collections, Event/EventHistory names, email alias/legacy qr index handling, incompatible unique/TTL/default-collation rejection and read-only aggregate readiness. No real operator apply is authorized by building/testing. Current startup, User model and legacy routes are unchanged; no new environment variable/dependency is needed. Readiness is implemented but not connected to startup until separately approved 2B.
