# UniCon guarded operator runbook

Status: 06B.1.1 implements `institutions:create`; 06G.1 Step 2A adds `auth:indexes`. This document describes explicit future operator invocation; implementation/tests do not authorize actual development/production provisioning. No Admin HTTP endpoint, startup seed, user registration shortcut or automatic first-user admin exists. `users:grant-admin` is implemented by 06G.1.1 for existing eligible Users only; actual promotion remains separately authorized and waits for ordinary P6 onboarding.

## Scope and prerequisites

Use the retained Node runtime and build from `backend/` with `npm run build`. The binary is `backend/dist/operator/run.js`; it never imports the Express app/server or needs JWT, OTP, refresh, rate-limit or Resend secrets. Only this explicit process entrypoint loads dotenv (quietly) and reads environment. It loads `.env` from the working directory without overwriting already supplied environment values. A dedicated private working directory/environment can therefore contain only operator settings; do not commit it or reuse broad application credentials by default.

Before actual apply, obtain the task's write authorization, independently review the environment/endpoint/database and input, and use a scoped operator credential. For institutions:create, required actions are find/insert and the explicit collection/index establishment/inspection actions for institutions; no update/remove/drop/index removal or access to unrelated collections is needed. auth:indexes needs only the fixed-inventory metadata/topology and collection/index creation permissions described below, never entity writes. Have the database administrator provision the appropriate role separately. Runtime code does not grant permissions.

The approved initial Centennial payload and institutional-use references are in [Architecture](ARCHITECTURE.md#institution-identity-and-guarded-operator-commands). Copy that reviewed payload into a private regular UTF-8 JSON input file; only the two approved exact domains belong in that payload. The same tool can later create other separately reviewed Institutions. Email control is not enrollment/employment/role proof. Domain retirement, edits and transfers are outside this command; disabled registration does not release ownership.

## Narrow configuration and independent target review

| Variable | Required value |
| --- | --- |
| NODE_ENV | development, test or production; no implicit default |
| MONGODB_DATABASE_NAME | unicon_dev, unicon_test or unicon respectively; no arbitrary test-name override |
| MONGODB_URI | Explicit MongoDB URI; path, if present, must match the database. Do not log it, put credentials in CLI flags or paste real values into examples |
| OPERATOR_TARGETS_JSON | Reviewed JSON mapping environment to a sha256:<64 lowercase hex> target fingerprint; current environment must be present. Unknown keys/invalid values fail; max 2048 characters |

`--expect-target` must match both the independently reviewed registry and the current configuration's computed fingerprint before any file/DB I/O. Do not automatically populate the registry from the URI about to be used. Store/review the expected pin separately from the current connection string and verify it against hosting/database inventory; copying a wrong URI into both places defeats the accidental-target protection. Pins are not credentials or cryptographic proof of server identity. TLS/DNS, credentials and operator review remain necessary.

Offline fingerprint calculation for a **synthetic credential-free local example**, from `backend/`:

```sh
node -e 'const {parseDatabaseSettings}=require("./dist/config/database-settings"); const {targetFingerprint}=require("./dist/operator/operator-target"); console.log(targetFingerprint(parseDatabaseSettings({NODE_ENV:"development",MONGODB_URI:"mongodb://127.0.0.1:27017/unicon_dev",MONGODB_DATABASE_NAME:"unicon_dev"})));'
```

This computes a hash only; it does not connect. For a real target, use an independently reviewed credential-free endpoint description and the actual target-defining options, not an automatic read of private current URI settings. The v1 canonical value is JSON of domain separator `UniCon/operator-target/v1`, environment, URI protocol, sorted lowercase seed hosts (explicit default 27017 for non-SRV), database, and sorted normalized allowed query-option pairs. Credentials are omitted. TLS is explicit or defaults true for SRV/false otherwise; ssl normalizes to tls. Changing credentials alone does not change the pin. Different explicit option sets can conservatively produce different pins even if some driver defaults are equivalent. SRV pins the configured discovery name, not its current resolved servers or an immutable cluster ID.

The operator deliberately accepts a narrow URI option subset: authSource, replicaSet, directConnection, tls/ssl, retryWrites, loadBalanced and w. Option names are case-insensitive; duplicates, including tls+ssl, are rejected. Boolean values must be true/false and w, if supplied, must be majority. Unknown options (including TLS validation bypass flags), whitespace/control input and URIs over 4096 characters fail before connection. Do not silently strip unsupported options from a real configuration; review any need to expand this subset. Production requires TLS. Normal certificate verification is never disabled. See [MongoDB connection options](https://www.mongodb.com/docs/manual/reference/connection-string-options/).

## Offline plan and explicit apply

From `backend/` (or use an absolute binary path from the private operator working directory):

```sh
node dist/operator/run.js institutions:create \
  --input-file /private/reviewed/institution.json \
  --environment development \
  --expect-database unicon_dev \
  --expect-target "sha256:REPLACE_WITH_64_LOWERCASE_HEX"
```

The placeholder is deliberately invalid. A valid offline plan checks the flags, configuration/target binding and normalized Institution input, then emits planned/OPERATOR_PLAN_VALID without connection, index creation or database lookup. It does **not** claim the Institution is absent, identical or conflict-free in the database. Arguments/environment are validated before opening input. Input is at most 16 KiB, must be a regular UTF-8 JSON file, and final-component symlinks are rejected. This protection requires the supported macOS/Linux file flags; unsupported platforms fail closed. Unknown/duplicate flags, extra positional arguments, missing values/fields and unknown Institution properties fail; domain duplicates after normalization are invalid.

Only after review, repeat the exact invocation with `--apply`. For production use `--environment production --expect-database unicon`, plus **both** `--allow-production` and `--confirm-target` with the same reviewed fingerprint. Production-only flags are rejected in nonproduction or offline-plan invocations; production offline plan needs no write opt-in. Tests never connect to production.

Apply connects using primary reads, majority write concern, two connections maximum and finite driver timeouts. It explicitly establishes the collection and required unique indexes, then verifies their real key/uniqueness/unconditional properties before any Institution insert. Existing incompatible indexes/data cause failure for inspection; no syncIndexes, destructive repair, cleanup or implicit migration. Only this explicit apply path can establish production collection/indexes; imports/startup/offline plan cannot.

| Database state | Result |
| --- | --- |
| No matching slug/domain owner | Insert through the validated Institution service; created after acknowledgment |
| Same slug, identical normalized name/shortName/registration flag and domain set | noop with the existing stable ID; domain-array order is not significant; timestamps/fields are untouched |
| Same slug with different fields, or a domain belongs to another Institution | conflict; no update, merge or transfer |
| Concurrent identical commands after index readiness | One insert; duplicate-key losers re-read with a bounded three-attempt loop and converge on noop |
| Unknown write/acknowledgment, operation deadline or unexpected apply failure | uncertain; never announce created/noop without the required acknowledgment/read |

A disabled Institution still owns every domain. Unique indexes remain the final race protection; read-before-insert is only an idempotence optimization. Existing-record reads use majority read concern. An interrupted/cold index build can also require inspection/retry; timeout is not proof of rollback. Re-run the same reviewed input after verifying the target; do not change slug/domains just to bypass uncertainty/conflict. There is no raw credential issuance or recovery in this command.

## Audit, errors and lifecycle

Each completed invocation emits one JSON audit record, with only operationId, the fixed command, validated environment/targetFingerprint when available, status, fixed code and stable affectedId for created/noop. No URI/hostname/credentials, payload, names, email/domains, file path or raw error/stack is printed. Stdout must be captured by the operator's access-controlled audit system; it is not a durable database audit ledger. Process crash/forced kill can prevent a final record, and writes can outlive a lost client acknowledgment. Do not interpret a missing record as rollback.

| Exit | Meaning |
| --- | --- |
| 0 | Valid offline plan, created or noop; inspect status to distinguish |
| 2 | Invalid flags/input/file; no apply |
| 3 | Database/environment/registry/pin/production guard denied; no connection |
| 4 | Institution conflict; no existing Institution changed |
| 1 | Connection failure or cleanup failure; inspect status/code. A cleanup failure after acknowledged creation retains created and the affected ID |
| 75 | Uncertain mutation/outcome; inspect and safely retry identical reviewed input |

Budgets: input read 3 seconds, connection 6 seconds, apply 20 seconds, close 5 seconds; driver selection/connect/socket timeouts are 5 seconds and index maxTimeMS is 10 seconds. The CLI watchdog runs at 35 seconds with a final exit fallback. These are process/request bounds, not a guarantee that MongoDB canceled or rolled back an in-flight operation. Cleanup attempts to force-close only a connection this invocation attempted to own; it never closes an already-active unrelated connection. Normal completion emits only after cleanup, then exits; stdout failure exits safely without raw logging. See [Mongoose connection lifecycle](https://mongoosejs.com/docs/api/connection.html).

## Verification boundary

Database-free tests cover guards, regular-file/size/encoding checks, redaction, lifecycle/deadlines, import isolation and the real CLI entrypoint with a mocked connector/apply. Fake production configurations are never connected. Integration tests exercise the real apply/index/idempotence code inside the unchanged run-owned Docker connection/ownership/cleanup infrastructure, with synthetic .invalid domains. They do not relax the CLI's unicon_test mapping to accept arbitrary test database names, reuse production settings or run actual development/production provisioning. This separates real database invariants from mocked process/connection wiring; actual target provisioning remains a separate controlled operator task.

Historical 06B.1.1 scope: that iteration left legacy authentication and the User model unchanged. Step 2B subsequently cuts over backend authentication; administrator promotion is implemented by the separate 06G.1.1 command below. No real email or deployment is performed.

## auth:indexes — guarded authentication storage preparation

Implemented by 06G.1 Step 2A; [AUTH_CUTOVER.md](AUTH_CUTOVER.md) is the canonical fixed-inventory/compatibility/readiness contract. This section documents the command, not authorization to run it against an actual target. Existing institutions:create behavior, input format and 20-second apply/35-second watchdog budgets remain unchanged.

From backend after building, an independently authorized operator can use:

```sh
node dist/operator/run.js auth:indexes \
  --environment development \
  --expect-database unicon_dev \
  --expect-target '<independently-reviewed-sha256-pin>'
```

The default is offline planned status: configuration/registry/pin validation only, no connection, file read or live readiness claim. Explicit --apply enables structure preparation. Production apply additionally requires --allow-production and --confirm-target with the same independently reviewed pin, exactly as the Institution command. auth:indexes rejects --input-file, arbitrary collection/index definitions, extra commands/unknown/repeated flags and target mismatch before I/O. Only database/operator settings are needed; never add JWT/OTP/refresh/rate/email credentials for this command or regenerate an approved pin from the current URI automatically.

Fixed inventory: users, institutions, rateLimitStates, emailQuotaCounters, otpChallenges, sessions, emailDeliveries, authSecurityEvents, posts, events and eventhistories. The development MVP adds posts with post_owner_feed (authorId, institutionId, visibility, createdAt DESC, _id DESC); guarded apply is required before starting this revision. The latter two are the actual Mongoose names and currently need only _id indexes. The command does not import the live User/Event models; its owned connection disables autoCreate/autoIndex/buffering. No data records, institutions, users, administrators, budgets, limiter binding, secrets or credentials are created. Full read-only preflight of default collation and ALL actual indexes finishes before any DDL; unsupported collection options (including nonempty validators, clustered collections and collection TTL), views/capped/time-series, incompatible required definitions, unknown unique constraints or unplanned TTL produce conflict, not automatic repair. The short collection-options allowlist and empty-validator compatibility are documented in AUTH_CUTOVER.md; the verifier neither interprets arbitrary validator logic nor calls collMod or removes constraints.

Validated existing indexes are skipped; new User email uniqueness uses email_1, while an existing equivalent unconditional unique simple email alias is retained. The existing sparse unique qrToken index is allowed and never dropped. Step 2B removes qrToken from the MODEL, without authorizing physical index removal. Plain extra indexes are accepted only under the canonical compatibility rules. No syncIndexes/dropIndexes/dropDatabase/document migration or destructive replacement exists.

Apply sequentially creates missing approved structure and ALWAYS performs actual full verification before ready. Concurrent NamespaceExists or index specification visibility is insufficient. Build-aware metadata excludes unfinished indexes; preflight can retry its read-only observation three times with 25/50ms delays, not retry business work or queue DDL. Failed DDL can still yield ready if fresh complete verification proves another invocation established the required structure. Otherwise partial writes/timeout/unknown acknowledgment remain uncertain; inspect the pinned target before an explicit rerun. Structural ready describes observed readiness, not which invocation created each index or a claim of transactional DDL rollback.

| Outcome | Audit code / exit | Meaning |
| --- | --- | --- |
| planned | OPERATOR_PLAN_VALID / 0 | Offline guard validation; no live inspection |
| ready | AUTH_INDEXES_READY / 0 | Full actual metadata/topology verification succeeded |
| conflict | AUTH_INDEXES_CONFLICT / 4 | Incompatible preflight; this invocation made no DDL |
| uncertain | OPERATOR_UNCERTAIN / 75 | Apply entered but readiness was not safely confirmed; do not assume rollback |
| denied | Existing safe guard/unavailable codes / 2, 3 or 1 | Input/target/connection failure before apply |

Audit identifies auth:indexes in normal, failure and hard-timeout paths; it has no affectedId, input payload, URI, raw error or arbitrary index/collection details. Cleanup failure preserves the acknowledged ready/conflict/uncertain status and uses OPERATOR_CLEANUP_FAILED/exit 1 where appropriate; it does not imply DDL rollback. Existing stdout/owned-connection safety rules remain.

Budgets: connect 6 seconds, apply 60 seconds, close 5 seconds, hard watchdog 75 seconds with the existing exit fallback. Individual structural operations are bounded; build-aware metadata commands use a 5-second client operation timeout. These limits do not prove MongoDB canceled an in-flight DDL after timeout/process exit. Only the invocation's own connection can be closed; no background scanner/retry/repair is introduced.

Step 2B now calls the aggregate read-only verifier after the guarded connection and before listen. Every runtime model/connection disables implicit collection/index creation. A missing or incompatible structure prevents startup; the server does not repair or provision it. Tests use mocked real CLI lifecycle plus the existing isolated Docker ownership guards for native structural apply; they never relax production/CLI target mapping or execute actual target apply. users:grant-admin is the separate 06G.1.1 command below.


## users:grant-admin — guarded existing User promotion

06G.1.1 adds this command without an HTTP/OpenAPI endpoint. Prerequisite checkpoint: the owner accepted Step 2B at 75251b7 and reports all three jobs successful in [CI run 49775963590](https://github.com/jjbacnis/UniCon/actions/runs/49775963590). This implementation does not authorize any actual operator invocation. The first live promotion must follow ordinary OTP verification and P6 onboarding, then a separately authorized invocation by stable User ID. No profile-completion shortcut, first-user heuristic or privileged credentials exist.

From backend after building:

```sh
node dist/operator/run.js users:grant-admin \
  --user-id '<existing-24-hex-user-id>' \
  --environment development \
  --expect-database unicon_dev \
  --expect-target '<independently-reviewed-sha256-pin>'
```

The placeholders are deliberately invalid. User ID must be exactly 24 hexadecimal characters; uppercase hexadecimal is canonicalized to lowercase without coercing other input. Unknown/repeated flags, extra positionals, missing values and --input-file are rejected. Default plan validates only syntax, configuration, independent registry/pin and environment/database consistency. It performs no file read, connection, readiness check or User lookup and makes no eligibility claim. Explicit --apply enables the operation; production requires the same --allow-production and exact --confirm-target pin as the existing commands. Auth/provider secrets are unnecessary.

Provision scoped per-environment credentials separately: the command needs find/update on users and support for snapshot/majority transactions, with no insert/delete, DDL, unrelated collection access or privilege-grant capability. Runtime code never assigns database roles. Existing auth:indexes preparation is a separate task; this command never creates, verifies or repairs aggregate authentication storage. It uses the existing transaction coordinator directly, without limiter reservations, email/Session readiness or authentication issuance.

Each transaction acquires the shared User sessionMutationVersion fence, then validates narrow persisted facts with no Mongoose hydration/defaults or coercion: active status, already-normalized email, ObjectId institutionId, strict boolean admin and finite dates satisfying 0 ≤ emailVerifiedAt ≤ onboardingCompletedAt ≤ observedAt. observedAt is sampled from MongoDB after the fence. Profile text is not used as a substitute for the completed-onboarding timestamp; Institution registrationEnabled is not a promotion gate.

| Outcome | Audit code / exit | Meaning |
| --- | --- | --- |
| planned | OPERATOR_PLAN_VALID / 0 | Offline validation only; no live eligibility claim |
| promoted | USER_ADMIN_PROMOTED / 0 | Confirmed transaction changed admin:false to true and updatedAt to DB-authority observedAt |
| noop | USER_ADMIN_UNCHANGED / 0 | Eligible admin:true; only the internal User fence may change, every other field/timestamp is preserved |
| denied | USER_ADMIN_DENIED / 4 | Missing/ineligible/malformed identity facts; transaction abort preserves every field, including fence version |
| uncertain | OPERATOR_UNCERTAIN / 75 | Storage/integrity/apply deadline or unresolved commit; never a claim of eligibility denial, success or rollback |

Malformed fence/version or unavailable/invalid DB time is a storage/integrity failure, not a business denial. The current shared coordinator bounds transaction retries and retries unknown commit only on the same transaction; it never reruns business work to resolve ambiguous commit. Confirmed promotion/noop alone carries affectedId, which must exactly match the canonical requested User ID. If outcome is uncertain, inspect the independently pinned target and explicitly rerun the same reviewed User ID when authorized; an eligible already-admin User converges to noop. This does not prove which invocation originally changed the role.

Audit uses the existing allowlist: operationId, command, validated environment/targetFingerprint, status, fixed code and confirmed affectedId. No email, profile, URI, supplied input, raw errors or credentials are printed. Stdout capture remains operator-owned rather than a database audit ledger. Cleanup failure preserves confirmed promoted/noop/denied status and confirmed affectedId where present, reports OPERATOR_CLEANUP_FAILED/exit 1, and never overrides exit 75 uncertainty. Process crash or lost acknowledgment does not prove rollback.

Budgets remain connect 6s, apply 20s, close 5s, watchdog 35s; finite existing driver timeouts remain unchanged. Only the invocation-owned connection is closed. The apply deadline is not proof that MongoDB canceled an in-flight operation. No automatic whole-operation retry, extra readiness dependency or new retry architecture is introduced.

Promotion changes no Session, credential epoch, OTP, limiter, Security event or delivery ledger. Existing valid full-scope Access JWTs gain permissions on the next request through current DB role facts, without token reissuance. Admin never bypasses full-scope/onboarding or owner-only Event policies. Removal/general role CRUD, User creation, recovery and Admin Panel/API remain outside this command.

Verification uses synthetic completed Users and the unchanged run-owned Docker guards for actual database invariants; real CLI lifecycle uses a mocked connector. Production configurations are guard fixtures only and never connected. No actual promotion or real email is part of automated checks.
