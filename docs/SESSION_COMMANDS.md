# Bearer Session revocation commands — 06E.2 Step 3

Status: implemented, unmounted, awaiting owner review. Owner finally accepted Step 2 and reports all remote CI jobs green for 82f846d (no run ID supplied; not independently queried here). Only isolated HTTP harnesses mount DELETE /api/sessions/:id and POST /api/sessions/revoke-others. Main routing, legacy auth and frontend stay unchanged. List/rename and their DTOs belong to 06E.3 and are not implemented by this step.

## Modules and shared authority

session-commands.service.ts receives the existing cryptographic Access verifier/time validator, bounded transaction coordinator, validated environment/refresh key settings, configured hard Session limit and connection. Public methods accept raw Access token, not caller-asserted claims. Session target IDs use the existing 24-hex convention and normalize to lowercase. No issuance, refresh reservation, email/Security readiness, cache or external side effect is added.

Ordinary protected requests and commands now call the same extracted parseSessionAuthorization/requireSessionAccountScope and validateSessionAccount functions from sessions.auth-facts.ts/users.auth-facts.ts. Their validation order, projections and error rules are unchanged. canManageOtherSessions remains the sole full-scope/cooldown predicate. No cleanup-policy import or inactive-account exception applies to Bearer commands. Ordinary Request contexts/touch and narrow read projections are unchanged.

The HTTP adapter validates physical body absence and strict params/query, then bounded Bearer syntax and service cryptography. The service verifies signature/algorithm/issuer/audience/claim/lifetime rules with the existing Access component before any DB target lookup. Within the existing snapshot/majority transaction: acquire User fence, read caller Session with sessionAuthProjection and $$NOW, validate current ownership/scope/epoch/revocation/deadline, validate the fenced account facts and onboarding, recheck JWT time, then required management permissions. Fenced User facts remain stable for the transaction; no frontend/token role/status is authoritative. Crypto-verification is outside the retry callback, trusted current facts/time are revalidated on every retry.

Known missing/deleted account, suspended/unknown/malformed role, invalid epoch/purpose, Session expiry/revocation and genuine JWT expiry retain the existing ordinary authorization error mapping. Missing User fence fails account authorization; driver/unknown integrity failures fail AUTHENTICATION_UNAVAILABLE. This is deliberately distinct from cleanup logout. No request-context-only gate can replace the transactional checks.

## Single-target and error precedence

| Target/operation | Behavior after caller checks |
| --- | --- |
| Self | Onboarding/full, no management cooldown or cookie required; active current Session and valid Access required |
| Other own Session | Full scope and managementAllowedAt <= current DB time, via shared predicate |
| Unknown or foreign ID | Same owner-constrained query/outcome, SESSION_NOT_FOUND; no ownership-specific second lookup |
| Known owned revoked/expired target | Successful no-op preserving original timestamp/reason/version/expiry |
| Already revoked current Session presented as self | SESSION_REVOKED; repeating Bearer self-revoke is not idempotent cookie logout |

Envelope errors precede crypto/current facts. After the User fence, current Session facts, active account/onboarding and JWT time precede other-management permission; only then is the owner-constrained target resolved. Thus a restricted caller receives the same SESSION_MANAGEMENT_RESTRICTED for terminal/foreign/unknown other targets. Admin never bypasses scope, ownership or cooldown.

The common primitive still changes exactly revokedAt/revocationReason/mutationVersion, with reason userRevoked. Self supplies an optional authorizationDeadline equal to JWT exp in milliseconds to the generic CAS: actual mutation $$NOW must be strictly before JWT expiry and Session deadlines. Lost predicates retry from fresh state, allowing the existing validators to classify expiry. Self accepts only a real revoked outcome; unexpected terminal/no target results retry instead of false success. No active-state recheck is required AFTER self has revoked itself. A valid guarded revoke can commit even if JWT expires afterward during commit/response transit.

For other-target commands, reread/validate current caller Session, fenced account, JWT time and management permission immediately before successful callback return. Expiry/error aborts the whole transaction, including previously provisional target writes. These checks use fresh DB observations; commit/transport latency cannot promise retroactive cancellation after the final authorization point.

## Revoke-others membership and atomicity

One transaction, one stable User fence, one DB-time membership cutoff. Count all own unrevoked rows with idleExpiresAt > cutoff, including the current Session; reject a count above configured hard 20 (or missing current membership). Then read the COMPLETE same-snapshot membership sorted by ID and validate count/current membership. No limit/slice/truncation is used. The common primitive validates each target's narrow state, including known scope and fixed onboarding cap; malformed selected records fail integrity rather than silently disappearing from the set. This is an indexed active-membership operation, not an audit/retention scan of all terminal history.

Skip current ID; invoke each target revoke sequentially in the SAME ClientSession, reason revokeOthers. Never Promise.all, separate per-target commits or partial success. A target that expires after cutoff may become a terminal no-op; its expiry/history are not rewritten. Storage/integrity/deadline errors roll back all earlier writes and the User fence. Current Session fields remain unchanged. Final caller/JWT/management revalidation precedes successful callback completion.

Creation uses the same User fence. A creation serialized before the successful membership snapshot is included if active; creation serialized after revoke-others may survive. Stale contenders retry with fresh snapshots. The operation does not revoke future logins or every Session existing at HTTP-response time. It does not create slots, automatically evict or bypass the hard limit. Ordinary explicit user revocation can of course release genuinely revoked active slots under the existing count rules.

## Optional self cookie clearing

Browser context is NOT Bearer authorization. Missing/null/untrusted/multiple Origin or missing/wrong/duplicate client marker never blocks an otherwise valid Bearer command. The shared browser Origin/header primitives determine clearing permission only. Other-target/revoke-others do not invoke the cookie reader, authenticate a refresh credential or fetch its commitment.

Only a self-target with trusted exact Origin and X-UniCon-Client:web offers the lazy bounded duplicate-safe cookie reader. Inside the same transaction BEFORE revoke, authenticate canonical cookie MAC and inclusive key-retention cutoff using current trusted time, then compare its authenticated Session ID with current identity. Only then read the narrow current epoch/generation/key/commitment and require all to match the current credential. Parsed sid alone proves nothing. Cookie proof reuses existing protocol primitives and Session field validators, not a second refresh authorization flow. Missing, duplicate, malformed, consumed, foreign, old-epoch or retention-expired cookie means no clearing and does not block the Bearer revoke. Required storage/record integrity failure in an attempted proof is still an error and rolls back rather than guessing a match.

Return an internal clearCookie boolean only after confirmed commit. HTTP independently requires trusted browser context AND that instruction before invoking the existing clear profile. No current/other refresh cookie is cleared by other-target/revoke-others commands. No cookie/profile/token material is returned in JSON; success is 204. Browser/context/cookie flags cannot grant server authority. Cookie logout remains its separate idempotent cleanup operation.

A concurrent same-epoch rotation does not invalidate Access JWT or Bearer self-revoke: if rotation wins first, the retried command can revoke the same Session but cannot clear a now-consumed submitted cookie. If command wins first, refresh retries and rejects revoked state. Revocation never restores a Session or emits compromise alerts. Security/User state changes serialized before the command's User fence invalidate stale authority under ordinary policies.

## HTTP, failures and remaining boundaries

session-commands.http.ts returns an unmounted router. It reuses physical absent-body validation from Step 2, strict Zod envelopes, private,no-store, centralized errors and configured cookie profile. Request body cannot bypass via unsupported Content-Type or framing. Bearer credentials, including duplicate Authorization headers, are checked independently of browser cookies. Parent CORS/preflight remains composition's responsibility. No new auth bypass, debug endpoint or runtime dependency is introduced.

Storage failure, exhausted retry/invalid current state or unresolved commit never returns success or a clearing instruction. UnknownTransactionCommitResult retries only the same commit; business work is not replayed while outcome is unknown. Mongo may have applied a revoke despite an unresolved response; no rollback claim/recovery/second issuance follows. Normal self/other/bulk commands produce no compromise Security event/email. The existing refresh containment adapter retains its own proven-reuse event transaction and ignores the new optional JWT deadline. Refresh/OTP/logout policies and lifetimes remain unchanged.

Local evidence: 363/363 database-free tests and 153/153 guarded isolated replica-set scenarios; backend lint/format/typecheck/build, frontend lint/format/build and git diff --check pass, with existing Vite chunk-size advisory. New command tests exercise shared validator/crypto boundary, current status/scope/epoch/time and exact cooldown, unknown/foreign/terminal precedence, self/cookie/browser independence and no other credential reads, bulk count/integrity/storage rollback, self guarded JWT expiry and post-own-revoke completion, final other/bulk Session/JWT expiry rollback, target expiry during membership operation, both creation/revoke-others and refresh/self-revoke barrier orderings, suspension/elevation races, commit-only retries/unresolved results, synthetic active key-retention boundary fixtures, old/consumed cookies, actual MongoDB time, no alerts and strict body/media rejection. Real indexes are awaited; no network/database guards are relaxed. These are correctness results, not load/production acceptance or new remote CI evidence.

Stop before 06E.3. No public mount, legacy/frontend change, real mail, provisioning, dependencies/lockfiles/CI change, deployment, commit or push is part of this implementation step.
