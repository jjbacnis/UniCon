# P6 Profile and Onboarding contracts

Status: 6A is owner-accepted at 069153d (CI 49804999859); 6B is owner-accepted at 47eca11, all three jobs successful in [CI 49813114523](https://github.com/jjbacnis/UniCon/actions/runs/49813114523) (owner-reported). 6C implements mounted GET/PATCH self-profile management and is pending owner/remote CI review. All three approved P6 stages are implemented; final P6 acceptance awaits 6C review. P5 remains owner-accepted 17/17 at 71cafe7 (CI 49801613573). No frontend, provisioning, migration, deployment or photo storage work is included.

## Reviewed boundaries

The owner approved three stages (6A contracts, 6B completion, 6C profile/privacy), self-profile-only P6, private profile/optional fields Only me/presence hidden defaults, one verified Institution, and separate elevation of each existing onboarding Session. Foreign-profile reads, identity previews and friendship/blocking-dependent enforcement stay P10. Preferences never grant access by themselves. There is no permissive visibility helper or public profile endpoint. Profile Everyone means authenticated users only.

Email/institution/emailVerifiedAt, account status/admin, onboardingCompletedAt, IDs, timestamps and internal versions are not client-writable. Avatar remains an optional read-only existing identity DTO field; no arbitrary remote URL assignment/upload/crop endpoint. Default avatar is sufficient to complete onboarding. No new required education, age, country or photo prerequisite.

## Fields and representation

First/last name remain top-level User fields. Other optional extensions are top-level birthday/bio and three bounded embedded objects: education, lifestyle, privacy. Keep these in the existing User collection; no separate profile/Education collections or indexes are needed. Institution is read from the existing verified reference and returned in the existing institution summary, never duplicated in education.

| Input field | Type and limits | Required / clearing |
| --- | --- | --- |
| firstName | Trimmed Unicode single-line string, 1–80 UTF-16 code units | Required on first completion; cannot clear after completion |
| lastName | Same name rule | Optional; null removes the stored field; absent in DTO when unset |
| birthday | Real YYYY-MM-DD calendar date, years 1900–2199, no later than DB-observed UTC date | Optional, null clears; no invented minimum age |
| bio | Trimmed plain text, 1–500 UTF-16 code units; LF permitted | Optional, null clears; never render as HTML |
| education.program | Trimmed single-line string, 1–120 | Optional, null clears |
| education.semester | JSON integer 1–30, no coercion | Optional, null clears; user-reported, not enrollment evidence |
| education.expectedGraduation | YYYY-MM, years 1900–2199 | Optional, null clears; past months allowed, not an enrollment gate |
| lifestyle.homeCountry | Trimmed single-line string, 1–100 | Optional, null clears; display text, no country catalog/code assertion |
| lifestyle.city | Trimmed single-line string, 1–100 | Optional, null clears |
| lifestyle.housing | Trimmed single-line string, 1–100 | Optional, null clears; free text, no invented housing taxonomy |
| lifestyle.languages | Array of 1–10 trimmed single-line strings, 1–50 each; unique after lowercase comparison | Optional, null clears; replace entire array, not append/remove operations |

Text rejects Unicode control/format characters (Cc/Cf); biography permits LF only among controls. Internal spaces, punctuation and Unicode letters are retained; no ASCII-only personal names, title casing, transliteration or NFC rewrite. Empty/whitespace-only strings are invalid rather than implicit deletion. JSON values are not coerced. Calendar validity is schema-checked; future birthday checks use assertProfileBirthdayAt with authoritative DB time inside the write transaction, never client time/Date.now().

Education contains exactly one current program/semester/graduation tuple tied to the verified institution. No education history, extra institutions, campus catalog, degree catalog or proof of study is inferred.

## Privacy preferences

| Property | Values | Initial default |
| --- | --- | --- |
| privacy.profile | private, everyone, friends | private |
| privacy.presence | hidden, everyone, friends | hidden |
| privacy.fields.<field> | everyone, friends, onlyMe | onlyMe for every field |

Field keys: lastName, birthday, bio, program, semester, expectedGraduation, homeCountry, city, housing, languages. Required firstName is controlled by profile visibility; verified email remains self-only regardless of preferences. Institution is immutable and self-only in P6; its future presentation requires P10 policy review. Image/presence delivery is not implemented here. P6 only stores preferences; everyone/friends never enables cross-user reads or presence delivery. Birthday is stored as a date only; any later public granularity/preview policy must be reviewed before P10 exposure.

Defaults apply when constructing a new optional profile extension or reading a P5 User that has no such extension. They must not repair malformed present persisted values or override privacy preferences. Existing identity/auth facts retain strict no-hydration validation. The P6 mapper validates canonical stored text without trimming it on reads. Present education/lifestyle/privacy objects must be complete and valid; missing individual members are storage errors, not silently defaulted. P6B initializes absent extensions atomically on first completion; P6C persists complete embedded groups after merging patches. No backfill, legacy compatibility layer or automatic storage repair.

## Request and response contracts

All routes use private, no-store before guards. Error shape remains {success:false,code,message}; never raw validation issues/values. Empty params/query and strict JSON object bodies; unknown keys rejected at every level. Completion uses an 8192-byte body limit; PATCH uses the same 8192-byte limit. No URL-encoded body. CORS/preflight remains before parsing/authorization; a route-owned bounded JSON parser is necessary because Users mounts before broad resource parsers. Completion mounts before the existing read-only Users router/broad resource parsers. Existing P5 parsers and GET self remain unchanged.

### POST /api/users/me/complete-onboarding (6B mounted)

Input: {firstName?, lastName?}. Valid restricted Bearer AND a current MAC-authenticated refresh cookie for exactly that User/Session/epoch are required. Never accept refresh in JSON or issue tokens from Bearer alone. Exact trusted Origin plus X-UniCon-Client: web, JSON media type and duplicate-cookie rejection reuse P5 guards. No development bypass.

After the User fence, if onboardingCompletedAt is null, require firstCompletionBodySchema (nonempty firstName); persist supplied names, initialize absent optional extensions/private defaults and set completion/updatedAt from DB-authority mutation time. If the User is already complete, use existing validated completed profile; {} is valid and supplied names are validated but ignored. Never treat a second Session's request as Edit Profile or overwrite completion time. A corrupt completed profile fails unavailable instead of being repaired from input.

Return 200 existing AccessResponse {success:true,data:{accessToken,expiresIn,scope:"full"}} plus new HttpOnly refresh cookie bounded by full Session expiry. The full-purpose invariant is mandatory even though the reused AccessResponse schema also supports onboarding for P5 endpoints. Profile comes from GET me. No raw refresh token in JSON, new Session, new slot or sign-in alert.

Only restricted credentials enter this operation. A repeated request with the old pair fails safely after the first transition; a full Bearer is rejected with ACCESS_TOKEN_INVALID. There is no replay endpoint, idempotency-key token cache or signed-successor recovery. Idempotence means completion/business identity is written once, not identical credential responses.

Completion shares existing refresh IP and per-Session admission buckets because it replaces the current refresh credential: refresh.ip 300/60s burst 20, refresh.session 6/60s burst two, unchanged policy IDs/signatures/key binding. This intentionally shares debt with ordinary refresh, without changing any P5 default. Syntax/browser and cheap JWT checks precede independent IP admission; complete inner reservation precedes User → Session writes. No new limiter algorithm, counters or rate tuning campaign. Completion performs no compromise revocation/event/email; stale proof is rejected. Ordinary refresh retains its existing reuse containment.

### GET /api/users/me (6C mounted extension)

Continue accepting current onboarding/full Bearer. 6C adds the SelfProfileDTO fields birthday/bio (nullable), education/lifestyle (complete nullable leaf objects), and privacy (complete preferences) to existing identity/institution/onboarding fields. Names/avatar retain current omission when unset. No roles/internal versions/digests/provider metadata. Missing optional extensions on P5 identities map to safe defaults; invalid present data fails closed. The existing toSelfProfileDTO is now wired into this route. SelfUserDTO remains the narrow identity primitive; AdminUserDTO and its authorization policy are unchanged.

### PATCH /api/users/me (6C mounted)

Full current Bearer only; onboarding gets ONBOARDING_REQUIRED. Refresh cookie is ignored; ordinary Bearer profile updates do not require browser cookie-auth guards. Input is a nonempty partial object containing only the documented fields and privacy. Return 200 {success:true,data:SelfProfileDTO}; no credentials/cookie mutation, Session renewal, epoch change or new-sign-in event.

Omitted leaves preserve current values; null clears only optional data. Clear lastName via unset to preserve existing name DTO representation; store other cleared optional data as null. Nested groups are leaf patches, never wholesale replacement. Null groups, empty groups/fields objects and empty root updates are invalid. Privacy is not nullable: explicit enum values change it, including resetting to the documented defaults. Languages is whole-array replacement; [] is invalid, null clears. FirstName cannot be null/empty. Strict allowlists prevent dotted-path/operator/prototype-style or identity assignments; construct fixed updates, never spread raw request data into MongoDB operators.

Example: {education:{program:null},privacy:{fields:{bio:"onlyMe"}}} preserves semester, expectedGraduation and all other privacy settings. A clear operation does not reset that field's privacy. Valid identical assignments are successful noops preserving business updatedAt; the shared internal fence may still increment. No new optimistic version/ETag API: concurrent edits to disjoint leaves preserve both; competing assignments to the same leaf resolve by serialized commit order.

## Errors and precedence

OpenAPI paths include mounted completion with the full-only AccessResponse constraint and GET/PATCH self with SelfProfileResponse. No P6 operation remains in deferred contract extensions. Runtime errors reuse existing fixed catalog entries; no new error code or envelope.

| Condition | Result |
| --- | --- |
| Wrong Origin/client marker on completion | 403 AUTH_ORIGIN_FORBIDDEN / AUTH_CLIENT_REQUIRED before body/business work |
| Invalid JSON, invalid/unknown fields, missing firstName for fenced incomplete User, future birthday | 400 INVALID_JSON / VALIDATION_ERROR |
| Oversized body / wrong JSON type or encoding | 413 PAYLOAD_TOO_LARGE / 415 UNSUPPORTED_MEDIA_TYPE or UNSUPPORTED_BODY_ENCODING |
| Missing/malformed/invalid/expired Bearer | Existing 401 AUTHENTICATION_REQUIRED / ACCESS_TOKEN_MALFORMED / ACCESS_TOKEN_INVALID / ACCESS_TOKEN_EXPIRED |
| Missing/deleted account, suspended account | Existing 401 ACCOUNT_UNAVAILABLE / 403 ACCOUNT_INACTIVE |
| Onboarding Bearer at PATCH | 403 ONBOARDING_REQUIRED |
| Full/stale epoch Bearer at completion; mismatched owner/Session | 401 ACCESS_TOKEN_INVALID; no elevation |
| Missing/duplicate/bad-MAC/unknown-key/mismatched/noncurrent refresh proof | 401 REFRESH_TOKEN_INVALID; no cookie mutation or revoke |
| Same-epoch refresh recently consumed within its original five-second grace | 409 REFRESH_CONFLICT; no credentials/cookie mutation |
| Current Session expired/revoked | 401 SESSION_EXPIRED / SESSION_REVOKED |
| Shared completion admission denied | 429 RATE_LIMIT_EXCEEDED, bounded Retry-After |
| Storage/readiness/integrity/DB-time failure or uncertain commit | 503 AUTHENTICATION_UNAVAILABLE; no credentials/cookie mutation |
| Internal wiring failure | Safe 500 INTERNAL_ERROR |

After browser/parser/shape/crypto checks and admission, transaction-local current account/Session authority precedes state-dependent first-completion validation and writes. Verify matching credential MAC before target-driven writes. Recheck verifier cutoff, JWT deadline, ownership/scope/epoch and refresh commitment under the User fence; request middleware snapshots alone are insufficient. Known admitted rejections commit rate spending as typed outcomes; storage/integrity uncertainty rolls back inner work. No error clears an auth cookie. PATCH does not add refresh-admission dependencies. A closed response never installs credentials; committed state is retained.

## Transaction and concurrency contract (implemented in 6B/6C)

Reuse createCredentialCommit, issueCommittedAccess, current Session/account validators, User fence and bounded coordinator. No generic repository/DI layer or new signer/finalize/recovery API. Composition injects the narrow completion coordinator into Users HTTP; Users profile domain does not import Auth/Sessions services.

Completion transaction: complete inner reservation → User fence → current User/Session/proofs → conditional first-profile write → guarded same-Session elevation. All commands use the caller-owned ClientSession, fixed update allowlists and authoritative write-time DB predicates. No provider/cookie/token side effects inside retryable work.

Elevation sets scope full, increments credentialVersion exactly once, installs generation zero/new current commitment/key and an empty recentConsumptions ring for the new epoch, increments mutationVersion and starts full idleExpiresAt at DB mutation time + approved 30 days. Preserve Session ID/userId/name/browser/OS/createdAt/managementAllowedAt and original onboardingExpiresAt. Preserve lastActiveAt/lastRefreshedAt/lastRotatedAt: elevation is neither ordinary refresh nor telemetry. Existing schema accepts generation zero with historical rotation timestamps. New-epoch generation zero has no old-epoch grace entries; old epoch is invalid, never evidence of full-epoch reuse. Reject numeric exhaustion and clock rollback. Credential signing follows confirmed majority commit/current proof with the existing monotonic issuance bound; final Access issuance revalidates expected full scope/epoch/account/deadline.

| Race / failure | Required behavior |
| --- | --- |
| Same Session, simultaneous completion | One committed elevation; loser emits no successor and never reapplies profile. Old epoch invalid after winner. |
| Different onboarding Sessions, same User | User fence orders first profile write; first winner establishes profile once. Each currently eligible Session may elevate separately using saved profile; all other Sessions stay restricted until their own transition. |
| Ordinary refresh wins first | Submitted completion credential is consumed: 409 within grace, otherwise invalid; caller uses its latest cookie and valid Bearer. No elevation from consumed proof. |
| Completion wins first | Old Bearer/refresh epoch cannot escalate, rotate, revoke as reuse or undo transition. P5 refresh returns invalid for old epoch. |
| Revoke/logout/suspension wins first | Completion/profile update denied by transactional current authority; no resurrection. Opposite order retains later revoke/status authority. |
| Other Session expires while User completes elsewhere | No automatic upgrade/extension. Expired Session requires OTP; fresh OTP reuses User and creates scope from current completion facts. Hard 20 remains. |
| Profile PATCH versus completion/other PATCH | User fence serializes writes; saved profile is never overwritten by elevation of another restricted Session. Full PATCH rechecks current Session/JWT at write time. |
| Transient transaction retry | Retry only unsigned work; failed/losing candidates never signed. |
| Unknown commit | Retry only same commit; unresolved outcome emits no credentials, never replay work or claim rollback. |
| Confirmed commit, failed issuance/response lost | Retain completed User/elevated Session, no token recovery. Fresh OTP restores access; no duplicate account, slot eviction or cooldown reset. |

6B initializes complete optional groups when absent on first completion; it validates already-completed profiles and never rewrites them during another Session's elevation. 6C merges each PATCH into current persisted values under the User fence, validates the resulting complete groups/profile and changes only supplied leaves plus DB-timed updatedAt when business values change. Required identity facts never receive fallback defaults.

## Verification and delivery

6A unit coverage checks first-completion versus already-completed input, immutable-field rejection, partial/null semantics, text/calendar/type bounds, DB-date birthday comparison, private defaults, malformed persisted values, recursive DTO allowlists, unchanged mounted P5 DTO, deferred OpenAPI shapes/catalog status parity and route absence. These are contract tests, not transaction/race evidence.

6B adds real guarded replica-set cases for every completion race/failure above and mounted HTTP Bearer+cookie/origin/parsing/cookie/error behavior, with synthetic users/Fake Email. 6C adds persisted partial merge/noop/clearing/privacy/current-authority races and mounted GET/PATCH DTO parity. Reuse existing suites/fixtures, never a new load campaign. Keep integration pool two/deadline 90s unless separately measured/reviewed. Each stage runs backend unit/lint/format/typecheck/build and both builds, with appropriately scoped guarded integration at 6B/6C; startup/import/route regressions remain required. No real DB/email/operator apply or frontend source changes. 6A/6B are accepted; 6C is implemented under separate owner approval. Stop for 6C/P6 acceptance; do not start P7 automatically.

6A local results: 381/381 network-blocked backend unit tests passed, including eight new profile-contract scenarios and existing startup/import/route regressions. The final full-scope response constraint was verified by all 11 targeted P6/OpenAPI cases. Backend lint/format/typecheck/clean build, frontend build and git diff checks passed; existing frontend large-chunk advisory remains. No DB integration/actual DB-backed startup, remote CI or transactional elevation acceptance is claimed for 6A.

## 6B implementation and evidence

`users.onboarding.ts` reads narrow canonical persisted facts and completes only an incomplete User using a fixed pipeline allowlist and `$literal` data. The existing User model describes the optional embedded extensions without hydration initialization, new collections or indexes. `sessions.onboarding.service.ts` verifies raw JWT/MAC and matching sid/epoch, establishes the Session owner binding before target-driven writes, shares unchanged refresh admission and uses the existing User fence/credential commit/Access issuance primitives. `users.onboarding.http.ts` receives this coordinator from application composition; the domain helper has no Auth/Sessions dependency. No new signer/recovery API or retry semantics.

Write-time predicates enforce expected current scope/epoch/generation/key/commitment/version, unrevoked state, original Session deadlines, JWT iat/exp and inclusive retired-verifier cutoff at `$$NOW`, after the profile write. A lost predicate throws the existing retryable storage outcome and aborts all inner work. The bounded retry reclassifies from current facts; no rejection can commit a partially written profile. Known pre-business denials commit admitted spending. Strict fenced identity validation precedes ordinary account-policy denial: malformed active admin/unknown status facts are storage uncertainty and roll back the fence; valid suspended/deleted states retain their documented rejection codes. Current-epoch consumed proof outside grace is invalid only on completion; ordinary P5 refresh containment remains unchanged. No completion alert/email.

Real run-owned replica-set tests cover same/different-Session completion, both refresh/fence orderings, revoke/logout/fenced suspension, current authority after retries, inclusive grace/key cutoff, JWT/onboarding expiry and clock rollback after a profile write, hard-20/cooldown/history preservation, literal Mongo data, numeric bounds, corrupt persisted facts, shared rate debt and email-independent readiness. Fault injection wraps actual native transactions: unknown commit retries only commit, with zero successor MACs while unresolved; post-commit failures retain state without recovery. Mounted HTTP tests validate actual success/errors/OpenAPI and full refresh/logout. GET self retained P5 shape at the 6B checkpoint and now explicitly verifies extended P6 defaults. The real OTP cutover suite additionally proves restricted restoration, completion and fresh-OTP reuse of the completed identity. PATCH races are covered by 6C.

Verification totals are recorded in the 6B entry of IMPLEMENTATION_PLAN.md. No actual development/production DB, operator apply, real email, load campaign, frontend source, dependencies, rate-policy or CI change; no commit/push.

Final 6B local gates: 388/388 backend unit and 298/298 full guarded replica-set integration tests; backend lint/format/typecheck/clean build, frontend build and git diff --check pass. Full integration took 31.29s Node duration under the existing 90s/pool-two guards. Startup/import/real disposable app-worker regressions remain passing. Frontend has its existing large-chunk advisory. Acknowledgment faults are injected around real commits; no actual network outage, browser/P7 or production acceptance is claimed. Owner accepted 6B/47eca11 with all three jobs successful in CI 49813114523 (owner-reported).


## 6C implementation and P6 acceptance candidate

Composition injects `createProfileManagement` into a bounded Bearer-only PATCH adapter, mounted before broad resource parsers. The service validates its input and verifies the original raw Access token itself; no caller-supplied claims/actor can authorize a mutation. It uses the existing transaction coordinator directly, without refresh admission, credential/signing primitives or new architectural infrastructure.

Each attempt acquires the existing User fence, samples MongoDB authority time, validates current User/Session ownership/scope/epoch/account/JWT eligibility, then reads canonical projected profile facts and the immutable verified Institution summary in that transaction. Invalid present extensions fail rather than being overwritten or repaired from submitted data. Only absent optional extensions get safe DTO defaults. Each provided leaf is merged into the fenced current values; complete merged groups are validated before fixed-allowlist, literal-safe updates. Clearing lastName unsets it; other optional leaves store null; privacy remains unchanged unless explicitly patched. Identical normalized assignments skip business writes and preserve updatedAt, while the internal fence may increment.

Actual profile writes guard the fence version, active/completed User and DB-time monotonicity/JWT/Session deadlines. Predicate loss aborts the entire attempt through the existing bounded retry. A final fresh Session time sample and persisted account eligibility check runs after business writes and on noops; any denial rolls back profile and fence. Shared User fencing serializes refresh, completion, revoke/logout and account-state mutations without modifying the Session in PATCH. There is no new version/ETag API, auto-recovery or expanded retry policy. The returned SelfProfileDTO is the validated result of the winning committed transaction, not a post-commit reread that could return another request's edit.

GET self now exposes the approved extended DTO to both scopes. Administrator listing retains its independent projection, DTO and existing full/admin policy. No foreign-profile path or visibility/presence delivery is implemented; stored everyone/friends preferences grant no access. No dependency, index, rate policy, CI or frontend source changes are required.

Acceptance evidence covers persisted defaults/merge/clearing/array replacement/noops, disjoint and competing edits, raw-token binding, malformed persisted data, UTC birthday bounds, final authorization and rollback on changed status/epoch/revocation/JWT/Session deadline, clock rollback, lost predicates, refresh/elevation/revoke/logout/suspension serialization, real native commit-acknowledgment fault injection and mounted HTTP/OpenAPI/private/admin boundaries. Unknown commit retries only the same commit; unresolved acknowledgment emits safe 503 with no cookies/credentials and does not claim rollback of already committed profile state.

P6 readiness: approved 6A contracts, accepted 6B completion/resume/elevation and implemented 6C profile/Education/privacy are covered together. Local final check results are recorded below. Remote CI/owner acceptance of 6C remains outstanding. Photo/storage/cropper, P7 frontend/real-browser integration, P10 foreign-profile enforcement and production acceptance remain outside P6. No further P6 product/architecture decision is required by this implementation.


Final local verification: **392/392** network-blocked backend unit tests and **314/314** full guarded replica-set integration tests pass, including the original P5/6B invariants, 2,000 refresh rotations, startup/import/process-worker coverage, four new profile transport/raw-token unit scenarios and 16 new profile persistence/concurrency/authority/commit/HTTP scenarios. Full integration Node duration was **42.12s**, retaining pool two and the 90s deadline; parent-owned container cleanup succeeded. Backend lint, full format-check, typecheck/clean build, frontend build and git diff --check pass. The existing frontend large-chunk advisory remains. Commit-acknowledgment failures are injected around native commits; actual replica/network outage, real-browser frontend/P7 and production acceptance are not claimed. No commit/push was performed.
