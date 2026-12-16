# P7 Stage 1 — Development Environment & Contracts

Status: preparation in progress, not accepted. Inspection date: December 16, 2026.
The owner-authorized `auth:indexes --apply` returned uncertain/exit 75; storage
readiness is not reached. The subsequently authorized Atlas compatibility fix and
read-only inspection passed; seven required collections remain absent. Further
apply and startup operations await separate authorization.
No Institution apply, DNS mutation, Resend account mutation, real email or deployment
has been performed. The owner separately authorized committing and
pushing this preparation documentation and reviewed Institution input; this does not
accept Stage 1. Auth runtime implementation must wait for Stage 1 acceptance.

## Approved scope

The owner approved five P7 stages: environment/contracts; auth runtime/coordination;
real OTP/onboarding integration; self-profile/Sessions UI; end-to-end acceptance.
This document covers the first stage only.

- Existing MongoDB Atlas development target; database `unicon_dev`. No new cluster.
- Backend `http://localhost:3000`; frontend `http://localhost:5173`.
- Owned domain `uniconnection.app`; proposed sender subdomain `mail.uniconnection.app`.
- Native fetch, memory-only Access JWT, HttpOnly refresh cookie, single-flight,
  Web Locks and BroadcastChannel. TanStack Query owns server state without persistence.
- Preserve the separate demo composition; production has no demo fallback.
- Real composition uses the default avatar until a storage API exists.
- Session management UI moves into P7; in-app security notifications remain deferred.

The owner reports P5 accepted 17/17 and P6 accepted 3/3 at `dea21b4`, with
392 unit tests, 314 integration tests and all three jobs successful in remote CI 49817935798. These are owner-reported results, not checks rerun here. The merged
frontend baseline is `bb3ae27`. Historical pending-P6 text in shared documents is
superseded by this owner acceptance; update shared handoff summaries during Stage 1
closure without rewriting historical evidence.

## Local inspection

- Initial branch `feat/frontend`, HEAD `bb3ae27`; working tree clean.
- Node `22.19.0`, npm `10.9.3`, matching the retained repository baseline.
- At initial inspection, no private `.env*` files were found directly in the repository root, backend or frontend;
  backend/frontend contain only `.env.example` files.
- At initial inspection, relevant database, authentication, operator, email and API settings were absent
  from this process environment. This does not prove they are absent from another
  checkout, a private file, a secret manager or a running service.
- Backend/frontend dependencies and a compiled backend operator exist. Existing
  `dist` is not fresh-build evidence; rebuild from accepted source before real plans.
- Vite already proxies `/api/` to `http://localhost:3000`; frontend API origin remains
  optional/public and is not consumed by the current presentation.
- Existing `.env` paths are Git-ignored. No private environment file was created,
  copied, modified or printed by the agent.

### Owner-supplied backend configuration follow-up

The owner subsequently added `backend/.env`. A local, network-free inspection using
the current source parsers found:

- File and effective-process configuration both pass `parseEnvironment`; no known
  duplicate settings or inherited overrides were observed.
- All required database/authentication settings are present. This validates their
  configured shape/distinctness, not randomness, historical continuity or DB binding.
- Environment/database are `development` / `unicon_dev`; port, API origin, exact
  frontend origin and empty trusted-proxy list match the approved localhost setup.
- The SRV URI has no database in its path; this is allowed because the explicit
  `MONGODB_DATABASE_NAME` selects the database. This is not live target/permission proof.
- URI option names fall within the operator allowlist. No host, URI, credential,
  signing key, key ID or pin value was emitted.
- `EMAIL_ADAPTER=fake`; no Resend API key is configured. Sender does not yet match
  the proposed mailbox, and the logo URL still uses the illustrative `.example`
  domain. Real email remains unconfigured and unauthorized.
- Operator registry exists but has no development pin. No candidate pin was computed
  from the secret URI and no registry entry was generated. Independent Atlas review
  is still required before validating real-target offline plans.
- The file is Git-ignored and has no group/other read permissions. Its contents
  were not modified. No network or database operation was performed.

### Owner-reviewed Atlas inventory and operator permissions proposal

The owner checked Atlas Dashboard and reports project `UniconWeb`, shared cluster
`Unicon`, Free tier, MongoDB 8.0.40, AWS us-east-1 and a three-node replica set.
The reported database users have separate scopes:

| User          | Reported role                | P7 use                                                            |
| ------------- | ---------------------------- | ----------------------------------------------------------------- |
| `unicon_dev`  | `readWrite` on `unicon_dev`  | Development runtime only                                          |
| `unicon_prod` | `readWrite` on `unicon`      | Not used                                                          |
| `unicon_test` | `readWrite` on `unicon_test` | Not used for P7 provisioning or the disposable integration runner |

An additional offline identity check confirms that the current private `.env` URI
names `unicon_dev`, not either of the other listed users. This does not authenticate
or prove live grants. Cluster hostname/options have not yet been independently
obtained from Atlas Connect, so the operator pin remains unconfirmed. No new cluster
or runtime privilege expansion is proposed.

The following is a code-derived permission proposal for separate operator
credentials, not an applied role or a live authorization test:

| Operation                   | Required application actions                                       | Scope                                                                 |
| --------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Offline plans               | None against MongoDB; no connection                                | Local settings/input only                                             |
| `auth:indexes` apply        | `listCollections`                                                  | Database `unicon_dev` for full metadata inspection (`nameOnly:false`) |
| `auth:indexes` apply        | `listIndexes`, `createCollection`, `createIndex`                   | Each collection in the fixed inventory below, all under `unicon_dev`  |
| `institutions:create` apply | `find`, `insert`, `listIndexes`, `createCollection`, `createIndex` | Only `unicon_dev.institutions`                                        |

The inventory is exactly `users`, `institutions`, `rateLimitStates`,
`emailQuotaCounters`, `otpChallenges`, `sessions`, `emailDeliveries`,
`authSecurityEvents`, `events`, `eventhistories`. Keep spelling/case and do not grant
these actions on every database. The structural command does not need document
`find`/`insert`/`update`/`remove`; Institution creation does not need `update`/`remove`.
Neither command needs `dropDatabase`, `dropCollection`, `dropIndex`, `collMod`,
user/role administration, `dbOwner`, `atlasAdmin` or cluster-wide monitoring grants.
Its topology check uses the driver's supported `hello` command. Cursor continuation
and cleanup use the same authenticated identity; no other-user cursor privilege is
proposed.

Prefer a separate development-only operator user with custom roles for these two
operations (or one reviewed union if explicitly selected). Account/role creation,
resource scope and credential delivery must be agreed separately in Atlas. Atlas
documents custom-role support on Free clusters, with changes potentially taking up
to 30 seconds to propagate. The exact UI/API action/resource mapping must be reviewed
before creating any role; the proposal does not authorize provisioning that user.

The existing built-in `readWrite` role already includes collection/index creation
and destructive actions. Therefore the runtime's disabled automatic DDL is an
application restriction, not a database-level denial of DDL. Do not expand or
silently replace runtime grants, and do not reuse the runtime credential for apply
merely because its existing privileges may permit it. Atlas account/project roles
used to configure database users are separate from these database privileges.

Sources reviewed December 16, 2026:
[Atlas built-in roles](https://www.mongodb.com/docs/manual/reference/built-in-roles/?deployment-type=atlas),
[MongoDB privilege actions](https://www.mongodb.com/docs/manual/reference/privilege-actions/),
[Atlas custom roles](https://www.mongodb.com/docs/atlas/security-add-mongodb-roles/),
[Atlas custom-role action names](https://www.mongodb.com/docs/atlas/reference/custom-role-actions/),
[hello](https://www.mongodb.com/docs/manual/reference/command/hello/).

Next joint action: obtain the credential-free connection identity from Atlas Connect,
independently of both the current and any old `.env`, including target-defining
options. Keep that description in a separate private local file if needed and share
only its path. Compute the reviewed expected pin from that source, then compare the
private runtime/operator configuration offline. Historical key continuity, live
database privileges and any stored limiter binding remain unverified. The shared
cluster does not authorize inspection or mutation of production/test databases.

### Independently reviewed target and real offline plans

This follow-up supersedes the earlier pending-pin and synthetic-only planning status.
The owner independently confirmed via Atlas Connect the credential-free SRV endpoint,
development environment and `unicon_dev`, with no explicit URI query parameters.
The existing implementation computed the expected pin from that independent input:

```text
sha256:89c4a84d2d3cceda6b64d8d6248c1990eda1fe21bc84067e93f2ec63443c7d1c
```

Offline comparison against `backend/.env` passed for protocol, hostname, database,
`unicon_dev` username, normalized options and fingerprint. Both URIs have no query
parameters; SRV normalization supplies `tls=true`. An absent URI database path is
consistent with the explicit `MONGODB_DATABASE_NAME=unicon_dev`. There were no target
key duplicates or mismatches. Credentials were not emitted or changed.

A separate Git-ignored `frontend/.p7-operator/.env` contains exactly `NODE_ENV`,
`MONGODB_URI`, `MONGODB_DATABASE_NAME` and `OPERATOR_TARGETS_JSON`, with the reviewed
development pin. Directory permissions are 0700; file permissions are 0600. Its URI
preserves the current development credential for offline validation only; this does
not select or authorize a credential for future apply. No runtime authentication,
email or signing secrets were copied to the operator environment.

Fresh `npm run build` completed with exit 0. The freshly compiled fingerprint function
reconfirmed the same expected pin and operator registry match. Both commands then
ran through `dist/operator/run.js` from the private operator directory, without
`--apply`, using `test/support/no-network.cjs` as a preload. Their inherited process
environment contained PATH only; dotenv loaded the minimal private operator file.
The Institution command used the reviewed `frontend/review/p7/centennial-college.json`.

| Command               | Exit | Status    | Code                  | Operation ID                           |
| --------------------- | ---- | --------- | --------------------- | -------------------------------------- |
| `auth:indexes`        | 0    | `planned` | `OPERATOR_PLAN_VALID` | `a945303e-e890-4ca6-b97c-629782de8902` |
| `institutions:create` | 0    | `planned` | `OPERATOR_PLAN_VALID` | `4056c18c-05d2-47af-90d2-642a1128c3ca` |

Both audit records report `environment: development` and the pin above. Exact safe
records are retained in the Git-ignored
`frontend/.p7-operator/.env.offline-audits.json`. A private baseline check confirms
`backend/.env` was byte-for-byte unchanged through preparation, build and plans.
No MongoDB connection, apply, user/role/Atlas/DNS change, real email, runtime source
change, commit or push occurred in this follow-up. No tests beyond the requested
build and offline validation are claimed. Live authorization/storage and Institution
state remain unknown; neither planned result claims storage readiness or creation.

The current checkout is `62ec068`, which follows `d4fb227` and already includes
`feat/frontend` in CI push triggers. The workflow was inspected but not modified.

### Dedicated provisioner created by the owner; credential replacement pending

The owner reports creating Atlas custom role `unicon_dev_provisioner` with exactly:

- `listCollections` on database `unicon_dev`.
- `listIndexes`, `createCollection`, `createIndex` on only the ten inventory
  collections listed above, all in `unicon_dev`.
- `find`, `insert` on only `unicon_dev.institutions`.

The owner also reports creating database user `unicon_dev_operator`, assigning only
that role, restricting access to cluster `Unicon`, and granting no additional roles
or privileges. These are owner-confirmed Atlas actions; no live grant verification
or database connection has been performed by the agent. Runtime grants and the main
`backend/.env` remain unchanged.

The owner replaced credentials locally and confirmed completion. Subsequent offline
revalidation passed for `unicon_dev_operator`: protocol, hostname, development
database/environment, no explicit query parameters, normalized `tls=true`, unchanged
independent fingerprint and development registry. Exactly four variables, no
duplicates, Git exclusion and 0700/0600 directory/file permissions were confirmed.
The main runtime `.env` remains byte-for-byte equal to the earlier baseline and
still names `unicon_dev`. Neither environment file was modified by this revalidation.

Both CLI plans were repeated with the dedicated operator configuration, using the
existing compiled build, a clean inherited environment and the existing
network-blocking preload:

| Command               | Exit | Status    | Code                  | Operation ID                           |
| --------------------- | ---- | --------- | --------------------- | -------------------------------------- |
| `auth:indexes`        | 0    | `planned` | `OPERATOR_PLAN_VALID` | `b967aa70-602e-447c-926f-28b3e8ca5b72` |
| `institutions:create` | 0    | `planned` | `OPERATOR_PLAN_VALID` | `8d978097-3291-4e4d-a977-428d9d749c07` |

The records share the unchanged development fingerprint above and are retained in
Git-ignored `frontend/.p7-operator/.env.operator-revalidation-b370e9f8-3808-4dd4-a9d8-726387db3ee3.json`.
No connection or apply occurred. Password presence/URI shape were checked, not live
password validity or database privileges. Earlier plan records remain historical
evidence for the previous credential. No rebuild or broader tests were repeated
because application source and compiled artifacts did not change.

Manual local procedure:

1. Open only `frontend/.p7-operator/.env` in a trusted local editor. Do not print it,
   source it into a shell, put the password in a command, or paste credentials into
   chat. Do not edit `backend/.env`.
2. In `MONGODB_URI`, replace only the username/password authority portion with the
   dedicated operator credentials. Keep the protocol, hostname, trailing slash and
   absence of query parameters unchanged:

   ```dotenv
   MONGODB_URI=mongodb+srv://unicon_dev_operator:<URI_ENCODED_PASSWORD>@unicon.zicxxjh.mongodb.net/
   ```

   The password placeholder is not a usable credential. Insert the actual password
   privately, percent-encoded as a URI password component where necessary (for
   example, a literal `@` must become `%40`). Do not encode the entire URI or
   double-encode an already encoded password. Do not add URI options.

3. Preserve `NODE_ENV=development`, `MONGODB_DATABASE_NAME=unicon_dev` and the exact
   existing development registry/pin. Keep exactly the four operator variables;
   do not add runtime secrets. Keep directory mode 0700 and file mode 0600, and
   avoid editor backup copies outside the private directory.
4. Confirm completion in chat without the URI or password. Only after confirmation
   will the agent compare username, protocol, hostname, database, normalized options
   and the agreed fingerprint offline, check Git exclusion and file permissions,
   and rerun both offline plans with the network-blocking preload. Any mismatch
   stops the work; no URI/options/pin repair is automatic.

The expected pin is unchanged because credentials are excluded from target identity.
Do not replace it or derive a new approved pin from the edited URI.

### Apply invocations and authorized structural attempt

These commands require successful offline revalidation of the new operator
credential configuration and a separate explicit approval for the specific apply.
They deliberately omit the offline-only network-blocking preload; running either
command will connect to Atlas. Clean inherited environments prevent unrelated shell
database/authentication settings from overriding the operator `.env`. Credentials
remain in the private file and never appear as command arguments.

The first operation below was subsequently authorized and executed once, returning
uncertain as recorded below. **Do not rerun without separate review/authorization.**

```sh
cd /Users/vadimiskakov/Centennial/UniCon-frontend/frontend/.p7-operator
env -i PATH="$PATH" node /Users/vadimiskakov/Centennial/UniCon-frontend/backend/dist/operator/run.js auth:indexes \
  --environment development \
  --expect-database unicon_dev \
  --expect-target 'sha256:89c4a84d2d3cceda6b64d8d6248c1990eda1fe21bc84067e93f2ec63443c7d1c' \
  --apply
```

Required confirmed outcome: `status: ready`, `code: AUTH_INDEXES_READY`, exit 0.
Conflict/uncertain/error is a stop for inspection, not permission to repair, retry
automatically or continue to Institution creation. Metadata creation is not an
atomic transaction; uncertainty must not be described as rollback.

Second proposed operation, **only after confirmed storage readiness and separate
approval of Institution apply**:

```sh
cd /Users/vadimiskakov/Centennial/UniCon-frontend/frontend/.p7-operator
env -i PATH="$PATH" node /Users/vadimiskakov/Centennial/UniCon-frontend/backend/dist/operator/run.js institutions:create \
  --input-file /Users/vadimiskakov/Centennial/UniCon-frontend/frontend/review/p7/centennial-college.json \
  --environment development \
  --expect-database unicon_dev \
  --expect-target 'sha256:89c4a84d2d3cceda6b64d8d6248c1990eda1fe21bc84067e93f2ec63443c7d1c' \
  --apply
```

Required confirmed outcome: created/`INSTITUTION_CREATED` or
noop/`INSTITUTION_UNCHANGED`, exit 0, with the stable affected ID. No conflict grants
permission to update, transfer domains or drop anything. Neither prepared command
authorizes the other. New-credential offline revalidation and repeated plans passed
as recorded above. The structural apply was then authorized once; its uncertain
outcome below blocks progression. Institution apply remains a later independent
approval after confirmed storage readiness.

### Authorized auth:indexes apply — uncertain; stopped

The owner authorized only `auth:indexes --apply`. Immediately before execution,
offline checks confirmed the operator username, target, registry, private file
permissions and unchanged runtime environment. The exact structural command above
ran once with a clean inherited environment and no offline network-blocking preload.

```json
{
  "operationId": "74934a0a-29bc-4908-8aac-828e198527e9",
  "command": "auth:indexes",
  "status": "uncertain",
  "code": "OPERATOR_UNCERTAIN",
  "environment": "development",
  "targetFingerprint": "sha256:89c4a84d2d3cceda6b64d8d6248c1990eda1fe21bc84067e93f2ec63443c7d1c"
}
```

Process exit code: **75**. There was no `AUTH_INDEXES_READY` acknowledgment. The safe
audit does not reveal the underlying cause or establish which, if any, structural
writes took effect. Do not claim no writes or rollback. No automatic retry, repair,
Institution apply or further database connection was performed. Preserve the
uncertain state until separately agreed read-only diagnosis establishes the actual
target state and any next action is reviewed.

The exact safe record and exit code are retained privately in Git-ignored
`frontend/.p7-operator/.env.auth-indexes-apply-74934a0a-29bc-4908-8aac-828e198527e9.json`.
The main runtime `.env` remains byte-for-byte equal to its baseline. No application
source, Atlas roles/users, DNS, email or runtime secrets changed; no commit/push.

### Atlas exact-name metadata compatibility fix — local review candidate

The owner separately authorized the narrow reader fix, regression coverage, full
local checks and a subsequent read-only inspection of the independently pinned
Atlas development target. No repeated apply or database write was authorized.
The prior read-only diagnosis established that Atlas rejected the reader's
`listCollections({ name: { $in: expectedCollectionNames } })` with code 8000,
`AtlasError`, `can't get regex from filter doc not a regex`; exact-name queries
worked with the existing operator role. No permission expansion was required.

`readAuthenticationStorage` now sequentially requests `{ name: contract.name }`
for each of the unchanged ten fixed inventory entries. Every query retains
`nameOnly: false` and `maxTimeMS: 5000`; index inspection retains
`includeBuildUUIDs: true` and `timeoutMS: 5000`. Collection options, index contracts,
full read-only preflight before any DDL, topology checks, readiness/error behavior,
operator guards, audit semantics and all timeout budgets remain unchanged.

The unit mock rejects non-string metadata names, including `$in`, and checks exact
filter/options and build-aware index command/options. Two new regressions verify
complete inventory reads, absent collections and a late metadata failure that
prevents DDL and maps readiness to unavailable. Existing structural conflict and
unfinished-build cases continue to exercise full preflight.

Local verification on Node 22.19.0/npm 10.9.3:

- Backend lint, format check, typecheck and clean build pass.
- All **394/394** network-blocked unit tests pass, including both new regressions.
- All **314/314** isolated integration tests pass (44.65s Node duration), using the
  existing run-owned local Docker replica set, pool two and 90-second deadline.
  Runner-owned container cleanup completed successfully; no Atlas test DB was used.
- Frontend typechecked production build passes. No application server was started.
- `git diff --check` passes. No dependency, lockfile or runtime configuration change.

After these checks, a one-shot local diagnostic imported the freshly built reader,
topology check and pure inspector; it did not import app/server, models or apply.
It parsed only the private operator settings, checked development/database,
`unicon_dev_operator` and the existing registry against the independently approved
pin above before connecting. Driver options matched the finite operator settings,
with implicit collection/index creation disabled. An initial sandbox attempt
failed at connection; the separately approved network execution then succeeded.
No raw driver errors, credentials or document contents were emitted.

Successful read-only diagnostic operation ID:
`d5b0ba9c-451c-48ef-82ab-2f9e6ce55635`; process exit **0**.

| Check                              | Observed result                                                                                                               |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Target                             | Approved development `unicon_dev`, unchanged independent fingerprint                                                          |
| Topology                           | Compatible writable replica set with logical sessions                                                                         |
| Metadata                           | All ten exact-name queries pass, without AtlasError                                                                           |
| Existing collections               | `users`, `events`, `eventhistories`                                                                                           |
| Compatibility                      | Existing metadata/options/indexes pass unchanged preflight                                                                    |
| Missing collections                | `institutions`, `rateLimitStates`, `emailQuotaCounters`, `otpChallenges`, `sessions`, `emailDeliveries`, `authSecurityEvents` |
| Complete storage readiness         | **Not ready**; missing structure remains                                                                                      |
| Observed commands after connection | `hello`, ten `listCollections`, three build-aware `listIndexes`, `endSessions` cleanup                                        |
| Private files                      | Operator and runtime `.env` byte digests unchanged before/after                                                               |

No DDL, entity write, Institution creation, permission change, production/test Atlas
access, DNS/Resend operation, real email, backend startup, commit or push occurred.
Centennial College remains unregistered because `institutions` does not exist.
This result neither changes the prior uncertain apply audit nor claims rollback
or attributes creation of existing collections to that invocation. Metadata reads
are observations, not an atomic snapshot or proof of future write permissions.

Stop for owner review and separate commit/push/remote CI acceptance. Repeating
`auth:indexes --apply`, Institution apply, Fake Email startup, Resend/smoke and
Stage 1 acceptance remain separate subsequent steps. Do not begin Stage 2.
Suggested commit: `fix(auth): inspect Atlas storage metadata by exact collection name`.

## Public DNS observations

Read-only queries through the system resolver returned:

| Name                                           | Observation                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------ |
| `uniconnection.app` NS                         | Cloudflare: `steven.ns.cloudflare.com`, `hattie.ns.cloudflare.com` |
| `resend._domainkey.mail.uniconnection.app` TXT | Public DKIM key present; key content omitted here                  |
| `send.mail.uniconnection.app` TXT              | `v=spf1 include:amazonses.com ~all`                                |
| `send.mail.uniconnection.app` MX               | Priority 10, `feedback-smtp.us-east-1.amazonses.com`               |
| `_dmarc.uniconnection.app` TXT                 | `v=DMARC1; p=none;`                                                |
| `_dmarc.mail.uniconnection.app` TXT            | NXDOMAIN at observation time                                       |
| `mail.uniconnection.app` MX/TXT                | No answers in the initial short queries                            |

These observations are not proof of account ownership, authoritative DNS consensus,
Resend verification, current region, tracking settings or successful delivery.
Do not infer that an absent subdomain DMARC record requires a new record. Compare
existing records and inherited policy with the selected Resend domain first.
Do not create a duplicate SPF record or replace working DKIM/MX records by assumption.

## Joint setup sequence

1. Locate the existing private development configuration. The owner should supply
   only its local path, not credentials in chat. Inspect allowlisted configuration
   privately; report field presence, validation and target-match results only.
   Recover existing OTP/refresh/rate keys before considering new keys. A populated
   development database may already bind `RATE_LIMIT_KEY`; never regenerate it,
   delete binding/state or reset budgets to bypass a mismatch.
2. Independently review Atlas project/cluster, environment ownership, replica-set
   transaction support, intended database, network access and scoped credentials
   using the owner's Atlas inventory. Confirm that this is the development target
   and that credentials are scoped to `unicon_dev`; selecting a database name alone
   does not constrain a broadly privileged account. Any Atlas configuration change
   requires approval of the concrete operation.
3. Establish the operator pin from the independently reviewed credential-free
   endpoint/database/options description. The exact URI option set matters. The
   operator accepts only `authSource`, `replicaSet`, `directConnection`, `tls`/`ssl`,
   `retryWrites`, `loadBalanced` and `w=majority`. Typical Atlas convenience options
   outside this allowlist must be reviewed, not silently stripped. Never derive
   an approved registry entry automatically from the current secret URI. Compare
   current configuration against the independently approved pin offline.
4. Privately prepare a minimal operator environment containing only `NODE_ENV`,
   `MONGODB_URI`, `MONGODB_DATABASE_NAME` and `OPERATOR_TARGETS_JSON`. Use an approved
   development entry in the registry, not an empty/default registry. Build backend
   source, then run the two offline commands below. Successful plans prove input
   and target binding only, not live storage readiness or Institution absence.
5. Present the exact `auth:indexes` apply invocation and target for separate approval.
   Only after approval may it connect, inspect and create missing fixed-inventory
   structure. Preserve conflict/uncertain outcomes; no drop, reset, index removal,
   automatic repair or retry after uncertainty without review. Ready requires
   `AUTH_INDEXES_READY`, not merely an exit without a known error.
6. Present the exact `institutions:create` apply invocation and reviewed input for
   separate approval. Accept confirmed created/noop only. Conflicts never authorize
   an update or domain transfer. Do not create/promote administrators for P7.
7. Prepare the private runtime environment with the localhost settings below and
   recovered/privately provisioned distinct secrets. Validate offline first, then
   agree on a read-only startup/health check against the reviewed Atlas target.
   Startup verifies storage; it must not provision it. Remain on Fake Email until
   the Resend configuration and specific real-mail operation are approved.
8. Together inspect the existing Resend account/team and the
   `mail.uniconnection.app` domain: ownership, verification, region and exact
   provider-displayed DNS values. Compare with the observations above. Prepare a
   per-record change list only if needed; approve each concrete DNS operation
   before applying it. Do not change Centennial DNS or receiving mail routing.
9. Agree on a sender mailbox (proposal: `security@mail.uniconnection.app`) and a
   monitored support/reply arrangement. Prepare a development sending-only API key,
   restricted to the sending domain where supported; creation is a separate
   account operation. Store the key privately on backend only. Check account quotas,
   other usage and open/click tracking OFF before enabling delivery.
10. Select an actually reachable owned HTTPS URL for the existing versioned
    `backend/src/shared/email/assets/unicon-logo-v1.png`. Hosting is not implemented
    by the API; no asset deployment is authorized here. `EMAIL_LOGO_URL` is required
    by delivery preparation even in development. Do not retain the illustrative
    `.example` URL for accepted real delivery. Verify image-disabled readability too.
11. Prepare a bounded manual delivery plan with the owner as the sole approved
    recipient. Approve the concrete send operation separately; retain default
    admission/budgets and account for security emails on later sign-ins. CI and
    automated tests continue using Fake and synthetic disposable data. First
    manually approved OTP delivery can verify environment readiness; the full
    frontend onboarding journey belongs to Stage 3 and final acceptance to Stage 5.

## Offline operator plans

The commands below are the original preparation templates. Real-target offline
validation subsequently passed as recorded above using the independent reviewed
pin and private operator environment. No template command contains `--apply`.

After privately preparing the minimal operator environment, choose its working
directory and run the freshly built operator by absolute path. `--expect-target`
must contain the independently reviewed pin, matching the development registry.
The placeholders deliberately cannot produce an accepted real plan.

```sh
cd /ABSOLUTE/PRIVATE/OPERATOR_DIRECTORY

node /ABSOLUTE/REPOSITORY/backend/dist/operator/run.js auth:indexes \
  --environment development \
  --expect-database unicon_dev \
  --expect-target 'REPLACE_WITH_INDEPENDENTLY_REVIEWED_SHA256_PIN'

node /ABSOLUTE/REPOSITORY/backend/dist/operator/run.js institutions:create \
  --input-file /ABSOLUTE/REPOSITORY/frontend/review/p7/centennial-college.json \
  --environment development \
  --expect-database unicon_dev \
  --expect-target 'REPLACE_WITH_INDEPENDENTLY_REVIEWED_SHA256_PIN'
```

The entrypoint loads `.env` from its working directory without overriding inherited
variables. Privately check for inherited database/operator overrides; never print
them or pass credentials in command arguments. No HTTP/JWT/Resend secrets are needed
for these commands. The JSON input must be a regular UTF-8 file, not a final-component
symlink. Its contents reproduce the already-approved Centennial payload exactly.

Each offline command must return exit 0 with `status: planned` and
`code: OPERATOR_PLAN_VALID`. Preserve the safe audit record privately. An offline
success does not establish an Institution ID, insert data or verify existing indexes.

## Runtime configuration contract

| Setting                                                              | Development value / action                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `NODE_ENV`                                                           | `development`                                                                   |
| `PORT`                                                               | `3000`                                                                          |
| `MONGODB_DATABASE_NAME`                                              | `unicon_dev`                                                                    |
| `MONGODB_URI`                                                        | Existing reviewed Atlas connection, private                                     |
| `API_ORIGIN`                                                         | `http://localhost:3000`                                                         |
| `FRONTEND_ORIGINS_JSON`                                              | `["http://localhost:5173"]`                                                     |
| `TRUSTED_PROXY_CIDRS_JSON`                                           | `[]`; no broad proxy trust                                                      |
| `JWT_SECRET`, `OTP_KEYS_JSON`, `REFRESH_KEYS_JSON`, `RATE_LIMIT_KEY` | Distinct private values; recover existing bindings/key history first            |
| `EMAIL_ADAPTER`                                                      | `fake` initially; explicit reviewed switch to `resend` later                    |
| `EMAIL_FROM`                                                         | Proposal `security@mail.uniconnection.app`; owner/provider confirmation pending |
| `EMAIL_LOGO_URL`                                                     | Actual owned HTTPS versioned PNG; URL/hosting pending                           |
| `RESEND_API_KEY`                                                     | Private backend-only sending key; not available locally                         |
| `AUTH_POLICIES_JSON`                                                 | No new overrides or rate changes                                                |
| Frontend `VITE_API_URL`                                              | Empty for the existing same-origin development `/api/` proxy                    |

Use `localhost` consistently in the browser, not `127.0.0.1`. If 5173 is occupied,
stop/review the conflicting service; do not silently accept another frontend origin.
Future auth requests use `X-UniCon-Client: web`, browser-owned Origin and cookie
transport; bodyless operations remain physically bodyless. Current development
cookie is host-only `unicon-refresh-dev`, HttpOnly, SameSite Strict, Path `/`,
non-Secure on HTTP localhost. Never expose credentials through Vite variables,
logs, committed files, localStorage or sessionStorage.

## Verification performed during preparation

The approved Centennial JSON passed the current source schema. An offline rehearsal
loaded current backend TypeScript through in-memory transpilation and exercised
`runOperator` for both commands using a synthetic `.invalid` target, ephemeral
in-memory secrets and an explicitly synthetic pin. Both returned exit 0,
`planned` / `OPERATOR_PLAN_VALID`. A synthetic localhost/Fake runtime configuration
also passed `parseEnvironment`; this does not verify the proposed logo URL exists.
Injected connection/write/cleanup functions and socket connection traps recorded
zero calls. No real target was supplied or validated. This is a narrow rehearsal,
not a fresh backend build, real CLI-entrypoint check, full test suite or live plan.

The two new artifacts pass targeted Prettier checks. No existing application source,
package, lockfile or private configuration changed. Both-app builds/tests have not
been rerun for this documentation/input-only preparation.

## Stage 1 acceptance evidence still required

- [x] Existing private configuration located and safely validated offline; historical
      key continuity and live target/permissions remain unverified.
- [x] Independent Atlas Connect target/pin reviewed and compared offline; live grants
      and separately proposed operator permissions remain unverified/unapplied.
- [x] Both real-target offline plans return `OPERATOR_PLAN_VALID` with exit 0.
- Separately approved storage/Institution operations return confirmed outcomes.
- Backend startup verifies readiness against the approved development target;
  frontend uses the fixed localhost port. No auth runtime source changes.
- Resend verification/DNS/tracking/quota/key/sender/logo settings reviewed;
  any actual changes and mailbox smoke separately approved and evidenced.
- Appropriate both-app checks and updated shared handoff status, with secrets and
  personal mailbox/OTP values omitted. Final owner acceptance before Stage 2.

References: [operator runbook](../../../docs/OPERATOR_RUNBOOK.md),
[email delivery](../../../docs/EMAIL_DELIVERY.md),
[OpenAPI](../../../docs/openapi.yaml),
[profile/onboarding](../../../docs/PROFILE_ONBOARDING.md),
[Resend domains](https://resend.com/docs/dashboard/domains/introduction),
[Resend API keys](https://resend.com/docs/dashboard/api-keys/introduction).
