# Internal P5 Access JWT and current-state authorization — 06D.2

Status: implemented and unmounted. Active app/router composition still uses legacy password JWT/middleware. This foundation adds no endpoint, cookie consumer, profile completion, notification or frontend change. 06E.1 now supplies a separate unmounted refresh consumer. Test harness routes are isolated correctness fixtures, not published APIs. No private environment, production/development database, real email or deployment was used. Existing JWT secret/issuer/audience and typed policies are injected; no new dependency or configuration surface is introduced.

## Modules and contracts

| Module | Responsibility |
| --- | --- |
| modules/auth/access-token.ts | Exact P5 claims, HS256 issuance/cryptographic verification and explicit trusted-time validation |
| modules/sessions/sessions.auth-facts.ts | Narrow Session projection/validation, authoritative DB time, current ownership/scope/epoch/deadline checks and conditional activity |
| modules/users/users.auth-facts.ts | Inclusive current account projection and existing active-account/role policy, plus explicit onboarding state |
| middleware/session-authenticate.ts | Complete validation before publishing req.accessAuth, req.authSession and DB-derived req.actor |
| middleware/session-scope.ts | Full-resource and other-session-management gates, with strict matching-context checks |

Import/construction performs no environment/DB/network I/O. ready verifies existing explicit Session indexes; it never provisions them. Only readiness metadata is memoized; no User/Session security state is cached. Ordinary requests read narrow Session and User facts once each; exceptional lost-touch predicates can reread Session once. No request-time User fence or transaction is added for ordinary bearer authentication. Sensitive mutation transactions still require their approved current predicates and User → Session lock order.

Legacy req.auth and its types remain unchanged. New P5 contexts are separate, with no permissive union, fallback or token-email/admin authority. req.authSession.observedAt is trusted DB authorization time, not a user-supplied timestamp. Missing/mismatched required context is INTERNAL_ERROR. Runtime application routing is not switched until 06G.1.

## JWT rules and time

Claims are exactly sub/sid/purpose/credentialVersion/iss/aud/iat/exp. IDs are canonical lowercase 24-hex, purpose is onboarding/full, epoch is integer 1..2^32−1 and NumericDates are nonnegative bounded integer seconds. Mutable email/admin/status/profile claims, legacy id, and unapproved nbf/jti are rejected. Header must be canonical bounded HS256/JWT without unknown key/algorithm parameters. No algorithm negotiation, remote keys or keyId lookup is performed. Tokens are bounded to 8192 bytes; base64url must re-encode canonically without padding.

Cryptographic verification fixes HS256 and exact configured issuer/audience. Strict Zod shape plus exp > iat and exp−iat ≤ configured maximum (currently 900s) apply on verification, not just issuance. Temporal validity is completed against the trusted DB sample: future iat has zero implicit leeway and exp at/before floor(now/1000) is expired. Signature/algorithm/issuer/audience/shape/lifetime failures cannot gain an expired-valid-token classification. No client clock is used. The JWT library's automatic server-time expiration/nbf checks are disabled for this explicit DB-time phase; unknown nbf remains forbidden by the strict schema. verify alone is not the request authorization path: middleware completes time and current-state checks before publishing any context.

Issuer takes trusted current identity/scope/epoch/time/effective deadline, signs exact serialized claims using jsonwebtoken and returns accessToken/expiresIn/scope. Explicit JSON payload preserves NumericDate zero rather than letting the library replace a falsey iat with web-host time. Expiration is min(floor(DB now/1000)+900, floor(applicable Session deadline/1000)); no positive-lifetime token is issued if rounding leaves zero seconds. Full Sessions use idleExpiresAt; onboarding uses the minimum of idle and fixed onboarding expiry. expiresIn is conservatively floored from exp minus the precise trusted DB instant, never rounded above the remaining duration (it can be 899 for a 900-second NumericDate interval). No token is issued when less than one whole second remains. Actual HTTP assembly/issuance belongs after confirmed business commit in 06F.2; rollback/unresolved outcomes must not call the issuer. The standalone component adds no alternate credential-recovery endpoint.

load accepts the narrow Session identity (sub/sid/purpose/epoch), allowing trusted post-commit issuance composition without fabricated timestamp claims. Middleware only passes cryptographically verified claims. Future trusted coordinators must establish their own identity/commit proof before loading for issuance; the loader is not a public login primitive. JWT signing-key rotation invalidates old access signatures; independent refresh Session recovery/migration remains later scope.

## Narrow current facts

Session projection: _id, userId, scope, credentialVersion, createdAt, lastActiveAt, idleExpiresAt, onboardingExpiresAt, managementAllowedAt and revokedAt. observedAt is added by Mongo $$NOW, never persisted by authorization. A dedicated schema validates this projection; do not reuse full SessionRecord validation and thereby fetch refresh fields. No currentTokenDigest, currentRefreshKeyId, recentConsumptions, generation, refresh timestamps or token material is read.

User projection: _id, email (existing CurrentActor contract), status, admin, onboardingCompletedAt. No hash/password/qrToken, Session fence, first/last name/avatar or unrelated profile content is read. Actor roles/status are current DB values; token flags cannot override them. Missing/deleted User uses existing ACCOUNT_UNAVAILABLE, suspended/unknown state or malformed admin uses ACCOUNT_INACTIVE; malformed P5 identity/onboarding fields safely deny availability. Full Session requires completed onboarding. Another Session completing User onboarding does not implicitly upgrade an older onboarding Session; scope/epoch remain authoritative.

Session id/User ownership, current scope/purpose and epoch must match the credential. Revoked/missing/expired state is denied even with a valid JWT signature. Date corruption/future activity/creation fails closed. These are current-state observations, not a cross-document serializable snapshot: a request whose Session observation preceded revocation may already be in flight. Subsequent requests starting after committed revocation observe it and fail. Event ownership/sensitive mutation semantics are not strengthened implicitly by these ordinary reads.

## Historical onboarding deadline compatibility

All existing consumers were inspected: record refinement in sessions.model.ts, active count in sessions.service.ts, management permission in sessions.policy.ts, Mongoose field/default and creation rules. New full creation still defaults onboardingExpiresAt=null; onboarding creation still stores its fixed 24-hour deadline. A future P6 elevation may preserve that original Date as history for full scope. A valid retained Date is after original createdAt; it need not be in the future when scope is full.

Full Sessions with past retained deadlines remain valid, count toward the hard 20, obtain ordinary management permissions after cooldown, issue up-to-15-minute JWTs and permit ordinary activity. Only onboarding scope is limited by onboardingExpiresAt. No P6 completion/elevation code is implemented; tests use explicit synthetic storage transitions to check the foundation. Expired/revoked Session exclusion, User fence/no eviction and original sign-in/cooldown rules remain unchanged.

## Scope and error matrix

| Operation / boundary | Onboarding | Full |
| --- | --- | --- |
| Current User/me and own Session list | Permitted under current eligibility | Permitted |
| Current Session rename/revoke | Permitted; target ownership required by future service | Permitted |
| Existing resource/admin features | ONBOARDING_REQUIRED, even admin=true | Permitted; current admin/owner policies still apply |
| Manage other own Sessions | Restricted | Requires managementAllowedAt at/before DB observedAt, plus future target ownership |
| Complete onboarding | P6 requires restricted Bearer AND matching refresh proof | P6 contract, not implemented here |
| Refresh/logout | Separate cookie credential handlers; no mandatory valid Access JWT | Same; expired Access JWT must not block cookie-based logout |

No own/other target handler is mounted in this iteration. Self-target rules/unknown-versus-foreign IDs belong to 06E.3; gates do not replace ownership checks. Admin never bypasses onboarding or Event ownership.

Validation/error precedence: absent/malformed Bearer and cryptographic/claim checks first; then Session ownership/scope/epoch/revocation/deadlines and current account; then Access JWT time; then optional due touch/current-state recheck; contexts only after success. Thus a revoked Session or inactive account takes its state error ahead of otherwise expired JWT time. This avoids treating invalid server sessions as ordinary access-expiry recovery. Missing Session maps to SESSION_EXPIRED for bearer auth, distinct from management target SESSION_NOT_FOUND. Wrong ownership/epoch/purpose maps ACCESS_TOKEN_INVALID. Expired genuine access on a still-eligible Session maps ACCESS_TOKEN_EXPIRED; forged expired credentials never do. Store/required touch failure maps AUTHENTICATION_UNAVAILABLE, with no raw driver/token data. Future frontend must refresh only under its explicit policy, never every 401.

## Activity safety and linearization

Skip activity writes while loaded lastActiveAt is newer than now−configured interval (minimum 300s). A due update is one atomic conditional update matching current _id/userId, purpose/scope, credentialVersion, unrevoked state, createdAt ≤ DB time, idleExpiresAt > DB time and (onboarding only) fixed onboarding deadline > DB time. The due predicate uses current stored lastActiveAt and DB time at WRITE, not a read→save decision. Only $set lastActiveAt=DB time occurs. There is no expiry renewal, refresh state write, epoch/mutationVersion increment, management cooldown reset or full-document overwrite.

At simultaneous boundary requests, exactly one modifies the timestamp. A zero modification triggers one narrow Session reread: a winning fresh touch is harmless; revoked/expired/changed epoch/purpose is rejected. An unexplained still-due state fails availability rather than pretending authorization succeeded or spinning. User is not reloaded and no secret fields are fetched during this exceptional check. Touch errors fail closed; no memory fallback or cache is introduced. Context continues to describe the initial authorization observation, not a fabricated fresh activity snapshot.

If revoke/expiry/epoch/scope change wins before a due touch, timestamp is not modified. If touch wins first, later revoke remains authoritative. Concurrent same-epoch refresh state mutation is neither copied nor overwritten; normal generation/digest rotation does not invalidate a same-scope/epoch Access JWT. A not-due request already observed eligible before concurrent revocation cannot retroactively cancel that revocation/in-flight work; it performs no activity mutation. Ordinary User suspension races remain subject to observation timing; transactional sensitive commands must revalidate/fence separately.

## Evidence and limits

Unit tests cover exact mandatory claims, signature/algorithm/issuer/audience/lifetime, future iat, canonical malformed encoding, verified-versus-forged expiry, epoch-zero NumericDate issuance, scope/admin/cooldown/missing-context gates, original historical deadline, inclusive query projections, safe storage failure and factory isolation. Guarded DB tests exercise actual persisted User/Session facts, current role/status changes, historical deadline in schema/count/management/JWT, old restricted epoch, simultaneous touches, revoke/expiry/scope/epoch between read and write, unchanged stored fields and concurrent synthetic refresh state. Synthetic fixtures preserve real unique indexes (including legacy qrToken) and existing guards; no real email is sent.

06E.1 now implements unmounted rotation/key migration/grace/reuse and post-commit Access issuance in REFRESH_ROTATION.md; ordinary Bearer projections/touch remain unchanged. OTP/current credential orchestration, logout/revocation/Session handlers, frontend memory-token restoration, P6 completion and HTTP cutover remain later iterations. No dependency, lockfile, CI, environment-key or database-provisioning change occurs. Passing correctness tests is not production/load acceptance or a promise of cross-document global serializability.

06E.1 post-review composition correction: the refresh caller now bounds the entire auth.load duration and subsequent JWT signing with its request-local monotonic issuance guard. It uses that elapsed interval conservatively for final Session expiry checks and reported expiresIn without advancing the DB-derived JWT iat. Ordinary Bearer middleware/projections/touch behavior are unchanged; this is not a serializable cross-document snapshot or cancellation of already in-flight work. See REFRESH_ROTATION.md.

06E.2 Step 3 reuse: parseSessionAuthorization/requireSessionAccountScope and validateSessionAccount are now extracted pure helpers used by both ordinary authorization and User-fenced command transactions. Ordinary projections, error order and activity behavior remain unchanged. Commands verify raw JWT cryptographically and repeat current state/JWT time under the fence; they do not trust stale request context as mutation authorization. Shared canManageOtherSessions gates other/bulk. Self binds JWT expiry to its guarded mutation and does not demand active state after revoking itself; other/bulk revalidate before callback success. See SESSION_COMMANDS.md; cleanup logout policy is not reused.
