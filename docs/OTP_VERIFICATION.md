# Atomic OTP verification — 06F.2 Step 2

Status: implemented internal application foundation, unmounted, awaiting review. Owner finally accepted Step 1 and reports all three remote CI jobs successful for ab9df5b (run ID not provided). This step adds atomic proof/identity/Session/durable Security event composition only. There is no Access JWT, cookie, HTTP adapter, Security email dispatch, User model cutover or public routing. The existing refresh issuance gate is unchanged; final authorization/Access issuance remains Step 3 and HTTP composition Step 4.

## Application boundary

modules/auth/otp-verification.service.ts receives narrow existing dependencies: RateLimitService.reserve and verifyCodeIp policy, OtpChallengeService.verifyInTransaction, identity resolver, SessionService.withCreation and SecurityEventWriter.record. No global environment read, connection/index provisioning, repository layer or new dependency is introduced. No EmailService/adapter/ledger readiness or provider operation is injected. Factories remain import-safe.

verify(input, trustedIp, metadata?) validates the existing strict verify-code body, then existing Session browser/os constraints through sessionCreationSchema.omit(userId). Metadata defaults to Unknown browser/Unknown OS; both values are normalized once and reused for Session and event. No raw UA/IP/device fingerprint or parser is added; metadata remains descriptive text. Invalid body/metadata/IP rejects before admission. Future HTTP composition must provide only trusted Express req.ip under explicit proxy configuration, not arbitrary forwarded headers.

Canonical trusted IP admission independently commits the unchanged verify-code.ip GCRA (100/10 minutes, burst20). Quota denial throws RATE_LIMIT_EXCEEDED with existing typed Retry-After; unavailable/unresolved admission stops before the business transaction. Confirmed admission remains spent on every later rejection/rollback/signing failure. No whole-operation automatic retry, refund or extra policy reservation is added.

## One owner and ordered transaction work

After outer admission, existing SessionService.withCreation owns the sole business transaction, bounded callbacks/commit retries and private refresh candidate. All operations are awaited sequentially with the same supplied context.session:

1. OtpChallengeService.verifyInTransaction validates usable challenge/key and the existing failed-window policy. Correct proof uses check-only transactional fencing; wrong proof spends its existing rolling entry/counter and may lock the challenge.
2. Incorrect proof returns an explicit rejection outcome immediately, without identity lookup, Session creation or event readiness. Do not throw that rejection inside the callback: its counter/window writes must commit. The allowlist strips any unrelated fields.
3. Correct proof passes exactly {email, institutionId, verifiedAt} to the strict Step 1 identity resolver. challengeId is deliberately excluded; no spread of the broader OTP identity is accepted.
4. context.create receives the resolved stable ID and normalized browser/os. Prepared provisioning callback is supplied only for a prepared identity; SessionService itself proves absence, invokes callback, acquires User fence, applies current status/onboarding/capacity and creates exactly one Session/current refresh commitment.
5. Only when created.isNewAccount is false, call event-only SecurityEventWriter.record in the same transaction for kind:newSignIn/category:Security. Recipient is the proven normalized mailbox, IDs come from created facts, browser/os match Session, and occurredAt is authoritative created.createdAt, not earlier proof time or host clock.

Write ordering remains limiter → OTP slot → Institution only for new registration → User → Session → event. No nested transaction, Promise.all on one ClientSession, later limiter reservation or external side effect is added. Step 1's attempt-bound provisioner, Institution serialization, exact ownership/zero-version contracts and unique-email retry remain authoritative.

A wrong-proof rejection has kind/code and optional retryAfterSeconds only. SessionService's no-candidate path commits it without creating/signing a refresh credential. The service fails closed if a malformed injected composition attaches a Session to rejection. Future HTTP may map it using existing otpRejectionError only after this returned committed outcome; no HTTP error handling is implemented here. Lifecycle errors such as consumed/expired challenge or required store failures retain existing thrown error semantics.

A successful callback returns kind, created Session ID and optional Security event ID as its OWN value. Event ID is never captured in an external mutable variable. The coordinator's winning committed value is the sole source of the returned event ID. Transient retries can create provisional IDs but roll back losing Session/event writes. Unique Session+event-kind index and existing writer semantics prevent duplicate logical alerts; first-registration exemption always comes from SessionService's isNewAccount, never resolver kind or zero active count.

## Commit result and credential boundary

After confirmed commit, SessionService's EXISTING gate performs majority-current-commitment proof and private refresh signing. It is not modified or bypassed. This application's success is INTERNAL: kind:verified, session containing the existing CreatedSessionFacts plus gated refreshToken, and securityEventId only for existing accounts. The Session ID must match the winning callback result, and event presence must match first-registration semantics. No Access token/HTTP DTO/cookie/authorization flag is produced. The result corresponds to one committed Session and is not yet a complete browser authentication response.

Known incorrect proof commits attempt/failure spending; no User/Session/event/refresh accompanies it. Missing OTP key does not spend incorrect attempts or failed-email capacity. Correct proof cannot bypass an exhausted rolling failure window and never adds/clears its entries. Identity mismatch, disabled new registration, inactive account, hard Session limit or required event persistence failure rolls back the entire success transaction, including challenge consumption, provisional User/Session/event and inner fences. Outer IP admission stays charged.

Unknown commit retries only the same commit; unresolved outcome publishes no result/signature and must not be described as definite rollback. If commit succeeded but later majority proof/signing/bound fails, committed challenge/User/Session/event remain. This service propagates failure without replay, automatic revocation/eviction or raw credential recovery. The challenge remains consumed; a subsequent OTP verification cannot reproduce the committed result. That Session still counts toward twenty. No success/error result claims delivery or dispatch of a Security email. Safe post-commit event-intent propagation and final Access issuance are separate later work; this step does not recover an event ID after signing failure.

## Event-only readiness and phase boundary

SecurityEventWriter.record checks only its event indexes. It never needs emailDeliveries, a provider adapter or sending budgets. Event failure on an existing-account login rolls back authentication atomically. Incorrect proof and first registration do not call the writer and can proceed without event readiness; first registration has no alert. Tests run with the delivery ledger collection absent and also exercise missing event index outcomes. Events remain pending for separately approved dispatch work. Retention remains thirty days, with no queue, worker, scanner or eventual-delivery promise.

No UA parser, notification UI, P6 completion, User schema bypass, password removal, public endpoint or frontend state is added. Test provisioning remains explicitly native/synthetic and does not establish final legacy Mongoose schema compatibility. Final password-free model-backed creation is still 06G.1. Session lifetime/scope/management/refresh state policies remain unchanged.

## Verification

Network-blocked unit tests assert strict input/metadata/IP before admission, one outer policy, exact identity allowlist, sequential same-session operations, identical normalized metadata/Session time, committed rejection separation, prepared callback/first-registration behavior, winning event ID after retries and fail-closed internal result checks.

Guarded isolated replica-set tests await actual unique indexes and cover first registration versus existing full/incomplete login; same metadata/time; fifth lock/rolling spending/check-only/missing key; concurrent correct/fifth-failure/resend/replacement; downstream rollback and retained IP debt; event failure and event-only readiness without delivery ledger; hard twenty and concurrent creation; native unique-email race; losing/winning Session/event IDs; outer/inner and rejection commit retries/ambiguity; post-commit signing failure with persisted consumed/User/Session/event state; and admission persistence/burst across service instances. No automated real email is possible in this composition.

Local acceptance: 396/396 unit and 227/227 full guarded integration scenarios; backend lint/format/typecheck/build, frontend lint/format/build and git diff --check pass, with the existing Vite chunk advisory. All prior regressions remain green. There is no new remote CI acceptance claim, dependency/lockfile/CI change, production DB/provisioning/deployment, commit or push. package.json only extends existing formatting lists. Stop before Step 3.
