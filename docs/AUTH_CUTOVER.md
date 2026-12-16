# P5 authentication storage and cutover preparation

Status: 06G.1 Step 2B implements the coordinated backend cutover: institutional OTP request/resend/verification, Access JWT/current User+Session authorization, hardened-C refresh, cleanup logout and Session management are mounted. The real password-free Users model provisions in the caller-owned transaction; initial timestamps equal authoritative email proof time. Password routes/claims/methods, qrToken model/default/index declaration and bcrypt are removed without database migration or physical index deletion. Startup performs read-only aggregate storage verification before listening, with implicit model/connection DDL disabled. Explicit guarded storage preparation and Institution provisioning remain separate operator actions and have NOT been performed here.

P6 completion/profile APIs, P7 frontend authentication, P13 Sessions UI/in-app notifications and P14 production acceptance remain deferred. The existing frontend builds but its password login flow cannot authenticate against this backend. No temporary UI/bypass or public-production readiness is claimed. Earlier checkpoints below describe historical states; this checkpoint supersedes their unmounted/password descriptions.

## Implemented refresh transport

modules/auth/auth.refresh.http.ts builds POST /refresh beneath a caller-owned mount prefix. It uses existing private/no-store, exact Origin + X-UniCon-Client: web guard, requireAbsentBody, cookieAuthenticationRequestSchema and duplicate-safe readLogoutCredential. Reusing the historically named reader introduces no alternate cookie parser or unrelated logout refactor. The physical absence guard rejects even {} and unsupported-media payloads, duplicate/nonzero Content-Length or transfer framing; empty unsupported-media requests may pass because refresh has no JSON body requirement. Nonempty query/params are rejected.

After transport validation the adapter calls RefreshService.refresh exactly once with the selected raw credential (undefined for absent/duplicate/oversized cookies) and trusted Express req.ip. It does not parse forwarding headers, trust a Bearer token, perform business/target lookup, reserve budgets, retry or refund. The existing service rejects malformed credentials before IP admission, independently reserves IP for syntactically valid candidates, verifies MAC before target lookup, then owns transactional inner spending and classification. Existing expected rejections commit spending; unexpected storage/integrity/time failures roll back inner work while confirmed IP remains spent. Missing/malformed cookie is REFRESH_TOKEN_INVALID, not idempotent logout. Browser/envelope rejection precedes credential classification. A missing trusted IP is an internal unavailable condition.

Success projects exactly success/data(accessToken, expiresIn, scope) and validates accessResponseSchema BEFORE cookie.set. Refresh token/internal state never enter JSON. Existing cookie profiles and the service-returned current effective Session deadline apply: full inactivity slides on successful rotation; onboarding retains its original cap. Every error, including 409 REFRESH_CONFLICT, invalid credential, targeted reuse, quota/store failure, unresolved commit and post-commit issuance failure, leaves cookies untouched. Typed Retry-After is mapped centrally without inventing delays. Closed/destroyed/ended responses receive no credentials. A committed rotation after disconnection still occupies the same Session; no raw-token recovery, reissue, automatic eviction/revoke or repeat service call exists.

No verification dispatch lifecycle is reused. Normal refresh creates no new-sign-in alert; proven reuse keeps the existing atomic revoke+compromise event and service-owned AWAITED best-effort sending callback. Delivery failure cannot undo containment. Provider latency on that existing path is not changed by this adapter. See [REFRESH_ROTATION.md](REFRESH_ROTATION.md), [D12](D12_REFRESH_TOKEN_REVIEW.md) and [OTP_VERIFICATION.md](OTP_VERIFICATION.md).

## Application composition contract — implemented in Step 2B

For the application runtime, only explicit server startup reads environment, validates settings and connects to the guarded configured database. Application imports/factories remain environment/database/side-effect free; building an Express app does not establish readiness or create indexes. No additional secret or configuration variable is introduced by refresh transport.

| Composition surface | Future wiring / sharing |
| --- | --- |
| Connection/environment | One explicitly supplied application connection and validated NODE_ENV, retaining existing database/environment guards |
| Configuration | Startup passes validated authentication settings and JWT_SECRET to composition; each factory receives only its existing narrow requirements, never process.env |
| Rate limits | One shared RateLimitService for OTP/request/verification/refresh/provider reservations and stable policies/pseudonym namespace; preserve persistent binding continuity |
| Email | One selected adapter, Fake for tests and Resend for production. Reuse OtpEmailService.email for verification alerts and refresh compromise sendSecurityEvent; do not create independent budgets, ledgers or dispatch queues |
| OTP/identity | Existing challenge/request/verification primitives and Institution lookup. Final production provisioning must use the reviewed password-free Mongoose User schema in the SAME transaction; synthetic test insertion is not a production adapter |
| Creation/issuance | One SessionService configured with authentication settings; preserve shared creation implementation, private expected epoch/scope and one-shot confirmed issuance. No arbitrary signer/recovery API |
| Bearer authorization | Existing Access verifier/current-state middleware and scope gates; reuse narrow DB facts and never JWT roles/status. Token instances internal to existing factories use the same validated settings without a new abstraction |
| Logout/commands/management | Direct existing bounded transaction coordinator and current validators. Do NOT substitute a RateLimitService.withTransaction wrapper for cleanup/Bearer commands: that wrapper adds limiter readiness unrelated to those operations |
| HTTP | Request/resend/verify/refresh/logout and Session adapters receive their existing narrow services/settings. No controller creates a service per request |
| Dispatch | Verification process-shared cap four/response-gated lifecycle stays separate from existing awaited refresh compromise sending |

src/app/authentication.ts implements this composition with the reviewed real Users model and transactional provisioner; no second User model, fake password or production schema bypass exists.

## Middleware ordering at the coordinated switch

1. Server request context/logger, Helmet and explicit trusted proxy configuration.
2. private/no-store for sensitive paths and allowlisted CORS/preflight before authentication, parsing or business work.
3. Mount P5 auth/Session adapters so their own guards/physical body checks/narrow JSON parsers precede ALL broad parsers. Browser guards belong to OTP/cookie mutations; ordinary Bearer Session commands never gain an Origin requirement.
4. Resource body parsers and existing resource routes with new current Session/User authorization, full-scope/onboarding gates and current DB admin/ownership policies.
5. Central parser/application errors and uniform 404.

Current config/express.ts installs auth JSON/urlencoded and general resource parsers before app/routers. That ordering MUST change at Step 2. In particular a consumed/normalized empty body must not bypass requireAbsentBody and a parser error must not precede the required browser guard. Steps 1/2A change neither active parser order nor active routes. Future router errors must not fall through into legacy password handlers; cutover removes them together rather than selecting a mode at runtime.

## Required index inventory

All collections require their normal _id uniqueness. Required semantic options must be verified, not just index names. Existing helpers are the source of concrete definitions; this inventory is not a second executable manifest.

| Collection | Required contract | Existing preparation / verification |
| --- | --- | --- |
| users | Unconditional unique normalized email, no sparse/partial ownership loophole; stable Users model/reference. Final schema/index names reviewed at Step 2 | users.indexes.ts supplies email_1; aggregate apply/readiness accepts a semantically equivalent unconditional unique simple email index under another name; real model-backed provisioning is implemented in Step 2B |
| institutions | institution_slug_unique {slug:1}, institution_domain_unique {emailDomains:1}; unconditional uniqueness even when registration disabled | Guarded Institution operator ensureInstitutionIndexes; creation/domain checks remain existing internal primitives |
| rateLimitStates | _id keys plus limiter_cleanup {cleanupAt:1}, expireAfterSeconds:0 | ensureRateLimitIndexes / verifyRateLimitIndexes |
| emailQuotaCounters | _id keys plus limiter_cleanup {cleanupAt:1}, expireAfterSeconds:0 | Same rate-limit helpers |
| otpChallenges | otp_challenge_id_unique {challengeId:1}, unconditional unique; otp_slot_cleanup {cleanupAt:1}, expireAfterSeconds:0 | ensureOtpIndexes / verifyOtpIndexes |
| sessions | session_user_active {userId:1,revokedAt:1,idleExpiresAt:1}; session_user_created {userId:1,createdAt:1}; nonunique/unconditional, NO TTL index | ensureSessionIndexes / verifySessionIndexes |
| emailDeliveries | email_attempt_unique {attemptKey:1}, unconditional unique; email_delivery_cleanup {cleanupAt:1}, expireAfterSeconds:0 | ensureEmailIndexes / verifyEmailIndexes |
| authSecurityEvents | security_session_kind_unique {sessionId:1,kind:1}, unconditional unique; security_event_cleanup {cleanupAt:1}, expireAfterSeconds:0 | Same email helpers; event-only readiness remains available separately |
| events | _id only; no current secondary index | Actual Event.collection.name is events, asserted in guarded tests |
| eventhistories | _id only; no current secondary index | Actual EventHistory.collection.name is eventhistories, asserted in guarded tests |

TTL is cleanup, never authentication eligibility. Preserve cleanupAt contracts: limiter state through live policy windows, quota period semantics, OTP max(expiry, lock cooldown)+24 hours and thirty-day delivery/security operational retention. Rate-limit binding has no cleanupAt and must not be deleted/rotated to clear debt. No Session retention/TTL is approved; no refreshTokens history collection exists.

## Implemented Step 2A structural preparation

shared/database/authentication-storage.ts owns the frozen, fixed ten-collection allowlist, pure definition inspection and read-only metadata/topology functions. It imports no User/Event models. Existing operation-specific ensure/verify functions retain their earlier behavior and boundaries; guarded parity tests compare their actual generated indexes with the approved aggregate contract. users.indexes.ts supplies only the future reusable mailbox index definition, without changing the live User model.

operator/auth-indexes.ts first checks replica-set/writable-primary/logical-session capability, reads metadata and build-aware index information for the COMPLETE inventory, then validates it before the first DDL. Missing structure is allowed during preparation; incompatible existing structure returns conflict without repair. Collection options use a short ordinary-collection allowlist: absent/simple collation, absent/false capped, absent/empty validator, optional validationLevel off/strict/moderate and validationAction error/warn. Nonempty validators are unsupported even with off/warn settings; no validator is interpreted or repaired. Clustered collections, collection-level expireAfterSeconds (including zero/off), time-series/views, encryption, custom storage/index defaults, pre/post-image/record-ID features and other unreviewed options fail closed. This deliberately rejects unsupported custom configuration for explicit review rather than acting as a migration/repair framework. Compound key ORDER and unique/sparse/partial/TTL/collation/hidden/preparation semantics are checked. Required indexes use canonical names except the approved User email alias. Extra indexes are accepted only as plain visible single-field B-tree (1/-1) nonunique simple-collation indexes without sparse/partial/TTL/preparation constraints, plus the existing unconditional sparse unique qrToken index. Unknown unique constraints and unplanned TTL are rejected even on Event/EventHistory. No physical index deletion is permitted.

P7 Stage 1 Atlas compatibility follow-up: aggregate metadata inspection uses one
exact-name `listCollections({ name: contract.name })` query per fixed inventory
entry, retaining `nameOnly: false` and `maxTimeMS: 5000`. Atlas Free rejected the
previous `$in` name filter despite sufficient metadata privileges. Index inspection,
strict collection/index validation, complete read-only preflight before DDL and
operator/readiness budgets remain unchanged. Regression mocks reject `$in` and
check exact metadata and build-aware index command options. See the
[P7 development evidence](../frontend/review/p7/DEVELOPMENT_ENVIRONMENT.md#atlas-exact-name-metadata-compatibility-fix--local-review-candidate)
for local verification and separately authorized read-only development observations;
this fix does not authorize another apply or runtime activation.

MongoDB listIndexes includes in-progress index specifications ([official command reference](https://www.mongodb.com/docs/manual/reference/command/listindexes/)). The aggregate reader explicitly requests includeBuildUUIDs through runCursorCommand, so a building index cannot count as ready. Preparation may retry COMPLETE read-only preflight three times with bounded 25/50ms waits while observing builds; exhaustion remains unavailable/uncertain, with no DDL. Verification never waits for or changes business state.

After successful preflight, apply sequentially creates missing collections/indexes only, skipping validated existing definitions and email aliases. Concurrent NamespaceExists is not success by itself. Final full metadata/topology verification is mandatory; even a DDL error can report ready only if a fresh full verification proves that another invocation completed the approved structure. Otherwise the outcome stays uncertain. Preflight/final observation is not an atomic snapshot against arbitrary external DDL, and readiness is not a promise that structure can never change later.

See [Operator runbook](OPERATOR_RUNBOOK.md#authindexes--guarded-authentication-storage-preparation) for explicit invocation, target guards, audit and budgets. Offline plan does not connect or inspect live state. auth:indexes apply uses 60 seconds and a 75-second hard watchdog; institutions:create retains 20/35 seconds. No input file/arbitrary collection/index/command is accepted. Structural ready/conflict audit has no affectedId. DDL is not transactional: timeout/partial apply/unknown acknowledgment does not imply rollback. There is no syncIndexes/dropIndexes, automatic incompatible replacement, database reset or entity/budget/binding write. Actual target apply remains separately authorized.

## Implemented read-only readiness, not wired to startup

verifyAuthenticationStorage(connection) performs topology plus required-structure checks and maps failures to safe AUTHENTICATION_UNAVAILABLE. It uses only hello/listCollections/build-aware listIndexes metadata reads; it never ensures structure, calls a model, changes an entity/budget/binding or invokes email. It is not connected to the active server or HTTP factory. Existing event-only, logout and other operation-specific readiness dependencies stay unchanged.

Step 2B startup connects, calls aggregate verification and fails closed BEFORE listen. This validates observable structure/topology, NOT all write permissions, final User document schema or future transaction success. Guarded transaction/startup acceptance supplies separate evidence. Model autoCreate/autoIndex behavior is disabled on every runtime model and the connection so imports do not silently perform DDL. The rate binding remains initially established/checked inside reservations, not aggregate readiness; this task neither moves it nor rotates/deletes keys/state.

## Remaining cutover prerequisites

- Review the final password-free User schema, real transaction-aware Mongoose provisioning, createdAt/updatedAt and optional profile defaults, immutable identity, same-name model/reference and Self/Admin DTO contracts.
- Owner APPROVED removing qrToken from the model/default/index declaration at Step 2B. Step 2A keeps the model unchanged and explicitly tolerates its existing sparse index. Physical index removal remains forbidden.
- Guarded preparation and aggregate verification now exist. Step 2B wires read-only startup verification and the final model contracts; actual development/production apply requires separate operator authorization.
- Verify actual active composition/route/parser replacement, approved legacy auth/self-route/bcrypt removal and fresh legacy-JWT rejection in one coordinated cutover.
- Full quality/build/guarded correctness acceptance, then separate operator admin promotion and local load characterization. Frontend build stays required, legacy login may fail until P7; no public launch claim.

Step 1 identity/refresh tests use existing real unique indexes and explicitly synthetic native Users, not the final Mongoose provisioning contract. No actual index CLI apply, production connection, real email, deployment, commit or push is performed by this preparation. Structural apply tests run solely inside the existing disposable-database guards.

## Step 1 local verification

422/422 network-blocked unit tests and 249/249 full guarded replica-set integration scenarios pass, including nine new transport unit and eight new persistence/HTTP scenarios. They cover exact success/cookie/error contracts, body/browser/IP precedence, concurrent winner/conflict, -1/exact/+1ms inclusive grace and unchanged awaited compromise delivery, rollback/ambiguous/post-commit failure and committed rotation after response close. Backend clean build/lint/format/typecheck and frontend lint/format/build pass with the existing Vite chunk advisory; git diff --check passes. This is local preparation evidence, not new remote CI, final User-model/startup acceptance or authorization to perform operator provisioning.

## Step 2A local verification

437/437 network-blocked unit tests and 259/259 full guarded integration scenarios pass. Fifteen new unit and ten real-DB scenarios cover fixed metadata contracts and actual Mongoose names, complete late-conflict preflight, aliases/qr preservation, concurrent and repeated preparation, read-only/no-binding readiness, partial DDL and explicit retry, unfinished builds, command guards/deadlines and real CLI hard-timeout identity with mocked I/O. Existing Institution CLI cases remain green. Backend clean build/lint/format/typecheck and frontend lint/format/build pass (existing Vite advisory), as does git diff --check. No actual operator target apply, startup wiring, production DB/real email/deployment, commit/push or Step 2B was performed; these are local results, not new remote CI acceptance.

## Step 2A review amendment — collection metadata

The owner accepted bfcd4c0's base design subject to collection-option validation. The ordinary-options allowlist above now rejects unsupported nonempty validators, clustered/collection TTL and unreviewed options before DDL and in read-only readiness. Empty validators with recognized validation settings remain compatible. No collMod/interpreter/repair or operator architecture change exists. Local checks: 439 unit/261 full guarded integration passes plus both apps' quality/build checks and git diff --check (existing Vite advisory); regressions prove persisted metadata remains intact and no earlier missing collection is created on conflict. Final acceptance is awaiting owner review, not a new remote CI claim. No 2B or actual operator apply was performed.


## Step 2B regression coverage and remaining gates

The coordinated cutover replaces password/register/profile-mutation tests with OTP request/verification boundaries, current Access authorization, exact Self/Admin projections and real-model provisioning checks. Event/controller/history/privacy/error/logging tests retain their existing business assertions with current Access fixtures. Unit fixtures may stub current facts for transport isolation; guarded cutover integration instead uses the actual mounted app, real Mongoose User model and run-owned replica set.

Real-model scenarios prove authoritative initial timestamps despite a synthetic proof time different from host time, default identity facts, explicit version zero before the first fence, native-fence updatedAt preservation, actual unique-email driver errors, concurrent single consumption/creation, downstream transaction rollback and rejection of malformed lean profile data. Mounted coverage checks Session snapshot reads, fixed onboarding deadline across refresh, logout/revoked Access, current DB roles/status and unchanged Event owner/admin/public/history contracts. Earlier foundation concurrency/ambiguous-commit/reuse regressions remain in the suite. The production Fake guard and import/startup readiness tests remain mandatory.

Successful automated checks do not authorize storage apply or provisioning in development/production. An unprepared runtime database fails closed before HTTP listen; request handlers never repair it. Continue only after owner review; 06G.1.1 administrator promotion and 06G.2 acceptance/load characterization are separately scoped. No full browser flow is available until P6/P7.


## Step 2B acceptance and operator handoff

The owner finally accepted Step 2B at 75251b7, with all three jobs successful in [CI run 49775963590](https://github.com/jjbacnis/UniCon/actions/runs/49775963590). Its local baseline was 353/353 unit and 268/268 guarded integration tests. 06G.1.1 adds only guarded existing User-ID administrator promotion through the operator runner; it does not change mounted HTTP/OpenAPI, cutover readiness or Session/issuance boundaries. The command validates current persisted eligibility under the shared User fence and uses the existing transaction coordinator directly, without extra readiness/DDL dependencies. The [operator runbook](OPERATOR_RUNBOOK.md#usersgrant-admin--guarded-existing-user-promotion) defines invocation, outcomes and uncertainty. First actual promotion waits for ordinary P6 onboarding and separate operator authorization; 06G.2 acceptance/load remains a separate stage.


## 06G.2 Part A — correctness/security acceptance

Owner accepted 06G.1.1/5eee45b with all three jobs green in [CI run 49778426519](https://github.com/jjbacnis/UniCon/actions/runs/49778426519); P5 remains 16/17 accepted pending all of 06G.2. [P5 acceptance matrix](P5_ACCEPTANCE.md) traces D01–D18 and D12 cases to evidence and deferred boundaries. Part A adds test/documentation coverage only: machine-checked mounted P5/OpenAPI parity, the existing storage test expanded to 2,000 rotations, and real two-app-process OTP/refresh/restart persistence with Fake Email/default policies on a verified disposable target. Workers borrow the parent's database, verify ownership before readiness/listen and never provision/delete storage. The ordinary startup database-name mapping is not relaxed; the test worker invokes the real aggregate verifier/app factory on the guarded test connection, not the production server entrypoint/dotenv path.

The existing 90-second integration deadline and pool two remain. No API/security/rate policy change, actual operator apply, production environment, real mail or frontend change. Part B capacity manifest and traffic overrides need separate agreement and need not be restricted to IP limits if other admission bottlenecks are measured. Part C must agree/implement/retest final baseline policies after analysis. Neither B/C nor k6 installation has started. Part A does not close P5 or claim deployment/browser/delivery acceptance.
