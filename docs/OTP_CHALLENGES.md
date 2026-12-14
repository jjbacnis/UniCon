# Internal OTP challenge lifecycle — 06C.1

Status: implemented, unmounted foundation. No email delivery, HTTP handlers, User/Session creation or credential issuance. Legacy password authentication and existing User model remain active. 06C.2 now implements unmounted delivery reservations/adapters; later orchestration creates identity/Session atomically with consumption. Product policy remains in PRODUCT_SPEC.md; this document specifies implementation contracts.

## Crypto and identity

Use the shared users.identity.ts ASCII mailbox normalization for Institution lookup, slot identity and rate limits. Slot _id is a domain-separated HMAC-SHA-256 pseudonym under the stable rate pseudonym key. Its inputs are the unambiguous JSON array [UniCon/OTP-slot/v1, environment, normalized email]; output is prefixed otp:v1:. This does not reuse the rate-limit key namespace. Slots retain normalized email for later delivery; no raw email/IP appears in limiter keys.

New handles use 32 cryptographically random bytes, canonical base64url. Replacement excludes the immediately previous handle with bounded retries; no all-time handle history is stored. Fresh derivations do not guarantee that the six-digit numeric value never repeats.

Derivation uses standard HMAC-SHA-256 with the challenge's stored keyId. Each field is UTF-8 encoded and prefixed by a four-byte unsigned big-endian byte length. Fields are UniCon/OTP/v1, institutional-email purpose, challengeId, normalized email, institutionId; the final framed field is a four-byte big-endian sampling counter starting at zero. Read the first unsigned big-endian uint32 of each HMAC. Reject samples >= 4294000000; otherwise take modulo 1000000 and left-pad to six digits. At most 128 sampling iterations; exhaustion fails safely. This removes modulo bias. An independent deterministic vector and forced rejection tests cover the encoding/counter path.

No plaintext OTP or unkeyed six-digit digest is persisted/logged. Stored context selects the versioned independent key: a retired lastSignedAt is the final allowed new-challenge creation time, not a resend/verification cutoff. Keep keys through every live challenge plus bounded in-flight operations. Removing a needed key causes safe AUTHENTICATION_UNAVAILABLE without incorrect-attempt/failure-budget spending. Rotating the active key never changes an existing code. Comparison validates ASCII six-digit length before timingSafeEqual over equal-length buffers. No custom cryptographic primitive is introduced.

## Slot and time contract

otpChallenges stores one current slot per pseudonymous normalized email: challengeId, normalized email, institutionId, keyId, purpose, state, createdAt, expiresAt, resendAvailableAt, resendCount, failedAttempts, optional lockedUntil/consumedAt, version, lastObservedAt and cleanupAt. It contains no User, token, code, code digest or historical challenge array.

Explicit ensureOtpIndexes(connection) creates/validates unique _id, unconditional unique challengeId and cleanupAt TTL with expireAfterSeconds=0. ready only verifies required indexes and limiter readiness; no implicit provisioning on import/construction/use. Tests await actual index readiness before concurrency. Production setup remains separately authorized.

Defaults: 10-minute validity, five incorrect attempts, 60-second resend cooldown, three resends, five-minute lock cooldown. Time is sampled using MongoDB $$NOW; an injected clock is test-only. Reject observations before the slot's last accepted time/creation time; fail closed on invalid stored state. The generic limiter independently retains its existing bounded clock-rollback clamp. Deployments need synchronized DB clocks; arbitrary clock changes are not solved by TTL.

TTL is only cleanup. Owner-approved cleanupAt is max(expiresAt, lockedUntil) + 24 hours; neither expiry nor lock cooldown is shortened. A slot may remain physically ACTIVE after effective expiration until replacement/cleanup; eligibility always checks timestamps. Eligible replacement may overwrite terminal state before TTL, permanently invalidating the prior handle. This is terminal-slot retention, not individual challenge history.

## Lifecycle APIs and transaction ownership

| API | Contract |
| --- | --- |
| request(email) | Own transaction: reserve stable request-email GCRA and create/reuse slot; no implicit send/resend |
| requestInTransaction(session, email, reservedAt) | Caller owns transaction and complete reservations; reservedAt must be trusted DB reservation time |
| resend(handle) / resendInTransaction(session, handle) | Own/join transaction; validate live slot/cooldown/count/key, reserve challenge resend only; no provider call or sending-budget claim |
| verify(handle, code, afterConsumption?) | Own transaction; return committed rejection or callback value after successful consumption/commit |
| verifyInTransaction(session, handle, code) | Join transaction; return rejection or verified identity; caller owns commit/retries/subsequent business writes |
| otpRejectionError(outcome) | Map a rejection only after the owning transaction has committed it |

Repeated request of a live slot serializes via version and returns unchanged handle/expiry/cooldown/counters. Institution resolution uses the same optional ClientSession. registrationEnabled does not hide domain ownership or reject challenge creation based on unknown account existence; future verified identity orchestration enforces new-account eligibility. Locked slots cannot resend or verify even after their cooldown; cooldown only permits replacement. Expired, consumed or replaced handles cannot consume successfully.

Every transaction attempt reloads current state. Slot writes use current handle/version/state/expiry predicates and increment version. Concurrent writes cause bounded fresh-snapshot retries through the existing rate-limit transaction coordinator; duplicate first-slot insertion uses the same bounded retry policy. A stale lookup cannot authorize a replacement slot. Confirmed outcomes only escape after commit; unknown commit exhaustion yields safe failure without replaying business callbacks or claiming rollback.

Incorrect verification checks key availability, then atomically reserves a failed-verification rolling arrival and updates attempts. The fifth failure stores LOCKED and lockedUntil. It returns a rejection value rather than throwing the API error in the transaction. **Caller-owned orchestration must commit that value before mapping an error**; otherwise failure counters roll back. The high-level verify API does this automatically. Exhausted global failure windows deny without changing the slot. New challenges and correct proof never reset that budget.

Correct verification reserves mode check on the very same failed-verification key/signature/write fence. It checks available capacity without appending an arrival or resetting cleanup. This serializes correct proof against concurrent wrong proof. After guarded CONSUMED mutation, afterConsumption receives the same session, identity and verifiedAt. Subsequent business failure rolls back consumption, limiter fence and business writes together. Callbacks may retry; no network, email or credential issuance belongs inside them. This iteration uses synthetic test business writes only, not User/Session orchestration.

## Integration obligations and scope

Future handlers validate browser/syntax boundaries, perform separately committed outer IP admission and reserve all inner limits/business operations transactionally. Read-only classification is a hint: retries must re-read current state. Acquire limiter reservations before challenge mutation; later User/Session writes must retain approved User → Session ordering. Current unmounted request/resend helpers do not enforce complete sending limits.

06C.2 must compose personal/global/class email budgets, durable attempt identity and delivery outcomes with the relevant slot write, before provider calls outside the transaction. Active request reuse does not send automatically. Resend proves that the same code can be derived but returns only challenge metadata. Future adapter orchestration must derive it transiently within the appropriate internal context; no HTTP DTO may expose it. Failed delivery must not regenerate a code or undo attempts/cooldown. No debug endpoint, queue, worker or eventual-delivery guarantee is introduced.

## Evidence

302 database-free tests and 40 guarded Docker replica-set scenarios pass. New tests cover deterministic vectors, rejection boundaries/bounded sampling, key rotation/removal, malformed comparison, normalized slot separation and import-safe construction. Real-index integration covers concurrent first requests/resend, exactly five committed incorrect attempts, one successful concurrent consumption, correct versus fifth failure in both invocation orders, resend versus consumption, paused stale verification versus consume/replacement, service-owned and caller-owned business rollback, failure windows across replacement, missing keys without charge, expiry/TTL lag and fail-closed time rollback. Synthetic fixtures use no delivery and isolated owned databases; safety guards remain active. Correctness results do not establish production throughput or provider deliverability.

06C.2 adds the separate unmounted otp-email.service.ts coordinator; see [EMAIL_DELIVERY.md](EMAIL_DELIVERY.md). Low-level lifecycle helpers still do not independently enforce complete sending budgets or send mail. No HTTP cutover is performed.
