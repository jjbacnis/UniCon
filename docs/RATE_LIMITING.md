# UniCon persistent rate limiting

Status: persistent primitives introduced in 06B.2 are composed by mounted P5 OTP/Session routes after the 06G.1 Step 2B cutover. 06G.2 C changes the approved Refresh IP default; R1.2 additionally changes requestCodeEmail to 15/hour, burst four. Final-policy evidence and activation restrictions appear below. No Redis, worker, queue, runtime dependency or in-memory admission fallback is added.

## Boundaries and policies

`shared/rate-limit/gcra.ts` and `rate-limit.algorithms.ts` are pure mathematics; the Mongo store owns persistent atomic admission; `rate-limit.policies.ts` adapts validated settings without reading environment; `rate-limit.service.ts` owns key construction and transaction coordination. Construction/import performs no DB/environment/network I/O. Existing authentication settings and RATE_LIMIT_KEY are injected through factories. Defaults retain the approved 06A.1 policies except the owner-approved 06G.2 C refresh/IP adjustment from 120 to 300 requests/60s (burst 20) and R1.2 request-code/email adjustment from 5/hour B2 to 15/hour B4. Refresh/Session stays 6/60s burst two; all other policy/security/operational settings are unchanged. These are injected policies, not endpoint magic numbers.

| API | Contract |
| --- | --- |
| createAuthenticationRateLimitPolicies(settings) | GCRA, strict rolling and total/OTP UTC quota policies from existing validated configuration; no enforcement by itself |
| service.ready() | Verify the required collection/index metadata; never provision implicitly. Warm before caller-owned transactions |
| service.reserve(requests) | Own transaction; return allowed + reservedAt only after confirmed commit, or denied + retryAfterSeconds; storage failure throws safe 503 |
| service.withReservations(requests, callback) | Same transaction for all inner limits and callback writes; callback receives session/reservedAt and may be retried; return callback value only after confirmed commit |
| service.withTransaction(callback) | Same bounded transaction/commit coordinator without an implicit reservation; callback explicitly composes feature writes/reservations |
| service.reserveInTransaction(session, requests) | Join a caller-owned transaction, never commit it; denial/failure aborts it and throws. Outer coordinator owns bounded retries/commit uncertainty |
| ensureRateLimitIndexes(connection) | Explicit guarded collection/TTL setup for later deployment integration and owned tests; not called by app/import/reservation |

Caller callbacks must pass the supplied session to every participating write, must not commit/end it or swallow abort/denial, and must contain no network/email/token issuance or other external side effects. Send mail/issue credentials after confirmed commit. Driver rejection of a foreign-client session is safe failure, not an alternate target connection. Business lock ordering must also respect the existing User→Session requirements; limiter keys have their own deterministic collection/key order.

Outer IP admission is a separate committed reservation after browser/syntactic validation and before identity/challenge lookup. Inner email/session/windows/quota/business reservations commit or roll back together. If inner work fails, the outer IP remains charged. New challenges and successful verification do not change stable email/IP keys or reset their budgets. Per-challenge failed-attempt/resend counters and timestamps remain in the 06C.1 Challenge lifecycle; the generic cooldown primitive does not introduce duplicate Challenge state. 06C.2 now supplies unmounted delivery ledgers and total/class/User quota orchestration through EMAIL_DELIVERY.md; the primitives themselves do not send emails or claim current endpoint enforcement.

## Exact GCRA and strict limits

For interval T=periodMs/requests and tolerance (burst-1)*T, new/rested state permits exactly burst simultaneous arrivals. Store theoretical arrival time in **integer scaled units**: tatUnits = theoretical milliseconds × requests. Admission is nowMs×requests >= tatUnits - (burst-1)×periodMs; accepted successor is max(tatUnits,nowMs×requests)+periodMs. TypeScript uses BigInt and Mongo stores an integral Decimal128. No rounded interval is accumulated. Given existing config/date bounds, scaled integers fit well inside Decimal128's precision; no binary float state or unchecked BSON numeric casts. Decimal exponent notation is parsed exactly; fractional/corrupt TAT fails closed. Cleanup horizon is ceil(tatUnits/requests), plus cleanup grace.

Rolling windows are a different algorithm: keep accepted timestamps strictly greater than now-window, count/append only below the configured limit. The exact cutoff expires an entry; arrays never grow beyond the validated limit (maximum configurable 100000). Cooldown accepts at/after untilAt. Calendar quotas are atomic fixed UTC hour/day/month counters, not rolling windows; February/leap/year boundaries use actual calendar periods.

Email quota counters use one stable pseudonymous policy/class key with current periodStart/periodEnd/count, rather than creating historical period IDs. This refines the planning model to bounded current-period state and avoids reopening an older period on small clock rollback. No quota history/ledger is claimed; durable delivery history belongs to 06C.2. Only a forward period transition resets a counter under the shared logical time.

## Atomicity and transaction outcomes

All candidate admissions use a transaction write fence (`version` increment via upsert pipeline), unique _id and a version/signature-guarded conditional pipeline. Pure mathematics computes the exact candidate from already-locked state; the Mongo predicate checks the actual stored TAT/window/counter/cooldown and applies the candidate only when allowed. The returned decision must agree with pure evaluation; disagreement aborts/fails closed. There is no unguarded read/calculate/save admission.

A read-only snapshot preflight may **deny only**. It never authorizes or spends capacity. This avoids write-lock contention for exhausted keys; any apparently allowed candidate still takes write fences and rechecks. It uses the same DB-authority time discipline. Inner rejection computes the maximum known blocking delay across policies and aborts all tentative writes, including version/cleanup changes. Caller-owned denial aborts the entire transaction so it cannot accidentally commit partial reservations.

Create/touch keys in deterministic collection/key order; concurrent first insert/duplicate-key races retry the entire aborted transaction from a fresh snapshot. Defaults: eight transaction attempts with bounded exponential full jitter (up to 1023 ms), three commit attempts, 32 operations/bundle and 5000 ms command/commit limits. Typed operational overrides are validated; cleanup grace must exceed permitted clock rollback. Retries remain bounded and can still produce 503 under sustained contention/unavailability; no capacity or production latency guarantee is implied by regression tests.

UnknownTransactionCommitResult retries **only the same commit**, never the reservation/business callback. Exhaustion returns 503 with no rollback/success claim; capacity may already be spent. Known transient failure can retry the callback, so callbacks must be retry-safe and free of external effects. Public storage errors retain no raw causes/queries/driver messages. Callback business errors retain their existing centralized handling; known application errors are not converted into fabricated throttling. There is no automatic refund after ambiguous outcome.

## Time, cleanup and readiness

One DB instant comes from `$$NOW` on the first existing snapshot record or first write fence and is shared by a bundle. No Date.now/client-header/web-host time determines production admission. Common logical time is max(DB sample, all relevant previous accepted observations). Rollback up to 5000 ms is clamped; greater rollback fails with AUTHENTICATION_UNAVAILABLE. Retry delay includes any clamp offset relative to the DB sample, is rounded up, minimum one second, and must fit the existing 31-day safe Retry-After bound; otherwise fail closed. A fixed injected clock is accepted only in explicitly configured test mode.

`rateLimitStates` stores GCRA/rolling/cooldown state; `emailQuotaCounters` stores current UTC counters. Both have unique _id and cleanupAt TTL with expireAfterSeconds=0. Required indexes are checked before use; absent/incompatible infrastructure fails 503. Explicit index setup is exported for reviewed future startup/deployment integration, not run against development/production in 06B.2. Delayed TTL deletion does not prevent algorithmic expiration/refill. Cleanup is scheduled after the full debt/window/cooldown/period horizon plus 60000 ms grace; a denied reservation never refreshes or shortens committed cleanup metadata.

Mongo clocks must remain synchronized. The grace protects bounded rollback, but after state has legitimately been cleaned up a large clock jump/failover cannot be reconstructed from deleted records. The implementation does not promise perfect wall-clock monotonicity or protection against arbitrary administrator deletion/clock manipulation. Store clock rejection surfaces through existing safe error observability when mounted; no alert worker/cache/time service is added here.

## Pseudonyms and continuity

Keys use HMAC-SHA-256 over an unambiguous JSON tuple of domain separator, fixed v1 namespace, environment, stable policy ID, subject kind and normalized identity. Email uses the shared users.identity.ts primitive, preserving plus/dot distinctions. IP accepts only a canonical address (compressed IPv6, IPv4-mapped IPv6 normalized to IPv4); it never parses X-Forwarded-For. Future HTTP orchestration must pass req.ip from the reviewed Express proxy boundary; missing/invalid IP fails closed. No IPv6 prefix aggregation is introduced. User/Session subjects use stable IDs; global budget uses the application subject. No raw email/IP is persisted or logged. Pseudonyms remain security data, not anonymization.

One constant-size non-TTL key-binding record per environment stores a domain-separated HMAC commitment, never the key or identities. Existing binding is read, not rewritten globally on each request; concurrent initial binding insertion uses the same transaction/retry guarantees. A changed pseudonym secret fails closed rather than creating fresh buckets after restart. Numerical policy changes retain the same key and fail closed while old state is live; after its full cleanup horizon, state can be replaced atomically under the fence. Changing policy IDs/algorithms/namespace is a reviewed migration, not an automatic way to change limits.

Online key rotation/dual-enforcement and a maintenance command to change bindings are not implemented. Keep RATE_LIMIT_KEY stable through live windows. Any later authorized rotation must preserve enforcement through all old horizons and explicitly review binding replacement; deleting the binding, changing environment/namespace or generating new IDs to bypass restrictions is unsafe. Compromise remediation can temporarily deny authentication until a reviewed safe procedure is executed. 06G.2 B/C record local NAT/admitted/rejected-traffic measurements and the approved numerical adjustment; real hosting verification and production-like policy acceptance remain P14 scope.

## Evidence and phase boundaries

Unit tests cover exact/fractional arithmetic, cutoff/refill/UTC boundaries, clock rollback, safe rounding, canonical IP/HMAC separation, bounded retries, same-commit retry and caller abort. Guarded replica-set tests cover first-key races, exactly five accepts among 100 frozen-time requests, strict rolling/counter races, atomic bundle/business rollback, independently spent outer budget, policy/key continuity, delayed cleanup, server time, corrupt/unavailable state and quota headroom. Fresh-process persistence uses a worker that revalidates the parent-owned Docker target and ownership marker before accessing the same database; it never owns cleanup or accepts an arbitrary URI.

The original 06B.2 iteration introduced no endpoint, password cutover, provider call, actual provisioning, Redis, performance-capacity claim or frontend refresh behavior. Later P5 cutover composes the mounted endpoints with explicit index readiness, trusted IP wiring, complete policy bundles, business lock ordering and post-commit effects; C does not alter those mechanisms. See [Plan](IMPLEMENTATION_PLAN.md#06b2---persistent-rate-limiting-algorithms-and-storage) for acceptance evidence and remaining scope.

## 06C.1 check-only rolling guard

Reservation requests default to mode consume. Mode check is supported only for strict rolling windows: the same key, policy signature and transactional write fence enforce count < limit, without appending an arrival or resetting existing cleanup/capacity. A fresh check may create empty bounded state; successful checks still advance serialization metadata. Exhausted checks deny exactly as consumption would. GCRA/quota/cooldown check mode is rejected. This permits correct OTP verification to check the failed-verification window atomically against concurrent failures without charging a failed attempt. Wrong OTP consumes the same key. Unit/DB regression tests cover key continuity, unchanged arrivals/cleanup, fence movement, concurrent check/consume and exact window cutoff. The shared withTransaction coordinator preserves bounded retries and ambiguous-commit handling; it adds no external-side-effect permission.

06C.2 additionally reserves email.provider-http GCRA before every provider transport attempt, including retries. Its initial configurable two/second, burst-one policy is distinct from logical sending budgets. Denied/unavailable admission fails safely with no queue/fallback/refund; it does not reset total/class/personal attempts. Policy identity/key continuity rules above still apply.

06C.2 review clarification: per-call sorting alone cannot guarantee a global order across sequential calls. Current OTP request combines request-email and all required sending keys into one bundle; resend/Security sending likewise use one bundle before business writes. Read-only classification is retried if expiry changes by reservation time. Future caller-owned orchestration must aggregate all limiter groups before writes and preserve later User → Session ordering; no cross-call automatic ordering guard is claimed. Provider burst remains one pending owner review of burst two; see EMAIL_DELIVERY.md for the demonstrated availability cost and alternatives.

## 06G.2 C policy transition and activation boundary

The owner accepted B/31de59f with all three jobs green in [CI run 49798444561](https://github.com/jjbacnis/UniCon/actions/runs/49798444561) and authorized the final candidate refresh/IP 300/60s burst 20. Only this numerical default changes; policy ID `refresh.ip`, key derivation/environment namespace, RATE_LIMIT_KEY commitment and storage/transaction implementation remain unchanged. The same IP therefore addresses the same persisted document, with a different numerical policy signature.

A live old-signature bucket is intentionally **incompatible until its persisted cleanupAt**: new-policy admission fails closed with AUTHENTICATION_UNAVAILABLE (503), not RATE_LIMIT_EXCEEDED (429), and the transaction rolls back all provisional fences/fields/timestamps. Restarting a service or changing the pseudonym key cannot bypass this restriction. At DB-authority time equal to or after the old cleanup horizon, the existing store can atomically replace expired algorithm state/signature on the same document ID; it does not depend on TTL deleting the row. Binding stays unchanged and non-TTL. An old-policy writer then fails closed against live new-signature state as well.

Any future activation must coordinate all writers and retain the same stable key: stop/drain old-policy writers, honor the persisted cleanup horizon using DB-authority time, and only then use the new policy. Do not assume rolling mixed-version traffic is transparent; continuing old-policy writes can extend the transition. Do not delete state/bindings, change policy IDs/namespaces, regenerate secrets, force old signatures or suppress 503s. No automatic migration, maintenance bypass, production DB access or deployment is introduced or authorized here. Explicit AUTH_POLICIES_JSON overrides still take precedence over defaults and must be reviewed for a later activation; no environment file has been changed.

The existing policy-continuity regression now tests the exact 120→300 transition: exhaust old burst, preserve complete state/binding through replacement-key denial and new-policy rejection before/exactly one millisecond before cleanup, accept the new signature at the cutoff on the same ID/version lineage, preserve binding and reject a stale old-policy writer. Existing generic expiry, rollback, ambiguity, DB-clock and isolation regressions remain in place. Final-policy paced/burst evidence is recorded in [P5 local characterization](P5_LOAD_CHARACTERIZATION.md); this local code change is not hosting acceptance or authorization to start P6.

## R1.2 request-code/email default and deployment boundary

The owner approved only `requestCodeEmail` **15 requests/3600 seconds, burst 4**
(GCRA refill interval 240 seconds). This is a steady rate with an initial burst,
not a strict rolling limit of 15 calls. Reusing an active challenge spends request
capacity without sending another email or resetting OTP attempts/expiry. Five
incorrect attempts/challenge, 15 failed verifications/email/rolling hour, 60-second
resend cooldown, three resends, ten OTP sends/email/rolling hour, provider and global
mail budgets, IP/Session policies and every other setting remain unchanged.

Policy ID `request-code.email`, subject normalization, namespace and `RATE_LIMIT_KEY`
binding remain stable. Existing live 5/hour B2 state must fail **503
AUTHENTICATION_UNAVAILABLE** under the new signature with complete inner rollback;
outer IP admission remains independently spent. Only the existing expired-state
transaction at DB-authority time **at or after persisted cleanupAt** may replace
state/signature on the same ID, without TTL deletion. A stale old-policy writer
then fails against live new state. A new-policy capacity denial is the ordinary
429 RATE_LIMIT_EXCEEDED, with 240-second Retry-After immediately after a rested burst.

For a separately authorized deployment: review effective AUTH_POLICIES_JSON overrides
(they take precedence), drain all old writers and honor each persisted cleanupAt
before enabling the new policy. Do not assume a fixed one-hour wait, a transparent
mixed-version rollout or that restart clears state. Never delete/reset documents,
change IDs/namespaces or rotate RATE_LIMIT_KEY to bypass the horizon. No existing
records, private configuration, keys or deployment are changed by this iteration.
The shared policy-transition integration regression covers this exact 5/B2-to-15/B4
change, including unchanged binding/ID, rollback through the cutoff and old-writer denial.
Archived P5 load measurements retain their original 5/hour B2 request-email baseline
and source hash; they are historical refresh evidence, not a request-email capacity
campaign or a measurement of the R1.2 default.
