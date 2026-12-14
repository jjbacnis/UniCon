# D12 - Refresh credential storage and authenticated sequence review

Status: Session 06 final architecture approval, December 13, 2026; **APPROVED: hardened Option C (C1)**. Options A/B are retained as decision history, not implementation alternatives. Baseline: `4fc2820fb2a62333ed57694a618a2d56673fbfe2`. This document is the detailed D12 annex to [Architecture](ARCHITECTURE.md#p5-architecture-session-06-planned), not implemented functionality. All D01-D18 decisions are approved, including D01 operator-only scope and D18 User-route cutover. Implementation remains a separate authorized session. No runtime source, tests, dependencies, databases or email were changed/executed for this research.

## Decision summary and evidence limits

**Selected architecture: hardened Option C with constant-size current refresh state in Session, a strict post-commit signing gate, eight-entry grace-consumption ring and bounded refresh signing-key lifecycle.** No separate current/history refreshTokens collection will be created. The owner accepts the additional key-only targeted revocation DoS risk and protocol/testing/incident obligations below. Options A (7/30-day historical rows) and B (N5/N10/N20 recent digests) remain comparison history; changing to either requires a new architecture decision. Never implement naive “valid MAC + lower generation = reuse” with pre-commit signing.

A MAC authenticates bytes, not database commit or browser delivery. C's older-generation classification needs an additional issuance invariant. Finite key retention also limits historical recognition even when no token-history documents exist. These approved security properties and limitations are mandatory implementation/acceptance requirements.

[RFC 9700 §4.14](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14) supports refresh rotation and integrity-protected token-to-grant binding. It does **not** specify this sequence format, grace policy or prove this design correct; UniCon uses OTP, not an OAuth authorization server implementation. [HMAC RFC 2104](https://www.rfc-editor.org/rfc/rfc2104.html) supplies the established keyed authentication primitive. The protocol reasoning below is UniCon-specific, not a security audit or a new cryptographic primitive.

## A/B/C comparison (decision history; C selected)

| Dimension | A - historical token documents | B - bounded recent digest history | C - authenticated sequence (**selected**) |
| --- | --- | --- | --- |
| Current credential proof | Unique current random-token digest | Session current random-token digest | Valid MAC **and** matching committed current commitment/digest |
| Historical evidence | Exact consumed digest + consumedAt until cleanup | Exact recent consumed digest + consumedAt until eviction | Valid MAC + same epoch + lower committed sequence under strict issuance invariant; exact recent consumption timestamps for grace |
| Storage | O(rotations × retention), plus sessions | O(N) per Session, N fixed | O(G) per Session, grace capacity G fixed; bounded global key ring |
| Rotation data writes, excluding common policies | Consume row + insert row + Session/User writes; later TTL delete | One bounded Session update + User write | One bounded Session update + User write, post-commit HMAC; no token-history insertion/deletion |
| Queries | Digest index, Session and User; history lookup/cleanup indexes | Session locator plus digest matching within bounded ring; User | Bounded parse/MAC first, indexed Session _id then User; old digest scan only in bounded ring |
| Transactions | Required for credential history + Session + User eligibility | Cross-document User eligibility still requires transaction | Session CAS is atomic locally; cross-document User eligibility still requires transaction |
| Availability | Lost response/grace/retention expiry may require OTP | Same; older-than-N replay becomes invalid, no revoke | Same; key retirement/outage and issuance-gate faults are additional availability risks |
| Security/DoS | No signing key required for refresh; DB hash protects random secret | Same; older evicted digest cannot identify Session for revoke | Adds refresh-key compromise revocation oracle for known session/epoch; current digest prevents key-only login |
| Key management | No dedicated refresh MAC key | None if locator is treated as untrusted until digest match | Dedicated active/verification key ring, deadlines and emergency runbook |
| Reuse coverage | Time-bounded by retained consumed row and explicit policy | Count-bounded by last N consumptions | Bound by retained key, same epoch and retained Session; never indefinite after key removal |
| Concurrency | Transaction + unique current predicate/index | Session CAS + transactional eligibility | Session CAS + transactional eligibility + strict signing provenance/grace ring |
| Operational complexity | TTL lag, large indexes, insert/delete/oplog/backup load | Bounded arrays/eviction; simplest cleanup | No history TTL workload, but protocol/key rollout/incident discipline |
| Implementation/testing effort | Moderate; familiar persistence evidence | Lowest/moderate; exact digest state | Highest; candidate vs commit vs signed emission, canonical parser, keys, bounds and ambiguity tests |
| Long-lived sessions | Finite retention works but never covers all history | Stable storage; retention time shrinks with refresh frequency | Stable storage; renews current credential/key without absolute session expiry |
| UniCon V1 fit | Not selected; retained as comparison history | Not selected; retained as comparison history | Approved with the safeguards, key lifecycle and accepted limitations below |

## Option A volume model (historical alternative; estimates, not measurements)

Let U=active users, S=average active Sessions/User, H=refresh-active hours/Session/day, F=refresh interval in minutes during H, R=history retention days. Daily successful rotations D=U×S×H×60/F. Steady consumed history≈D×R; total token rows add U×S current rows. History insert rate≈D/day and steady-state TTL deletion demand≈D/day after warm-up. New logins add initial rows; churn/expiry/backlog can increase these figures.

| Profile | S | H/day | F | Rotations/User/day |
| --- | ---: | ---: | ---: | ---: |
| Light | 1 | 8 | 60 minutes | 8 |
| Typical | 2 | 12 | 15 minutes | 96 |
| Heavy | 5 | 24 | 5 minutes | 1,440 |

These are hypothetical traffic profiles, not measured usage, capacity claims or actual 100,000-user V1 targets. Full 24-hour “active” assumptions intentionally include persistent clients/compromise. No refresh while dormant is assumed in Light/Typical.

Planning footprint assumption per historical row: **1 KiB combined uncompressed budget**, illustratively about 300 B BSON, 200 B total index entries and 524 B allocation/metadata/headroom. This is not BSON sizing or measured WiredTiger allocation. Sensitivity range 0.5–1.5 KiB changes the listed GiB by ×0.5–1.5; actual key encoding, index count/compression, fill, allocator and filesystem differ. A possible set is _id, unique tokenDigest, Session lookup/current partial index and purgeAt TTL; don't assume every extra index is free. Values below exclude current-token/Session/User documents, journal/oplog, backup, cache and replication; a three-member replica set roughly triples replicated logical data before compression, independently of journal/backups.

| Users | Profile | Active Sessions | Inserts/day = steady TTL deletes/day | History 7d | History 30d | 7d GiB | 30d GiB |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | Light | 100 | 800 | 5,600 | 24,000 | 0.005 | 0.023 |
| 100 | Typical | 200 | 9,600 | 67,200 | 288,000 | 0.064 | 0.275 |
| 100 | Heavy | 500 | 144,000 | 1,008,000 | 4,320,000 | 0.961 | 4.120 |
| 1,000 | Light | 1,000 | 8,000 | 56,000 | 240,000 | 0.053 | 0.229 |
| 1,000 | Typical | 2,000 | 96,000 | 672,000 | 2,880,000 | 0.641 | 2.747 |
| 1,000 | Heavy | 5,000 | 1,440,000 | 10,080,000 | 43,200,000 | 9.613 | 41.199 |
| 10,000 | Light | 10,000 | 80,000 | 560,000 | 2,400,000 | 0.534 | 2.289 |
| 10,000 | Typical | 20,000 | 960,000 | 6,720,000 | 28,800,000 | 6.409 | 27.466 |
| 10,000 | Heavy | 50,000 | 14,400,000 | 100,800,000 | 432,000,000 | 96.130 | 411.987 |
| 100,000 | Light | 100,000 | 800,000 | 5,600,000 | 24,000,000 | 5.341 | 22.888 |
| 100,000 | Typical | 200,000 | 9,600,000 | 67,200,000 | 288,000,000 | 64.087 | 274.658 |
| 100,000 | Heavy | 500,000 | 144,000,000 | 1,008,000,000 | 4,320,000,000 | 961.304 | 4119.873 |

For example, Typical 10,000 users imply 960,000 inserts/day, 960,000 eventual TTL deletes/day and 28.8 million retained rows at 30 days (~27.47 GiB planning budget). Heavy 100,000 users imply 144 million rotations/day (~1,667/sec), 4.32 billion history rows at 30 days (~4.02 TiB). These estimates are refresh-state arithmetic only; they do not claim the current application, Mongo deployment or free email plan can serve that load.

A rotation in A normally inserts one successor, updates the consumed row and updates Session; D11/current-account consistency also requires a User fence write in this proposal. Subsequent TTL deletion adds another history operation: approximately **five document-level writes per successful rotation** including User/Session, versus **two** in embedded B/C. Counts exclude rate-limit reservations, indexes, transaction bookkeeping, replication, activity logs and retry amplification. At Typical 10,000 users this is roughly 4.8 million vs 1.92 million writes/day before those common costs. B/C still rewrite bounded Session fields/array entries; “one update” is not a promise of constant physical bytes or one disk I/O.

A uses exact consumed-token evidence, unique digest, Session-current uniqueness, guarded consumption and a cross-document transaction. Purge on consumedAt+R, independently of sliding session renewal; retain current token through actual validity. Enforce the chosen recognition cutoff explicitly even if TTL lags, for predictable privacy/security semantics. After cutoff/purge the digest is unknown → REFRESH_TOKEN_INVALID, no proven reuse, no Session revocation. [MongoDB TTL documentation](https://www.mongodb.com/docs/manual/core/index-ttl/) warns deletion is delayed background work; expired rows are not promptly guaranteed removed. Expect delete/index/oplog pressure, uneven cleanup and growth during backlog; TTL is cleanup, not authentication expiry. Neither R=7 nor R=30 is selected; these are historical Option A comparisons only.

## Option B bounded recent history (historical alternative)

Store only current digest and last N consumed entries `{digest, consumedAt}` on Session. A lookup locator may be carried as an untrusted sessionId/opaque handle, but only a matching digest of a high-entropy token establishes authority; a locator never authorizes revocation. The change from a single random string to locator+secret is an additional protocol detail if B is selected, not a decision already approved. Exact recent digest match supplies both proof and original consumption time.

| N | Ring planning bytes at 96 B/entry | Approx. issuance-age horizon at one rotation/15 min | Approx. issuance-age horizon at sustained 6/min |
| ---: | ---: | ---: | ---: |
| 5 | 480 B | 75 minutes | 50 seconds |
| 10 | 960 B | 150 minutes | 100 seconds |
| 20 | 1,920 B | 300 minutes | 200 seconds |

The illustrative horizons are N×interval for token issuance age; the oldest consumedAt age is (N−1)×interval immediately after a regular rotation. Actual coverage is the last N consumptions, not a guaranteed time window; bursts/policy changes change elapsed coverage. Planning size assumes binary 32-byte digest, date and array/subdocument overhead, not measured BSON. At 100,000 users ×2 Sessions, rings alone are approximately 91.6/183.1/366.2 MiB for N5/N10/N20 before storage/index overhead. At ×5 Sessions use ×2.5. Current digest and ordinary Session state are additional. Increasing N does not change the count of Session rows.

Session CAS can prune/push/slice the ring and replace current digest atomically, but User eligibility still needs the transaction/fence below. Never evict an entry still within the five-second grace: enforce capacity from admission mathematics and reject/defer rotation if a live grace entry would be lost. Once an older digest leaves the ring it is unknown → invalid, no revocation; matching a forged locator is not evidence. B is easy to reason about and avoids a refresh signing key, but loses detection of older leaked credentials sooner than A. It must not claim arbitrary historical replay detection.

## Selected Option C token format and state

**Approved hardened C1 contract.** Browser/JS treats the credential as opaque. Canonical wire string:

```text
r1.<keyId>.<sessionId>.<credentialVersion>.<generation>.<randomSecret>.<mac>
```

- ASCII only, exactly seven dot-separated fields, hard maximum 256 bytes, no padding/whitespace/Unicode, no URL/query transport. `keyId` is a configured `[a-z0-9_-]{1,16}` identifier, never a filesystem/network lookup. `sessionId` is exactly 24 lowercase hexadecimal characters (ObjectId representation).
- Epoch is canonical decimal 1..2^32−1; generation is canonical decimal 0..2^32−1. No signs, leading zeros (except literal generation 0), exponents, fractions, truncation/coercion or overflow. Integers remain exactly representable in JS/Mongo Number in this bounded range. Reaching the limit fails closed and requires a fresh login; never wrap/reset within an epoch. At sustained 6/min, generation exhaustion takes roughly 1,362 years, not “impossible”.
- `randomSecret`: 32 independently CSPRNG-generated bytes, base64url canonical unpadded encoding (43 characters). `mac`: full 32-byte HMAC-SHA-256, same encoding/length. Decode then re-encode to reject noncanonical unused bits. Algorithm fixed by r1; there is no attacker-selectable alg field.
- Domain-separated MAC input is UTF-8 `UniCon/refresh/r1\0` + fixed environment/deployment audience + `\0` + the exact canonical first six wire fields. Audience is a validated fixed deployment value without delimiters; keys differ per environment. This adds cross-protocol/environment separation. Strict field grammar makes dot-delimited encoding unambiguous; don't concatenate loosely parsed/unvalidated values.
- Current commitment is **SHA-256 of a separately domain-separated canonical first-six-field credential body**, including the full random secret/keyId/epoch/generation. MAC bytes are excluded intentionally so the commitment can be committed **before signing**. Label it `currentTokenDigest` with this exact definition; it is not the hash of the final seven-field wire string. This commitment definition is approved by D12. SHA-256 hides the random secret against DB-read-only compromise; validate both MAC and commitment before accepting a current token.

Approved Session refresh-state contract for C: `credentialVersion`, `currentGeneration`, `currentTokenDigest` (binary 32 B), `currentRefreshKeyId`, `recentConsumptions` bounded ring of `{generation, tokenDigest, consumedAt}`, existing lastRotatedAt/lastRefreshedAt/idleExpiresAt, revokedAt/reason, mutationVersion and ordinary scope/User references. No separate refreshTokens collection; no previous digest field duplicated alongside the ring. The ring's generation always belongs to the current epoch; reset it on approved epoch elevation. No raw secret, complete refresh string or reversible token storage in Mongo/logs/events.

Approved G=8 ring entries at ~112 B/entry → ~896 B planning ring/Session. At 100,000 users ×2 Sessions, ring-only logical estimate ~170.9 MiB plus Session/current fields, not historical rows growing over time. The size differs from B because generation is also stored. Constant count is not zero write amplification. Retention of terminal Session records remains a separate policy, not the approved 30-day operational-event retention.

HMAC provides integrity/authenticity, not confidentiality. Approved: **no additional metadata encryption for V1**: wire metadata contains only a pseudonymous Session ID, epoch/generation and key version, no User ID/email/admin/device data; it travels over TLS in a host-only HttpOnly cookie. It can reveal session linkage/rotation count to a party already holding the credential; document this leakage. Encrypting with a standard AEAD envelope could hide metadata, but adds nonce/encryption-key/rotation/decode complexity and does not solve replay/issuance provenance. Do not invent encryption. If metadata confidentiality becomes a requirement, review AEAD separately rather than falsely describing HMAC as encryption.

## Why pre-commit MAC is insufficient; C1 issuance invariant

Counterexample: transaction prepares and signs candidate generation 42/secret A, then rolls back. Another candidate generation 42/secret B wins. Session later advances to 43. Signed candidate A now has valid MAC, same epoch and generation<43, yet was never committed. Generation comparison alone would falsely revoke. The same problem exists for losing concurrent candidates and blindly signing a candidate after an unresolved commit.

Required C1 invariants under an uncompromised signing key and trusted backend:

1. Initial generation 0, each successful increment and every scope-epoch reset commit under guarded Session state; no gaps, decrement or generation reuse within an epoch. Failed transaction candidates never become signed wire credentials.
2. Generate only an **unsigned** candidate body/random secret/commitment before or within retryable work. Never compute/log/expose candidate MAC inside a transaction callback or before confirmed commit. Candidate fields/digest must belong to the exact successful attempt, not a mutable variable overwritten by a failed retry.
3. Commit the current commitment/generation/keyId atomically with User eligibility and applicable operation reservations. Only after a definite majority-committed result may a narrow signer receive that immutable committed candidate and compute the MAC. No generic “sign arbitrary refresh fields” application path. Do not sign merely because a callback returned or an after-commit hook was scheduled before transaction resolution.
4. On an unknown commit outcome, retry **commit for that transaction** within bounded driver policy; never invent a second logical issuance. If outcome remains unresolved, do not sign/return credentials. Reauthentication can be needed and a committed inaccessible Session/slot may remain. A later client HTTP request cannot recover raw candidate bytes from Mongo. An implementation that wants post-ambiguity operation-local reconciliation must be separately proven; it is not part of the approved architecture.
5. Signer has no public endpoint, provider callback or startup/CLI issuance shortcut. Operator promotion never mints refresh credentials. No “repair” operation signs arbitrary generation values. Majority durability and protected restore procedures matter: rolling DB state backward while clients retain issued tokens violates the monotonic premise; restore incident requires targeted/global revocation or epoch reset under a reviewed runbook, not normal sequence handling.

Conditional proof: a valid same-epoch MAC, absent key compromise, identifies a token that passed the committed-candidate signing gate. If its generation is below currentGeneration, that exact committed generation was superseded by one or more guarded successful rotations; it is no longer current. The current secret commitment prevented a different uncommitted candidate at that generation from advancing the sequence. Thus it is evidence of a committed superseded credential, **not proof that the browser received it and not attribution of theft**. Token replay could also come from a legitimate delayed request. Recent consumption state decides grace, and an older replay outside grace follows approved D13.

An entirely valid MAC manufactured with a leaked signing key breaks this proof. C cannot independently distinguish an out-of-ring forged historical candidate from a genuinely signed committed credential. The owner explicitly accepts this additional targeted revocation DoS risk. A future requirement to prevent it would need a new evidence/architecture review; do not claim C solves that threat without storing evidence.

## Validation and generation classification matrix

Order: bounded size/grammar/canonical validation → known allowlisted key → constant-time MAC check → Session locator lookup by now-authenticated ID → transactional inner Session GCRA reservation → User fence/current User/Session/expiry/epoch eligibility → generation/digest classification. All limiter keys precede business writes; admitted rejection outcomes commit the request spending before error mapping. The cheap outer IP admission precedes HMAC/DB resolution after syntax/browser guards. No Session ID/generation supplied by an unauthenticated token may cause a target lookup, per-session budget charge or revocation. Actual MAC/digest comparisons use equal-length buffers and timingSafeEqual; [Node crypto](https://nodejs.org/docs/latest-v22.x/api/crypto.html) notes surrounding code also needs care. No raw credential logs on rejection.

Assume active User/Session and stored epoch=1/currentGeneration=43:

| Presented credential | Classification / HTTP | State/cookie effect |
| --- | --- | --- |
| Malformed/oversized/noncanonical fields or out-of-range number | 401 REFRESH_TOKEN_INVALID; raw reason stays internal safe category | No target lookup/revoke; no cookie mutation from refresh error |
| Unknown/removed/retention-expired keyId or invalid MAC | 401 REFRESH_TOKEN_INVALID | No target lookup/revoke; never fetch arbitrary keys |
| Valid MAC for nonexistent Session ID | 401 REFRESH_TOKEN_INVALID | No other Session affected |
| Current epoch, generation 43, digest matches | Current credential; transaction may rotate to 44 and return 200 | One committed successor, sliding full expiry or capped onboarding expiry; cookie only after successful commit/sign |
| Current epoch, generation 43, digest mismatches | Authenticated but unknown current candidate → 401 REFRESH_TOKEN_INVALID | No rotation, revoke or security-compromise alert; key possession alone doesn't bypass digest |
| Current epoch, generation 42, ring digest matches, now≤original consumedAt+5s | Proven recent superseded credential → 409 REFRESH_CONFLICT | No new credentials, no revoke, no Set-Cookie/clear |
| Current epoch, generation 41 or older, matching ring entry still within its **own** grace | Same 409 conflict, independent of lastRotatedAt | No mutation; later rotations do not extend that entry's grace |
| Current epoch, any lower generation, matching ring entry but now>entry.consumedAt+5s | Proven reuse → 401 REFRESH_TOKEN_INVALID after targeted transactional revoke | Affected Session + unique compromise event only; no unrelated Sessions; security send after commit |
| Current epoch, lower generation present in ring but digest mismatches | Unknown candidate → 401 REFRESH_TOKEN_INVALID | No revocation; detects an inconsistent/forged candidate within evidence horizon |
| Current epoch, lower generation outside recent ring, valid retained-key MAC | Proven superseded credential **only under C1 issuance invariant**; outside grace by complete-ring guarantee → targeted revoke, same safe 401 | No credentials/cookie mutation; retained-key forgery DoS remains a documented weakness |
| Valid MAC, previous epoch 0 (syntactically invalid) or an earlier valid epoch after P6 upgrade | Invalid epoch → 401 REFRESH_TOKEN_INVALID | Never escalate or misclassify as current-epoch theft; no revoke from old epoch |
| Valid MAC, future epoch/generation (44 or greater here) | Unexpected candidate → 401 REFRESH_TOKEN_INVALID | No revoke; safe diagnostic for backend/key incident, not client-visible details |
| Expired/revoked Session or inactive/missing User, with authenticated token | Safe expiry/revocation/account policy error, no credentials | Never restore active state; retain existing neutral missing-account policy and no duplicate compromise alert |

Refresh failures in this approved matrix leave the cookie untouched; explicit logout/current-session revocation may clear it with the approved profile. Grace endpoints are inclusive at consumedAt+5s as initially specified; tests pin this boundary. An error response must not accidentally roll back a committed compromise revocation/security event; return a transaction outcome then map it to HTTP outside the callback.

## Grace with several rotations in five seconds

A single previousTokenDigest+lastRotatedAt is insufficient. At t=0 consume generation 40, t=1 consume 41, t=2 consume 42; at t=4, 40/41/42 must each conflict, using consumption times 0/1/2. At t=5.001, generation 40 is outside grace even if 42 was consumed at t=4.9. lastRotatedAt cannot grant every older generation a fresh five seconds or distinguish these cases.

With initial session GCRA 6/minute (T=10s), B=2, at most two rotations fit in five seconds; the three-consumption example needs a larger configured burst. It remains an important regression scenario for policy changes. A conservative bound for accepted rotations in a grace window W is B+ceil(W/T), giving 3 entries at initial settings (slack at the exact boundary). Use the approved G=8 entries as bounded headroom, not an unconditional rate allowance. Configuration must validate capacity against all admitted rotation paths, not just refresh requests; scope elevation isolates epochs instead of appending old-epoch grace.

Each successful rotation atomically prunes entries with consumedAt+W<now, appends the just-consumed generation/digest/time, and keeps **all** still-live entries. Never blindly `$slice` away a live entry. If a full ring cannot retain the new entry, reject/defer before consuming current credential, with safe 429+Retry-After to the earliest safe removal. This fail-closed capacity safeguard and G=8 are approved D12 requirements. It protects correctness during unexpected mixed-policy deployments/time skew. Reducing ring capacity/grace or increasing rate requires reviewed deployment compatibility; do not drop evidence on configuration reload.

Absence from a complete live-grace ring then proves a committed older credential is not inside grace, without retaining every old consumption time. Use the same authoritative MongoDB time source throughout admission, pruning, append and conflict comparison; admission and actual guarded consumption are sequential observations, not one frozen timestamp. consumedAt is the server timestamp of the successful guarded consumption update, not HTTP response receipt; transactional commit latency can shorten the client-observed remainder. The approved grace origin is this individual consumption timestamp; pin bounded transaction/clock behavior in implementation/tests. A requirement for a full five seconds after commit acknowledgment would need a separately reviewed timestamp/finalization mechanism; do not silently claim response-relative grace. No response-relative extension or timestamp reset on subsequent rotations is permitted. Time regression handling must be conservative; clock uncertainty cannot shorten a valid grace into false revocation or extend grace indefinitely. If bounded reliable time cannot be established, deny without revoke and expose safe operational health failure rather than guess. Server-clock monitoring/failover/time-step tests remain required.

Alternatives: enforcing a ≥5-second minimum rotation interval would make a previous-only record sufficient but changes approved burst/availability behavior; not recommended. Authenticated issue timestamps are not consumption timestamps and do not identify whether/when a committed rotation happened. Stateless timing claims cannot replace the grace ring. Ring capacity is bounded by safe admission; do not weaken reuse classification just to simplify storage.

## Atomic rotation, cross-document fences and retries

[MongoDB atomicity](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/) supports one guarded Session update matching _id, credentialVersion, currentGeneration, currentTokenDigest, active/revoked predicates and current expiry. Replace digest/keyId, increment generation, append/prune grace metadata and advance lastRotatedAt/lastRefreshedAt/full idle expiry together. A losing concurrent update matches zero; it must reread authoritative state and classify the submitted old credential, never write its own successor or return a stale candidate. This avoids dual current credentials inside Session.

That local atomic update does not serialize against User suspension. Approved V1 integration uses a Mongo transaction: one aggregated inner policy reservation bundle → guarded User sessionMutationVersion write (active/current eligibility) → Session predicate/CAS → commit, all in the established User→Session lock order and deterministic rate-key order. Every account-status/eligibility mutation must use the same fence. No need to remove transactions solely because refresh state fits one document; storage/query/TTL savings remain.

OTP success creates/resolves User, consumes challenge, inserts initial Session state, reserves rate limits and creates sign-in event in one transaction. Onboarding completion requires matching restricted Bearer+refresh, guarded User/profile update, same Session epoch+scope upgrade and new commitment; generation resets to 0 **within the new epoch only**, old ring cleared without treating old epoch as reuse. Session ID/name/createdAt/managementAllowedAt survive; no new slot. Revoke others and current logout keep existing ownership/cooldown/current-credential checks; valid MAC/historical generation is not a logout authorization shortcut. All membership/status changes share User→Session order; request-time JWT checks still read current User/Session and reject newly revoked state.

For historical reuse, perform current epoch/state check, targeted Session revoke and unique Session+kind Security event atomically under User/Session fences; no alert for unknown/future/mismatching candidate. Network email occurs after commit and cannot roll back revoke/login. Repeated reuse or transaction callback retries cannot duplicate events/delivery reservations. Normal refresh creates no new-sign-in notification. Approved 30-day event/ledger retention is unrelated to token/key history.

Use majority write concern and an appropriate consistent transaction snapshot; treat [driver transaction retry categories](https://www.mongodb.com/docs/drivers/node/current/crud/transactions/#transaction-errors) distinctly: whole-transaction retry for transient abort, commit retry for unknown commit result. Bound total attempts/time; retain only the winning attempt's unsigned body. No external side effects/MAC emission within callback. Unresolved outcome produces no successor cookie/JWT; do not claim a failure means rollback. Commit success followed by signing crash/key-unavailability/HTTP loss strands current commitment and may require OTP, exactly as lost rotation response; don't recover raw secret from digest. The extra post-commit signing failure point is a C availability cost.

A majority commit acknowledged before HMAC is the release gate; do not rely on a later GET of “same generation” without exact commitment/key/operation ownership, or on mutable “last attempted” variables. A failover/restore which loses acknowledged state breaks provenance and needs incident handling. An independent observer can test that two valid successor responses never exist for different candidate bodies at one Session/epoch/generation; no implementation proof is claimed in this planning session.

## Approved signing-key lifecycle

Dedicated refresh HMAC key, independent from JWT, OTP key ring, rate pseudonym key and Resend API credential; ≥32 random bytes/key/environment. One active signer and bounded verification-only retired keys. With HMAC, “verification-only” is an application/operator restriction, not cryptographic separation: possession of a verification secret also permits computing MACs, which is why a retired-key leak still matters. `r1` fixes HMAC-SHA-256; keyId chooses only an allowlisted key, never algorithm or remote key discovery. Canonical parsing and equal-size MAC/digest buffers are mandatory. Do not expose the refresh key to a browser or operator provisioning command that doesn't need auth runtime settings.

Rotate the active signer every **90 days**, retain retired verification keys for **35 days after the last permitted signing/emission time**, with a normal maximum of two overlapping keys (explicitly cap emergency/staged overlap at three). These intervals are approved D12 policy. Stage new verifier to all instances before switching active key; bound in-flight operation/signing deadlines and retire old signer after that drain. Record operational last-signing cutoff; do not restart its retention on every validation or backend restart.

At normal refresh, migrate current keyId to the current signer and commit the new commitment before post-commit signing. A credential under the retired key can remain current for at most its 30-day inactivity horizon after the final old-key issuance (onboarding ≤24h). Keeping the verifier 35 days covers that validity plus operational slack, provided cutoff, clocks and deployment assumptions hold. An inactive client returning before expiry and key retirement can refresh/migrate; one returning after its session expiry needs OTP. Continuing active full Sessions can persist indefinitely under successive keys without an absolute session deadline.

After an old key is removed, its credentials are unknown-key → invalid, no Session lookup/revocation or claim of proven historical reuse. A valid current key's historical tokens can be recognized while that key remains available; coverage is **key-lifecycle bounded**, not a universal fixed 7/30-day or infinite window. Retained Session/epoch state is also necessary. Operators must not delete a verifier while a current credential can still depend on it unless deliberately forcing reauthentication. Missing verifier configuration is a deployment incident, not permission to accept unsigned tokens or change epoch on the fly.

Emergency refresh-key compromise: stop old signing, deploy a new independent key and **remove compromised verifier immediately**, sacrificing historical recognition under it. Approved incident containment revokes Sessions whose currentRefreshKeyId is compromised (and any Sessions in an uncertain exposure set); if scope cannot be established, revoke all sessions with an explicit incident authorization. Expired Access JWT is not the control: protected checks see revocation immediately. Force fresh OTP for affected Sessions; do not offer old compromised-key refresh as a recovery shortcut. Sessions already migrated to clean keys need not be revoked solely because an old historical key was compromised if the incident scope is confidently isolated. Otherwise broader revocation is justified and must be disclosed. This is incident revocation for compromise, **not session-limit eviction**. Support cannot bypass 20 slots.

Key-only compromise cannot synthesize the random body matching a current commitment; however it can forge an authenticated lower generation for a known Session/epoch and trigger targeted revoke if historical digest is out of the ring. An attacker who doesn't know a Session ID still faces guessing/correlation limits, but ObjectId is not an authentication secret. Key removal prevents that attack under the removed key and also loses genuine historical detection. Retaining compromised verifiers to preserve reuse coverage is not safe. Never promise indefinite detection and bounded key retention simultaneously.

## Compromise matrix

“DB contents” below means **read-only snapshot**. A database writer can replace digests, scopes/status/admin/epoch and session metadata; A/B/C all rely on DB integrity. Full backend compromise includes access to live raw credentials and multiple keys and is outside key-only defenses.

| Compromise | A/B digest-only opaque credentials | C1 authenticated sequence |
| --- | --- | --- |
| Read-only Mongo contents | Random 256-bit secret cannot feasibly be recovered from digest; identities/operational metadata may leak | Same current-secret preimage protection; exposed Session ID/generation/epoch assists targeted DoS if refresh key is later compromised; ring digests aren't raw tokens |
| Refresh HMAC key only | No such shared refresh signing authority in basic A/B | Cannot bypass matching current digest or login with invented random secret; can forge old authenticated generation and cause targeted revoke if ID/epoch known and outside ring; can produce invalid future/current candidates but those must not revoke |
| JWT signing key only | Forged access claims can target a known active Session/User within server-side constraints; serious access compromise, no raw refresh recovery | Same. Current Session checks do not make stolen JWT key harmless; access claims don't prove code issuance once signing authority is lost |
| OTP HMAC key only | Live codes derive if challenge inputs are known; can threaten institutional proof/new sessions subject to limits | Same. Does not derive random current refresh secrets or refresh MAC key |
| Current raw refresh token | Can refresh as bearer until one party rotates; later replay follows grace/reuse | Same; MAC doesn't bind token to the genuine device or stop a bearer thief |
| Historical raw credential | Exact retained A/B digest permits revoke outside grace; evicted/expired record unknown | Retained-key same-epoch C1 token permits revoke outside grace under provenance assumptions; unknown key/old epoch cannot revoke |
| Refresh key + read-only DB | Not applicable to basic A/B (a different credential/key compromise would be needed) | Strong targeted revocation DoS across known current epochs; current random commitment still prevents invented current-token authentication |
| Full backend compromise / DB write | Live credentials/privileges can be stolen or rewritten; containment/reauth required | Same, plus signer provenance cannot be trusted. A MAC is not a defense against the backend authorized to compute it |

`currentTokenDigest` is essential in C. Without it, a refresh-key holder could mint current-generation tokens for any known Session and authenticate. It also distinguishes competing unsigned candidates and validates the committed random secret. HMAC alone is not enough even if it saves a token-history collection. Conversely, current digest cannot authenticate every historical candidate once that digest has been discarded: the extra key-only DoS risk is real, not solved by retaining just current digest.

## Product compatibility checklist

C1 changes backend refresh representation, not browser API transport or product permissions. It remains a stateful refresh credential, not a stateless access JWT. Keep 15-minute memory-only Access JWT, 30-day sliding full inactivity with no absolute full lifetime, fixed 24-hour onboarding, hard 20 active sessions/no eviction or bypass, first-registration/post-onboarding management and subsequent 24-hour cooldown, same Session identity across rotations/elevation, current Session/User checks on every protected request, logical current/specific/revoke-others operations and security events/email. Old epoch credentials are invalid without false theft classification. No Redis, plaintext token storage/recovery, localStorage/sessionStorage or raw refresh-token sharing across tabs.

P7 single-flight/Web Locks/BroadcastChannel reduces accidental concurrent refresh but C must work without it. A consumed token never yields a successor, even during grace. 409 never sets/clears cookie. Lost response can require OTP and strand a slot until expiry/authorized revoke, with no automatic older-session eviction. C's MAC cannot recover the random secret from commitment. Session scopes/cooldown/name/createdAt do not reset at rotation/key migration. Same-host cookie and Origin/header rules stay as approved.

## Required correctness and security test matrix

All tests below are **future requirements**, not tests written/run in this session. Unit cases use synthetic keys/Fake Email and no network/DB; integration uses existing guarded, run-owned replica-set fixtures. No automated real mail or production target. Use controlled time and explicit policies rather than relying on scheduler sleep.

| Case | Required assertion |
| --- | --- |
| Valid current credential | Exactly one generation increment/commitment replacement; same Session timestamps/permissions preserved; expiry renewed only per scope |
| Current digest mismatch with valid MAC | 401 invalid, no successor/revoke/compromise event; current state unchanged |
| Invalid MAC / unknown key | No Session lookup or targeted mutation; fixed safe error, no cookie write |
| Malformed/oversized/noncanonical encoding | Reject before HMAC/DB; base64url unused bits, leading zeros, whitespace, field count and size checked |
| Fabricated Session ID / other environment audience | Bad MAC rejected before lookup; correctly authenticated unknown ID is invalid without side effects |
| Future generation / future epoch | Invalid; no revocation or scope change, even with test-generated valid MAC |
| Previous credential epoch | Invalid after P6 elevation, no false compromise, no new-epoch authority |
| Generation numeric boundaries | 0 first; max accepted for parse/current logout but no overflow rotation; reject max+1/negative/exponent/fraction/non-safe values; no wrap |
| Historical token within its original five seconds | 409, no credentials/Set-Cookie; repeated conflicts don't change consumedAt/expiry |
| Replay outside grace | One targeted revoke+Security event; other Sessions unaffected, committed rejection outcome survives HTTP error mapping |
| Multiple rotations inside grace | At configured larger burst create 40→41→42→43 within five seconds; replay each consumed credential inside/outside its own deadline correctly |
| Complete ring / policy change | Never evict live grace; configured capacity bound verified; full ring safely defers rotation; no weak fallback |
| Immediate concurrent refresh | Barrier-release many requests with one raw token: one committed successor, remaining requests conflict/rate-limit/deny appropriately; never two current bodies |
| Stale delayed request after several rotations | Uses original consumption timestamp, never lastRotatedAt for all generations |
| Concurrent revoke + refresh | User/Session lock order; either refresh linearizes first then revoke invalidates successor, or revoke wins and refresh cannot restore; newly initiated protected calls reject revoked Session |
| Concurrent account suspension + refresh | Same User fence; no refresh commit ordered after suspension can authorize inactive User; no local Session-only “eligibility check” bypass |
| Rollback / losing concurrent candidate | Signer invocation count zero for losers/aborts; no signed uncommitted credential; successful retry signs only exact winning commitment after confirmed commit |
| Valid-MAC uncommitted lower candidate counterexample | Negative threat-model test shows naive C would falsely revoke outside ring; C1 production issuer must make this artifact unreachable. Treat deliberate key-assisted fabrication as compromise, not claim MAC proves its commit |
| Ambiguous commit | Unknown-commit retries same commit within bound, never a second logical rotation; unresolved result emits no MAC/JWT/cookie; if commit succeeded, stored state may advance and require OTP |
| Post-commit signing failure / lost HTTP response | No plaintext recovery/reissue on consumed token; bounded grace then OTP/proven reuse behavior; original inaccessible Session counts against 20 |
| Normal key rotation | New tokens use new key; eligible old-current token migrates; verifiers retained through cutoff+validity, old historical recognition ends explicitly on key removal |
| Emergency refresh-key compromise | Forged old-generation DoS demonstrated with known Session/epoch; removed key rejected without target lookup; containment revokes affected Sessions and requires OTP |
| Expired/revoked Session or inactive User | No successor/no expiry resurrection; known terminal state mapped safely |
| Many rotations/storage invariants | Thousands of sequential test rotations: one Session/current commitment, bounded ring≤G, no refreshTokens rows in C, no raw token persistence; correct generation progression/key/epoch transitions |
| Session creation/elevation concurrency | Hard 20 invariant and one first-registration outcome retained; P6 same-Session upgrade atomically isolates old credentials and preserves managementAllowedAt |
| Security-event/delivery retry | One event per Session+kind and one logical delivery attempt; mail failure doesn't roll back success/revoke, no normal refresh sign-in alert |

For successor uniqueness, store all returned candidate bodies in test memory, query committed Session outside transactions, assert only one equals the committed current digest, and exercise real refresh with each returned credential. Check database state and signer call order, not just HTTP response counts. Use deliberate pre-commit rollback, write conflicts, revoke/suspend barriers and bounded fault injection for unknown-commit categories. A post-revoke successor might have been valid briefly **before** revocation; assertions must respect linearization rather than demand impossible retroactive cancellation. Unit mocks alone cannot prove Mongo concurrency.

## Final approval and implementation gate

D12 is approved: hardened C1, canonical body commitment without MAC, post-confirmed-commit signing, unsigned/unissued outcome on unresolved commit, eight-entry non-evicting grace ring, five seconds from each consumption timestamp, dedicated HMAC-SHA-256 signing ring, 90-day signer rotation, 35-day retired verification retention after final permitted signing, next-refresh key migration, emergency incident revocation/OTP and no extra metadata encryption. The accepted targeted revocation DoS risk, finite historical recognition after key retirement, issuance proof, classification matrix and test obligations above remain binding. All earlier Session lifetime/limit/cooldown/scope rules remain unchanged, including no absolute full-session lifetime.

D18 is approved: retain/rework GET /api/users/me in P5, implement PATCH /api/users/me in P6, and remove legacy PUT/DELETE /api/users/me at P5 backend cutover. No password compatibility or database migration; backend/tests remain runnable and frontend builds while legacy auth may temporarily fail until P7.

There is no remaining D12/D18 architecture blocker. The 17-iteration [implementation plan](IMPLEMENTATION_PLAN.md#p5---institutions-otp-authentication-jwt-and-sessions-planned) preserves ordinary implementation dependencies: 06A.1 establishes validated settings/contracts (including the now-selected independent refresh key ring), 06D.1 builds Session/current-credential contracts after identity/OTP prerequisites, and 06E.1 implements rotation after Session/JWT/email foundations. Do not create a historical refreshTokens model or a temporary alternate store. 06A.1 is ready for a separate coding session; it is not started by final architecture approval. Deployment-specific proxy/origin/sender values, private secrets, operational housekeeping margins and later phase contracts remain ordinary scoped implementation/deployment work, not reopened D01-D18 decisions.

## 06D.1 implementation checkpoint

The approved initial generation-zero body/commitment, Session-contained state and post-confirmed-commit issuance gate are now implemented as an unmounted foundation; see [SESSION_CREATION.md](SESSION_CREATION.md). Canonical MAC audience is environment + ':' + validated access audience; concrete commitment domain is UniCon/refresh-commitment/r1 followed by NUL, that audience, NUL and the exact canonical first six fields. A fixed independent vector is tested. Raw candidate body remains private/transient; no MAC before commit, no signing after unresolved outcome, and no caller-accessible finalize/recovery path. Bounded post-commit key/deadline failure leaves a counted Session without an issued credential.

This does not mark rotation, consumer/classification matrix, live grace pruning, key migration/incident execution or P6 epoch elevation as implemented. Initial-only helpers reject nonzero generation/new epochs; 06E.1 must implement the general canonical parser/consumer without weakening the approved matrix. Existing 90-day/35-day key lifecycle, eight-entry non-eviction rule and finite historical recognition remain binding. No separate refresh-token collection or Session cleanup TTL was added.

## 06E.1 implementation clarification

Hardened C is now implemented internally/unmounted; see [REFRESH_ROTATION.md](REFRESH_ROTATION.md) for concrete APIs, admission spending and key rollout. All C1 issuance invariants, the classification matrix, compromise limitations and test obligations above remain binding. Creation and rotation share an attempt-scoped candidate gate: confirmed commit plus majority committed-current proof precede private HMAC emission. No separate token-history collection, Session schema expansion or public finalization/recovery API is introduced.

Admission records its earlier MongoDB reservation time. Fresh in-transaction DB time classifies grace, and one $$NOW at the actual guarded Session update controls expiry predicates, pruning/append, consumedAt/lastRotatedAt/lastRefreshedAt and new full idle deadline. This preserves the actual-consumption grace origin while preventing expiry during a paused transaction from being ignored. Detectable clock regression/history inconsistency denies availability without revocation; synchronized DB clocks and failover monitoring remain operational prerequisites. Complete live-ring evidence depends on trusted writers/storage, not protection against arbitrary database tampering.

Refresh-specific configuration explicitly distinguishes staged:true verifiers from retired lastSignedAt verifiers; active keys permit neither. Maximum three includes staging. The 90-day rollout, bounded emission drain and actual final-signature cutoff remain operator responsibilities. Retired recognition ends strictly after cutoff+35 days, even if the key remains configured. No scheduler, incident command, actual fleet rotation or emergency provisioning was performed. Historical recognition never survives removal of its verifier by implication.

Local regression evidence: 343 database-free tests and 96 guarded integration scenarios, including fresh transient candidates, unknown commit/no emission, concurrent one-successor rotation, multiple individual grace entries, no live eviction, retained-key migration/DoS limits, event rollback and revocation/suspension/activity races. Passing these tests is not fleet clock/key operational acceptance, load evidence or HTTP cookie integration.

06E.1 post-review issuance correction: the monotonic guard extends beyond the majority-current proof/HMAC through final authorization reads and JWT signing/return. Conservatively account for the full authorization interval against the DB-derived Session deadline, keep the original DB timestamp for JWT iat/exp and reduce reported expiresIn by elapsed time; delayed facts cannot return already expired credentials. The guard is time-only, not an alternate candidate signer/finalizer. C1, unknown-commit behavior, individual grace boundaries and post-commit counted-slot failures remain unchanged. Known inactive/verifier-expiry rejections after admission now commit spending; malformed facts/storage/time uncertainty still roll back. See REFRESH_ROTATION.md for correction evidence (344 unit/102 integration) and observation-race limits.
