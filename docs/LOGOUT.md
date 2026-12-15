# Credential-proven cleanup logout — 06E.2 Step 2

Status: implemented, unmounted, awaiting review. Owner accepted Step 1 and reports successful remote CI for c467010; no run ID was supplied, so this records owner-reported acceptance without independent remote verification. The root application still uses legacy authentication and does not mount POST /api/auth/logout. Only isolated test composition mounts the new adapter. Bearer self/other/revoke-others commands are now separately implemented unmounted in SESSION_COMMANDS.md (Step 3).

## Modules and composition

| Module | Responsibility |
| --- | --- |
| modules/auth/auth.logout.service.ts | Authenticated current refresh proof, independent cleanup policy, fenced transaction and safe completion |
| modules/auth/auth.logout.http.ts | Unmounted router, physical absent-body boundary, bounded duplicate-safe cookie input and post-outcome clearing |
| modules/users/users.logout-policy.ts | Required User facts for cleanup only; active/suspended/deleted accepted without granting ordinary access |
| shared/database/database-clock.ts | Collectionless MongoDB $$NOW sample, independent of target lookup or limiter reservation |
| shared/database/transaction-coordinator.ts | Existing bounded snapshot/majority coordinator extracted from rate-limit service |

createLogoutService receives connection, validated environment, independent refresh key ring/Access audience, plain transaction coordinator and optional test-only clock. No environment globals, startup connection/index provisioning, JWT secret/issuer, issuance gate, refresh reservations, Security-event/email factory or provider is involved. ready verifies required existing Session indexes only. No new collection/schema/index/dependency/environment variable is added.

The shared coordinator uses the existing maxTransactionAttempts/maxCommitAttempts/maxTimeMs settings (initial 8/3/5000ms), unchanged jitter/label handling, snapshot reads and majority commit. RateLimitService delegates to it AFTER the existing rate-store readiness check; its reservation/atomicity/binding/retry behavior remains unchanged. Logout injects the plain coordinator and needs no limiter keys/indexes. Importing shared transient-error helpers does not reserve budgets or perform readiness work. There is no new transaction framework or credential signer.

createLogoutRouter receives a narrow logout service, environment/browser settings and exposes only relative POST /logout on the returned unmounted router. Future composition mounts it under /api/auth AFTER configured no-store/CORS/allowed preflight handling and BEFORE body parsers that could discard body information. Existing browser Origin/client guard, Zod cookie-auth request schema, clear-cookie profile and centralized errors are reused. Controller awaits logout, then clears the configured cookie and returns 204 without body. Step 3 matching-cookie instructions are not implemented here.

## Service flow and proof

1. Reject malformed/noncanonical/oversized credentials as safely invalid. Missing/ambiguous cookie is represented as absent. Unknown configured key ID can be rejected without target/database access.
2. Sample MongoDB time with a collectionless {$documents:[{}]} aggregation and $$NOW; no clock document, target Session read, limiter reservation or web-host Date.now. Pass that trusted time to existing authenticateRefresh. Retain exact domains/canonical encoding/timing-safe MAC/body commitment and inclusive retired-key cutoff (now <= lastSignedAt + 35 days). Bad MAC or retention-expired key never queries target Sessions.
3. Verify Session-index readiness and read an authenticated locator using a dedicated logout projection. It includes only owner/scope/epoch/generation/current digest/key/version, required timestamps/deadlines and revocation pairing. It excludes passwords, profiles/device metadata, grace ring and arbitrary document fields. Unknown Session is a safe storage-confirmed absence.
4. Start the existing bounded transaction, acquire User fence, validate required cleanup User facts and reread Session in that snapshot. Validate known scope, ownership, epoch/version bounds, timestamp/deadline relationships and current proof. Recheck verification key retention with fresh DB time INSIDE the transaction. Track all observed request times, including retry observations, and fail on detected rollback/future stored facts.
5. Only matching current epoch/generation/key AND body commitment permits the common revocation primitive with reason logout and expected epoch/mutationVersion. It rechecks active expiry at actual guarded write time. Expired/revoked owned records are no-ops preserving original reason/date/version. A lost CAS/expiry predicate retries the whole transaction from current state. Consumed/lower/future generation, old epoch or current mismatch never invokes refresh reuse classification or revokes a successor.
6. Return only after confirmed transaction commit. Safe no-op facts established outside a mutation transaction (invalid syntax/MAC/key or confirmed nonexistent target) need no fictitious commit. Any required storage/clock/integrity failure or unresolved commit throws; no credential issuance, raw-token recovery or cookie side effect occurs in the service.

The dedicated cleanup policy accepts active/suspended/deleted, with normalized stored email, strict boolean admin, verified-email Date/institution ObjectId and explicit nullable valid onboarding timestamp. It neither infers roles/onboarding nor changes ordinary authentication eligibility. Unknown/malformed required User facts fail AUTHENTICATION_UNAVAILABLE 503. A located orphan Session whose required User fence cannot be acquired also fails 503. Never pretend that required facts were safely absent when storage failed. Session absence and orphaned User are different internal cases, without exposing account-specific details in the fixed public error.

## HTTP, cookies and error boundary

| Case | HTTP / cookie effect |
| --- | --- |
| Current proven credential / successful logout | Confirmed revoke; 204 + configured clear |
| Missing, malformed, unknown-key, bad MAC, duplicate cookie | Safely established invalid/absent credential; 204 + clear; no revocation |
| Unknown Session confirmed through required storage | 204 + clear; no target mutation |
| Consumed/old epoch/future generation/current mismatch | Safe no-op; 204 + clear; no compromise event/email |
| Already revoked/expired, with required facts safely resolved | 204 + clear; retain history/expiry |
| Required DB/clock/index/identity integrity failure; orphan User; unresolved commit | AUTHENTICATION_UNAVAILABLE 503; no clear/no successful response |
| Browser Origin/client or request body/query validation failure | Existing safe 403/400; no service mutation or clear |
| Internal wiring/configuration error | INTERNAL_ERROR 500; no clear |

No Bearer middleware runs on this cookie operation; expired/malformed/absent Access JWT cannot block logout. Cookie identity for revocation is always cryptographically established before target lookup, never trusted from parsed sessionId. Explicit logout may clear an invalid browser cookie because deletion itself grants no server authority. In contrast, future Bearer-command matching-cookie clearing requires independently authenticated proof and belongs to Step 3.

Cookie input is bounded to 16 KiB across raw Cookie fields; only the configured exact name is considered and credential values are at most 256 characters. Duplicate refresh cookies, including identical values or duplicates in separate raw headers, become invalid as a whole without first/last selection. Raw values are not percent-decoded, logged, persisted or returned. Other cookies are not cleared. Existing production __Host-unicon-refresh and development unicon-refresh-dev clearing uses HttpOnly/SameSite=Strict/Path=/, Secure for production/HTTPS, no Domain and no positive Max-Age.

Strict absent-body guard runs after Origin/client checks and before business work. Reject a parsed body, nonzero/ambiguous Content-Length or any Transfer-Encoding; also inspect the actual stream to reject hidden bytes when a parser skipped unsupported Content-Type or framing claims zero. No body buffer is retained. JSON {}, whitespace and bodies under text/plain/XML/form/octet-stream cannot pass. A genuinely absent body requires no artificial JSON Content-Type. Allowed preflight is processed by parent CORS without service mutations/cookies. Authentication responses are private,no-store through the browser guard (parent no-store must precede CORS at final composition).

## Concurrency, commit and retained limits

Logout and refresh share stable User → Session ordering. If logout commits first, stale refresh retries and observes revoked state. If rotation commits first, stale logout retries and sees consumed input; it cannot revoke the successor, even after refresh grace. Clearing that browser cookie can strand an inaccessible active slot; no automatic eviction, slot bypass, raw recovery or implicit Bearer fallback is added. Future P7 client coordination reduces the race. Repeated/concurrent logout preserves one first revocation timestamp/reason and one Session mutation increment.

The coordinator repeats only commit after UnknownTransactionCommitResult. If commit stays unresolved, return 503 with no clear even when Mongo actually applied revoke; do not claim rollback or replay business work. Known transaction failures roll back User fence/revoke together. No network/provider/cookie calls occur inside retryable callbacks. Logout does not send compromise alerts or touch refresh quota state, and rate-limit exhaustion is not a logout authorization gate. Current state checks on subsequent protected requests reject the revoked Session.

## Evidence and remaining boundary

Initial Step 2 local correctness: 357/357 database-free tests and 126/126 guarded replica-set scenarios pass. Backend lint/format/typecheck/build, frontend lint/format/build and git diff --check pass; existing Vite chunk-size advisory remains. No new remote CI acceptance is claimed for Step 2. Unit coverage includes cleanup status isolation, narrow parser/body/media/duplicate/cookie/error boundaries, MAC-before-target, independent DB clock and shared unknown-commit behavior. Real HTTP/DB tests cover full/onboarding and all three User statuses; malformed/orphan facts; inclusive and crossed key cutoff; clock rollback at locator/fenced read/guarded mutation; idempotence/current mismatch/terminal cases; concurrent logout and BOTH barrier-injected refresh/logout orders; rollback and confirmed/unresolved commit with no clear on errors; body/Origin/preflight; real Mongo clock and absence of limiter/email infrastructure; no budget/event mutations and unchanged legacy routing. Real indexes are awaited before races; existing network/database guards remain active.

Step 3 requires separate approval. No frontend/legacy route change, provisioning, real email, production connection, dependency/lockfile/CI mutation, deployment, commit or push is part of this step.

## Verifier-retention review amendment

Owner reports code review and all three remote CI jobs successful for 4caf49c; final acceptance includes the following additional coverage. The original retention test's Session had already expired at day 30, so it could not demonstrate that the day-35 key boundary alone determined revocation. Four replacement scenarios deliberately create a synthetic old-key-current Session near that boundary, with its original unmodified 30-day idle lifetime extending beyond all tested instants. Such late old-key issuance would not occur under a correctly operated production key rollout; it is explicitly a test-only fixture, not a supported issuance/migration path.

Before each logout, current full authorization and persisted deadline checks prove that Session is active. At cutoff−1ms and exact inclusive cutoff, assert persisted revokedAt at the tested instant, reason logout and one mutationVersion increment. At cutoff+1ms, assert the entire persisted Session is unchanged. When time crosses from −1ms to +1ms after initial authentication but before transactional proof, assert unchanged Session AND committed User-fence increment; there is no reliance on verificationKey call counts or HTTP 204 alone. Production lifetime/key lifecycle/protocol and application source are unchanged. No implementation defect was found.

Amendment checks: full guarded integration suite 129/129, backend build/lint/typecheck/scoped format and git diff --check pass. Unchanged unit/frontend suites were not rerun for this test-only amendment; earlier evidence remains historical. Step 3 has not started; no commit/push or public route changes.

06E.2 Step 3 update: owner finally accepted Step 2 and reports remote CI fully green for 82f846d. Separate Bearer revocation commands are now implemented unmounted in SESSION_COMMANDS.md. They reuse shared ordinary authorization (not cleanup policy), allow self without cookie/browser context and permit clearing only for trusted context plus current matching proof; other/bulk never read refresh credentials. Logout remains idempotent with its separate 204+invalid-cookie clearing contract. Main routing/legacy auth are unchanged; 06E.3 remains deferred.
