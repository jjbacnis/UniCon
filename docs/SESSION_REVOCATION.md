# Common transactional Session revocation — 06E.2 Step 1

Status: Step 1 common mechanism accepted and unmounted. This document covers that primitive; the separately approved Step 2 cleanup logout service/router is now described in LOGOUT.md. Bearer commands/bulk revoke-others and their matching-cookie/linearization behavior are now separately implemented unmounted in SESSION_COMMANDS.md (Step 3). The approved three-step plan lives in IMPLEMENTATION_PLAN.md. Legacy authentication remains active.

## API and authority boundary

modules/sessions/session-revocation.ts exports revokeSessionInTransaction(options). It joins a caller-owned active ClientSession, never starts/commits/retries/ends it, and never declares a committed HTTP success. The trusted caller must verify index readiness, reserve any complete limiter bundle before business writes, acquire the existing stable User fence and establish operation-specific authority/proof before calling. The helper does not prove a User fence from a public flag and is not an independently callable authorization service. Current consumers are refresh reuse containment, cleanup logout and Bearer command transactions, each responsible for these prerequisites.

Inputs are the same connection/session, stable userId and sessionId ObjectIds, trusted observedAt, environment and allowlisted internal reason. Reasons are refreshReuse/logout/userRevoked/revokeOthers; allowing a reason is not implementation of that user command. Optional expected credentialVersion/mutationVersion bind an earlier proof to current transactional state. Request identifiers alone, including cookie sessionId, never grant this call authority. Frontend flags/token roles/stale actor facts are not an authorization substitute.

The explicit read projection contains only _id/userId/scope/credentialVersion/mutationVersion/createdAt/idleExpiresAt/onboardingExpiresAt/revokedAt/revocationReason. No refresh commitment/key/generation/ring, password, email, profile, device metadata or raw credentials are fetched. Find by id AND owner in the same query: unknown and foreign targets produce the same notFound outcome without a second ownership lookup. No document serialization/DTO is added.

## Internal outcomes and mutation

| Outcome | Meaning / mutation |
| --- | --- |
| revoked + revokedAt | One guarded active-row mutation in the caller transaction; still not a commit acknowledgment |
| alreadyRevoked + original revokedAt | Known owned terminal row; no rewrite of first reason/date/version |
| expired | Known owned expiry reached, including fixed onboarding deadline; no marking/deletion/lifetime change |
| notFound | Unknown or foreign; identical internal shape and no target mutation |

Validate projected structure/date relationships, monotonicity against trusted observedAt and revocation reason/date pairing before terminal handling. Full scope may retain past onboardingExpiresAt without becoming expired; onboarding obeys the fixed cap. Corrupt/exhausted version/time/record facts fail closed, rather than becoming a successful terminal outcome. An explicit expected epoch/version mismatch is retryable, not idempotent success.

Active revoke CAS matches id/owner/scope/epoch/mutationVersion/unrevoked and current expiry. Only revokedAt, revocationReason and mutationVersion change; all refresh/identity/sign-in/activity/cooldown/name/deadline fields remain untouched. No count cache, automatic eviction, credential issuance or terminal Session TTL is introduced. User fence serializes membership/eligibility changes with creation/rotation. Concurrent activity/name writes may force a fresh transaction retry and are not overwritten.

Production uses MongoDB $$NOW in the facts read and a fresh $$NOW at the actual mutation. The write requires time at/after the read sample and deadlines strictly after write time; earlier admission/HTTP time is not the revocation timestamp. A lost guarded predicate is a retryable store error, never guessed success. The caller's existing bounded coordinator retries the whole transaction from a new snapshot, which can then observe expiry/revocation. Test clock injection is explicitly test-only and sampled separately for read/write. No web-host Date.now is an eligibility authority.

## Containment compatibility and failure semantics

revokeCompromisedSession is the narrow existing refresh adapter. It supplies refreshReuse and expected epoch/version to the common primitive. Only actual revoked is accepted; missing/already-revoked/expired outcomes retry the whole refresh transaction for fresh classification. Refresh remains responsible for proven-reuse policy and atomic Security event persistence AFTER the guarded revoke inside that SAME transaction. Existing best-effort compromise delivery stays post-commit. The generic mechanism has no event/provider dependency or side effect; ordinary future logout/user revocation will not produce compromise alerts merely by using it.

Native driver failures preserve transaction labels. No catch converts storage failure to no-op. The outer coordinator alone determines successful/failed/unknown commit: unresolved commit returns failure, even if the write actually committed; do not retry business work after an unknown commit or claim rollback. Caller-owned subsequent business/event errors roll back revoke + User fence + other writes together. No cookie is read/cleared here, and no result authorizes clearing on uncertain commit. Future transport instructions require a confirmed outcome and independent matching-cookie proof.

## Verification and next boundary

Existing database-free/network and run-owned Docker replica-set guards remain active. Unique User/Session indexes are fully established before races. New unit cases assert transaction/input/test-clock gates, exact narrow projections, three-field update/CAS, terminal/corrupt facts, predicate/epoch loss, driver-error propagation and compromise-adapter rejection of false terminal containment. Integration cases cover full/onboarding/historical deadlines, exact preservation of other fields, repeat first-history preservation, expired/no-op, identical unknown/foreign, one winner under concurrent revoke, full business rollback, commit-only retries versus unresolved outcome, expiry during write, concurrent activity/name preservation and actual MongoDB time. Existing refresh race fixtures now use the real common primitive before refresh's User fence and after rotation's majority proof; the full 06E.1 issuance/admission/key/grace/containment suite stays required.

These tests prove a low-level mutation contract, not completed logout/cookie/management authorization. Step 2 was unimplemented at initial Step 1 acceptance and is now separately implemented unmounted in LOGOUT.md. Bulk revocation and its creation linearization were outside this single-target step; their separately implemented Step 3 evidence is in SESSION_COMMANDS.md. No actual provisioning, real mail, production connection, dependency/lockfile/CI change, commit or push is part of this step.

Step 1 local acceptance: 349/349 database-free tests and 110/110 guarded integration scenarios pass, with backend lint/format/typecheck/build, frontend lint/format/build and git diff --check. The existing frontend chunk-size advisory remains. An initial Docker-daemon startup failure ran no DB tests; the owner started Docker and the same guarded runner then passed. This is local evidence, not remote CI or deployment acceptance. This was the Step 1 stop boundary; later separately approved Step 2 evidence is in LOGOUT.md.

06E.2 Step 2 update: owner accepted Step 1 and reports successful remote CI for c467010 (run ID not supplied). The primitive now also serves the independently approved unmounted cleanup logout service; see LOGOUT.md for current proof, known-status policy, DB time and HTTP commit/clearing boundary. Step 3 commands/bulk behavior remain deferred. The common helper itself still has no cookie/provider/event or authorization side effect.

06E.2 Step 3 update: Bearer commands now also use the common primitive, with shared ordinary authorization in the caller's User-fenced transaction. An optional authorizationDeadline can constrain a self mutation to before verified JWT exp at the actual DB write; omitted options preserve refresh/logout behavior. The compromise adapter excludes this JWT-only option. Bulk composition is sequential within one caller transaction and uses final caller deadline validation. All cookie/event/authorization decisions still belong to callers, not the primitive. See SESSION_COMMANDS.md; commands remain unmounted.

Step 3 review amendment: optional synchronous observeTime propagates validated current read time and actual mutation revokedAt into the caller's monotonic DB-time guard. It also runs for terminal read outcomes, without treating historical revokedAt as current time. Bearer commands pass the latest observed floor to each subsequent bulk helper and observe final caller time. Omitted callbacks preserve existing consumers. This adds no external side effect or authority policy; a callback rejection aborts the caller-owned transaction.
