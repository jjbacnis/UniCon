# P5 cutover preparation — 06G.1 Step 1

Status: refresh transport is implemented and unmounted. The following startup/composition/index workflow is a reviewed preparation contract for the later coordinated cutover, not implemented startup behavior. Main routing/server/User/password model remains unchanged. Owner accepted e63d15c (06F.2 Step 4); no new remote CI run/result was supplied. This task does not activate P5, provision a database, introduce an index operator command or begin Step 2.

## Implemented refresh transport

modules/auth/auth.refresh.http.ts builds POST /refresh beneath a caller-owned mount prefix. It uses existing private/no-store, exact Origin + X-UniCon-Client: web guard, requireAbsentBody, cookieAuthenticationRequestSchema and duplicate-safe readLogoutCredential. Reusing the historically named reader introduces no alternate cookie parser or unrelated logout refactor. The physical absence guard rejects even {} and unsupported-media payloads, duplicate/nonzero Content-Length or transfer framing; empty unsupported-media requests may pass because refresh has no JSON body requirement. Nonempty query/params are rejected.

After transport validation the adapter calls RefreshService.refresh exactly once with the selected raw credential (undefined for absent/duplicate/oversized cookies) and trusted Express req.ip. It does not parse forwarding headers, trust a Bearer token, perform business/target lookup, reserve budgets, retry or refund. The existing service rejects malformed credentials before IP admission, independently reserves IP for syntactically valid candidates, verifies MAC before target lookup, then owns transactional inner spending and classification. Existing expected rejections commit spending; unexpected storage/integrity/time failures roll back inner work while confirmed IP remains spent. Missing/malformed cookie is REFRESH_TOKEN_INVALID, not idempotent logout. Browser/envelope rejection precedes credential classification. A missing trusted IP is an internal unavailable condition.

Success projects exactly success/data(accessToken, expiresIn, scope) and validates accessResponseSchema BEFORE cookie.set. Refresh token/internal state never enter JSON. Existing cookie profiles and the service-returned current effective Session deadline apply: full inactivity slides on successful rotation; onboarding retains its original cap. Every error, including 409 REFRESH_CONFLICT, invalid credential, targeted reuse, quota/store failure, unresolved commit and post-commit issuance failure, leaves cookies untouched. Typed Retry-After is mapped centrally without inventing delays. Closed/destroyed/ended responses receive no credentials. A committed rotation after disconnection still occupies the same Session; no raw-token recovery, reissue, automatic eviction/revoke or repeat service call exists.

No verification dispatch lifecycle is reused. Normal refresh creates no new-sign-in alert; proven reuse keeps the existing atomic revoke+compromise event and service-owned AWAITED best-effort sending callback. Delivery failure cannot undo containment. Provider latency on that existing path is not changed by this adapter. See [REFRESH_ROTATION.md](REFRESH_ROTATION.md), [D12](D12_REFRESH_TOKEN_REVIEW.md) and [OTP_VERIFICATION.md](OTP_VERIFICATION.md).

## Future composition contract — not wired in Step 1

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

No new complete production composition factory is introduced until final User contracts are reviewed; no second User model, fake password or schema bypass may bridge the current password model.

## Middleware ordering at the coordinated switch

1. Server request context/logger, Helmet and explicit trusted proxy configuration.
2. private/no-store for sensitive paths and allowlisted CORS/preflight before authentication, parsing or business work.
3. Mount P5 auth/Session adapters so their own guards/physical body checks/narrow JSON parsers precede ALL broad parsers. Browser guards belong to OTP/cookie mutations; ordinary Bearer Session commands never gain an Origin requirement.
4. Resource body parsers and existing resource routes with new current Session/User authorization, full-scope/onboarding gates and current DB admin/ownership policies.
5. Central parser/application errors and uniform 404.

Current config/express.ts installs auth JSON/urlencoded and general resource parsers before app/routers. That ordering MUST change at Step 2. In particular a consumed/normalized empty body must not bypass requireAbsentBody and a parser error must not precede the required browser guard. Step 1 changes neither active parser order nor active routes. Future router errors must not fall through into legacy password handlers; cutover removes them together rather than selecting a mode at runtime.

## Required index inventory

All collections require their normal _id uniqueness. Required semantic options must be verified, not just index names. Existing helpers are the source of concrete definitions; this inventory is not a second executable manifest.

| Collection | Required contract | Existing preparation / verification |
| --- | --- | --- |
| users | Unconditional unique normalized email, no sparse/partial ownership loophole; stable Users model/reference. Final schema/index names reviewed at Step 2 | Current legacy User index and OTP resolver's read-only uniqueness check; final model-backed preparation/verification remains cutover work |
| institutions | institution_slug_unique {slug:1}, institution_domain_unique {emailDomains:1}; unconditional uniqueness even when registration disabled | Guarded Institution operator ensureInstitutionIndexes; creation/domain checks remain existing internal primitives |
| rateLimitStates | _id keys plus limiter_cleanup {cleanupAt:1}, expireAfterSeconds:0 | ensureRateLimitIndexes / verifyRateLimitIndexes |
| emailQuotaCounters | _id keys plus limiter_cleanup {cleanupAt:1}, expireAfterSeconds:0 | Same rate-limit helpers |
| otpChallenges | otp_challenge_id_unique {challengeId:1}, unconditional unique; otp_slot_cleanup {cleanupAt:1}, expireAfterSeconds:0 | ensureOtpIndexes / verifyOtpIndexes |
| sessions | session_user_active {userId:1,revokedAt:1,idleExpiresAt:1}; session_user_created {userId:1,createdAt:1}; nonunique/unconditional, NO TTL index | ensureSessionIndexes / verifySessionIndexes |
| emailDeliveries | email_attempt_unique {attemptKey:1}, unconditional unique; email_delivery_cleanup {cleanupAt:1}, expireAfterSeconds:0 | ensureEmailIndexes / verifyEmailIndexes |
| authSecurityEvents | security_session_kind_unique {sessionId:1,kind:1}, unconditional unique; security_event_cleanup {cleanupAt:1}, expireAfterSeconds:0 | Same email helpers; event-only readiness remains available separately |

TTL is cleanup, never authentication eligibility. Preserve cleanupAt contracts: limiter state through live policy windows, quota period semantics, OTP max(expiry, lock cooldown)+24 hours and thirty-day delivery/security operational retention. Rate-limit binding has no cleanupAt and must not be deleted/rotated to clear debt. No Session retention/TTL is approved; no refreshTokens history collection exists.

## Proposed operator preparation and startup readiness

Recommended future command label: auth:indexes (PROPOSED, NOT implemented or callable). It should reuse the existing explicit operator runner's environment/database/registry/pin/apply/production guards and safe audit/lifecycle behavior. Separate offline plan from explicit apply; never derive a trusted pin automatically from the current URI. Command input/operation whitelist and exact CLI contract require review before implementation alongside the final User model. This command prepares structure only, not an Institution, User, admin, secret or credential.

Apply would await approved collection/index establishment, then verify actual definitions. Repeated identical setup is idempotent. Existing incompatible definitions fail closed for manual review: no syncIndexes/dropIndexes, automatic destructive replacement, reset/dropDatabase or document migration. Partial DDL is possible; an error/timeout/unknown acknowledgment is not atomic rollback or success. Reinspect the pinned target before retry. Automated tests must keep using the run-owned disposable database guards rather than production operator target overrides.

Future startup connects first, performs read-only required-index checks (existing verify functions, not ensure functions), checks replica-set/session capability and fails closed before listen if required readiness is unavailable. This validates observable structure/topology, NOT proof of all future write permissions or transaction success; guarded transaction integration/startup acceptance supplies that separate evidence. Do not seed startup users/Institutions, reserve a rate budget, send mail or issue credentials as a readiness probe. A malformed optional mail delivery state must not be confused with transaction-authoritative event persistence; preserve each operation's existing dependencies.

Existing readiness helpers do not automatically constitute an aggregate startup check. Institution/final User checks and exact option coverage need explicit review. Model autoCreate/autoIndex behavior must be reviewed at cutover so importing the final runtime models does not silently perform DDL. The persistent rate binding is currently checked/initially established inside reservations, not by ready(); this step does not move it or rotate keys. Changes to that contract need separate review.

## Remaining cutover prerequisites

- Review the final password-free User schema, real transaction-aware Mongoose provisioning, createdAt/updatedAt and optional profile defaults, immutable identity, same-name model/reference and Self/Admin DTO contracts.
- Decide the proposed unused qrToken field/default/index removal; this preparation does not remove it or authorize database index deletion.
- Review/implement the explicit index preparation mechanism and aggregate startup checks; do not invoke them against development/production without operator authorization.
- Verify actual active composition/route/parser replacement, approved legacy auth/self-route/bcrypt removal and fresh legacy-JWT rejection in one coordinated cutover.
- Full quality/build/guarded correctness acceptance, then separate operator admin promotion and local load characterization. Frontend build stays required, legacy login may fail until P7; no public launch claim.

Step 1 tests use existing real unique indexes and explicitly synthetic native Users, not the final Mongoose provisioning contract. No actual index operator apply, production connection, email, deployment, commit or push is performed by this preparation.

## Step 1 local verification

422/422 network-blocked unit tests and 249/249 full guarded replica-set integration scenarios pass, including nine new transport unit and eight new persistence/HTTP scenarios. They cover exact success/cookie/error contracts, body/browser/IP precedence, concurrent winner/conflict, -1/exact/+1ms inclusive grace and unchanged awaited compromise delivery, rollback/ambiguous/post-commit failure and committed rotation after response close. Backend clean build/lint/format/typecheck and frontend lint/format/build pass with the existing Vite chunk advisory; git diff --check passes. This is local preparation evidence, not new remote CI, final User-model/startup acceptance or authorization to perform operator provisioning.
