# P7 Stage 1 — Development Environment & Contracts

## Session recovery checkpoint — December 16, 2026

Read-only recovery found branch `feat/frontend`, HEAD and local remote-tracking
ref `012064081e66e02ada0ac299c3dff7c49fd8da49`, with a clean worktree before this
documentation update. Earlier future-work/acceptance statements below are historical;
the current MVP and runtime implementation are described in `docs/MVP_DEMO.md` and
the Stage 2 evidence. No completed provisioning or mailbox smoke was repeated.

The current private backend `.env` passes the compiled pure `parseEnvironment`
validator without database/network access. It now selects `EMAIL_ADAPTER=resend`,
not the Fake adapter recorded during the earlier smoke. Sender, API key and
controlled HTTPS versioned PNG URL are configured; values are omitted. Timeout is
5000ms, maximum retries one and provider HTTP policy two requests/second. This
inspection neither changes the file nor establishes when/by whom it changed,
credential validity, current provider settings or live delivery. Starting the
backend with this configuration enables real mail; no startup/send was performed.

Owner-confirmed receipt remains established. The prior private MIME inspection
found the expected image element and receiver SPF softfail, two DKIM failures and
DMARC failure. Root cause and Outlook rendering remain unresolved. Current DNS,
asset reachability and provider state have not been rechecked in this recovery.
Next diagnosis should compare the original message's sanitized authentication
failure reasons, signing domains/selectors and envelope sender against current
read-only DNS/provider facts before proposing any configuration change. No `.eml`
was found by the recovery worktree file scan; do not infer deletion or reconstruct
private message data. No new mailbox smoke is authorized.

### Failed remote CI at this HEAD

[CI run 49927501549](https://github.com/jjbacnis/UniCon/actions/runs/49927501549)
was inspected through GitHub job logs and confirms this exact HEAD:

- Backend: **397/398 passed, one failed**. `Event list retains query scope and maps
  authenticated DTOs`, `backend/test/event-controller.test.js:58`, fails its query
  assertion: the actual query includes a visibility-exclusion predicate. This
  observation is not a root-cause determination or permission to remove privacy
  filtering/weaken the assertion.
- Browser coordination: **34/36 passed, two failed**. `verify versus queued refresh
  shares the new identity and rejects old private reads` fails at
  `frontend/test/browser/coordination.spec.ts:217`: expected `ok`, received
  `CREDENTIAL_OUTCOME_UNCERTAIN`. `actual simultaneous expiry reads across tabs
  share one replacement Access` fails at line 601 with
  `ORPHANED_CREDENTIAL_OPERATION`. Neither failure is classified as flaky or fixed.
- Frontend Vitest **82/82**, frontend lint/format and production/demo builds passed;
  backend lint/format/typecheck passed. Isolated MongoDB integration was **skipped**,
  not successful.

No tests were changed, disabled or rerun, and no fresh local test/build success is
claimed. These failures remain open; this run does not establish P7 acceptance.

Status: backend/provider smoke and owner-confirmed receipt complete; missing
in-message logo in Outlook and final Stage 1 acceptance remain open. Inspection date: December 16, 2026.
The first owner-authorized `auth:indexes --apply` returned uncertain/exit 75.
After the Atlas compatibility fix at `08c2235`, successful remote CI and a separately
authorized repeat apply, storage readiness is now confirmed: `AUTH_INDEXES_READY`,
exit 0. The owner accepted `08c2235` and this structural outcome, independently
confirmed all three remote CI jobs successful, then authorized one Institution
apply. Centennial College is now created with confirmed `INSTITUTION_CREATED`,
exit 0. The subsequently owner-authorized development startup with Fake Email,
startup storage verification, public health check and clean shutdown all passed.
The owner accepted `33f0824`, canonical logo synchronization and the email
configuration findings, confirmed tracking OFF and available quota, then authorized
one real OTP request. Startup/health, the single request, provider acceptance and
clean shutdown passed. The owner confirmed receipt and required text, but reports
the in-message logo missing in Outlook with no download-images prompt. Visual
acceptance remains open. No agent
DNS/R2/Resend-account mutation or deployment was performed. The current follow-up
is not committed/pushed; Auth Runtime waits for separate Stage 2 authorization.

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

### Authorized repeat auth:indexes apply — ready

The owner explicitly authorized a repeat `auth:indexes --apply` after the Atlas
compatibility fix was committed and pushed as `08c2235`. Before execution:

- Working tree was clean on `feat/frontend` at
  `08c223515664502ecc1e5f245e5ca9a21e033f6a`.
- Remote [CI run 49833638195](https://github.com/jjbacnis/UniCon/actions/runs/49833638195)
  has all three jobs successful: backend quality/types/tests, frontend quality/build
  and isolated MongoDB integration. These results were queried directly.
- A fresh backend build passed. Offline validation reconfirmed exactly the four
  private operator variables, private file/directory permissions,
  `unicon_dev_operator`, development/`unicon_dev` and the unchanged independently
  reviewed registry/fingerprint. No credentials or URI were emitted.
- The freshly built real CLI offline plan passed under the network-blocking preload:
  `planned` / `OPERATOR_PLAN_VALID`, exit 0, operation ID
  `56d50c3a-0e3f-4efe-90d8-2c3f0cea0266`.

The exact structural invocation documented above then ran **once**, without the
network-blocking preload, from the private operator directory with a clean inherited
environment containing only PATH. The existing CLI retained all target guards,
complete preflight, DDL restrictions, finite budgets and final full verification.

```json
{
  "operationId": "f6798a6c-74b3-4411-b2a6-e396bb26e13f",
  "command": "auth:indexes",
  "status": "ready",
  "code": "AUTH_INDEXES_READY",
  "environment": "development",
  "targetFingerprint": "sha256:89c4a84d2d3cceda6b64d8d6248c1990eda1fe21bc84067e93f2ec63443c7d1c"
}
```

Process exit: **0**. The command's mandatory final topology and complete metadata /
build-aware index verification confirmed aggregate structural readiness. This is
an observation of required structure, not an attribution of every created index
or a guarantee of future permissions/transaction success. The earlier uncertain
audit remains unchanged historical evidence; no rollback is inferred.

The exact safe audit, exit code and private-file equality results are retained in
Git-ignored `frontend/.p7-operator/.env.auth-indexes-apply-f6798a6c-74b3-4411-b2a6-e396bb26e13f.json`.
The new plan record is retained alongside it with its operation ID. Byte digests
confirm both runtime and operator `.env` files were unchanged during each invocation.

No Institution/User/admin creation, document/budget/binding write, production/test
Atlas access, runtime configuration/permission/DNS/Resend change, real email or
backend startup was performed. No additional commit/push is included in this apply
follow-up. Centennial College provisioning remains a separately authorized
`institutions:create --apply` operation. Fake Email startup, Resend configuration /
controlled OTP smoke and Stage 1 acceptance remain later independent steps; Stage 2
is not started.

### Authorized Centennial College Institution apply — created

The owner accepted commit `08c2235` and the successful structural apply, reported
independent confirmation that all three remote CI jobs succeeded, and explicitly
authorized **one** `institutions:create --apply` using the existing operator target
and `frontend/review/p7/centennial-college.json`. Conflict/error/uncertainty would
stop the operation without another invocation or data repair.

Before connection, the unchanged compiled operator from the successful fresh build
above revalidated the existing development registry against the independently
approved fingerprint. Offline checks confirmed `unicon_dev`, `unicon_dev_operator`,
exactly the four operator variables and private directory/file permissions. The
tracked input has no changes relative to HEAD, is a regular file, passes the
Institution schema and exactly matches the approved Centennial payload. No runtime
configuration, credential or permission was changed.

The real CLI plan ran with the network-blocking preload and a clean inherited
environment containing only PATH: `planned` / `OPERATOR_PLAN_VALID`, exit **0**,
operation ID `06207cb1-0d1f-42e0-ba87-a88562e67f17`. This was offline validation,
not a live existence check. The exact Institution apply command documented above
then ran once from the private operator directory, without the network-blocking
preload, using the existing CLI guards, index verification and operation budgets.

```json
{
  "operationId": "d80e370f-c34a-44ad-a831-32468d9b82f2",
  "command": "institutions:create",
  "status": "created",
  "code": "INSTITUTION_CREATED",
  "environment": "development",
  "targetFingerprint": "sha256:89c4a84d2d3cceda6b64d8d6248c1990eda1fe21bc84067e93f2ec63443c7d1c",
  "affectedId": "6b22afd154b641fabdc914b6"
}
```

Process exit: **0**. The existing operator confirmed creation after required index
verification and acknowledged insertion. The stable Institution ID is
`6b22afd154b641fabdc914b6`. No second invocation was made to demonstrate noop; the
created acknowledgment is the evidence for this authorized operation.

Exact safe audit, exit code and input/private-file equality results are retained in
Git-ignored `frontend/.p7-operator/.env.institutions-create-apply-d80e370f-c34a-44ad-a831-32468d9b82f2.json`,
with the offline plan record alongside it. Byte digests confirm the approved JSON
input, runtime `.env` and operator `.env` were unchanged during each invocation.
Both new records use mode 0600. No credentials, URI, raw provider/driver error or
personal data were emitted.

Only the approved Institution operation was performed; no User/admin provisioning,
backend startup, email, production/test Atlas access, permission/DNS/Resend change,
application source change or commit/push occurred. The earlier structural-apply
notes remain historical evidence for that operation. Fake Email startup and later
Resend/controlled OTP smoke require separate authorization. Stage 1 remains in
progress, with no automatic Stage 2 continuation.

Documentation verification: targeted Prettier and `git diff --check` pass. Existing
local tests and remote CI evidence above apply to unchanged application source;
no additional test/build or startup result is claimed for this operator-only task.
Suggested documentation commit:
`docs(p7): record development storage and Centennial provisioning outcomes`.

### Authorized development backend startup / health / shutdown — passed

The owner accepted the confirmed Institution creation and completion of MongoDB
preparation, then authorized one development backend smoke using the existing
`backend/.env`, runtime user `unicon_dev` and `EMAIL_ADAPTER=fake`. No further
operator command or authentication request was included.

Initial port inspection found port 3000 occupied by Node PID 33724, with its working
directory in the separate `/Users/vadimiskakov/Centennial/UniCon/backend` checkout.
The agent did not signal that process. The owner stopped it and confirmed the port
was free. Subsequent `lsof` inspection and short bind/release probes on both loopback
families confirmed availability before starting the authorized backend.

Offline runtime checks used the existing parsers without emitting private values:

- `development` / `unicon_dev`, URI username `unicon_dev`, port 3000, Fake Email.
- Runtime target fingerprint matches the independently reviewed pin above; no pin
  was regenerated or registry modified.
- API/frontend origins are `http://localhost:3000` / `http://localhost:5173`, with no
  trusted-proxy ranges. The runtime environment contains no duplicate settings.
- All 116 emitted application JavaScript modules exist and are newer than their
  corresponding TypeScript sources and build configuration/package inputs. Source
  and HEAD are unchanged since the fresh successful build recorded above; no
  rebuild or additional full test run was needed for this startup-only task.

A temporary local smoke harness outside the repository called the real exported
`dist/server.js` `start()` from the backend directory with a clean inherited
environment containing PATH only. The unchanged startup function itself loaded
`backend/.env`, validated configuration, connected through the real guarded runtime
connector and awaited aggregate storage verification before creating/listening on
the HTTP server. No readiness function, app factory or database adapter was replaced.
Reaching the listener therefore confirms actual startup storage verification, not
merely a separately invoked check. Runtime model/connection implicit DDL remained
disabled by existing application code.

The only HTTP request was `GET http://localhost:3000/api/health`, without credentials,
Origin, cookies or a request body. The actual router contract is public static
health: **HTTP 200**, `Content-Type: application/json; charset=utf-8`, body
`{"success":true,"status":"ok"}`, no `Set-Cookie`. Health does not itself query
storage; startup verification and the health response are separate evidence.

Safe startup / health / shutdown output (application lines and explicit harness
observations; no URI, credentials, configuration objects or personal data):

```text
Preflight passed: current build, approved development target, runtime unicon_dev, Fake Email; port 3000 free.
MongoDB connected
Startup passed: real start() completed storage verification before listening on port 3000.
==== The app is running on http://localhost:3000
GET /api/health -> HTTP 200 {"success":true,"status":"ok"}; no Set-Cookie.
Shutdown: owned HTTP server closed.
Shutdown: owned MongoDB connection closed.
Shutdown verified: no listener on port 3000 (IPv4/IPv6 connection refused).
```

The application also emitted one allowlisted completion record for the GET: status
200, completed, duration 1.897ms. The harness explicitly closed idle connections,
awaited HTTP `server.close()` and then `mongoose.disconnect()`. MongoDB readyState
was zero; IPv4/IPv6 connection probes returned ECONNREFUSED. An independent final
`lsof -nP -iTCP:3000 -sTCP:LISTEN` returned no listener. The harness process exited
**0**. Its shutdown hooks are temporary verification scaffolding, not a new
application signal/shutdown implementation.

Smoke operation ID: `ddace897-3516-47b5-b868-54506f4ec996`. A safe structured record
including configuration facts, health result, startup/shutdown observations and
file equality checks is retained with mode 0600 in Git-ignored
`frontend/.p7-operator/.env.runtime-smoke-ddace897-3516-47b5-b868-54506f4ec996.json`.
Before/after byte digests confirm application TypeScript sources and both private
`.env` files are unchanged. No OTP, User, Session, operator invocation, email,
permission/DNS/Resend change, application source edit or commit/push occurred.

For an owner-controlled foreground start with the same existing Fake configuration
and current build, first ensure port 3000 is free, then run:

```sh
cd /Users/vadimiskakov/Centennial/UniCon-frontend/backend
env -i PATH="$PATH" npm start
```

This loads the private backend `.env` without inherited application setting
overrides. Stop the foreground process with Ctrl+C when finished. The smoke's
explicit HTTP/MongoDB close verification does not claim equivalent graceful signal
handling is implemented by the ordinary `npm start` entrypoint.

Targeted documentation Prettier and `git diff --check` pass. MongoDB preparation,
Institution provisioning and this Fake Email startup smoke are evidenced. Resend
configuration, controlled OTP smoke and final Stage 1 acceptance remain pending;
Auth Runtime / Stage 2 has not started.
Suggested documentation commit:
`docs(p7): record provisioning and Fake Email backend startup verification`.

### Email infrastructure follow-up — validated offline, real sending pending

The owner reports manual setup of Resend domain `mail.uniconnection.app`: Verified,
region us-east-1, verified DKIM/SPF/MX, sending enabled, receiving disabled, and a
separate `unicon-dev` Sending Access key restricted to this domain. Tracking was not
configured. These are owner-reported dashboard facts, not an independent provider
API/domain/key permission test. Tracking not configured does **not** confirm open
and click tracking are OFF; both settings and account quota/other usage still need
explicit review before real sending.

The owner also reports Cloudflare R2 bucket `unicon-public-assets`, custom domain
`assets.uniconnection.app`, minimum TLS 1.2 and disabled Public Development URL.
Only the public asset was fetched here; no R2, DNS, permission, Resend or secret
mutation was performed, and no authenticated provider call was made.

The first offline parser check rejected the owner-supplied display-form sender
`UniCon <noreply@mail.uniconnection.app>`: `EMAIL_FROM` accepts a mailbox only. The
existing Resend adapter formats it as `Unicon <mailbox>` itself. The owner then
updated `.env` privately. A fresh parser check confirmed this current configuration:

```dotenv
EMAIL_ADAPTER=fake
EMAIL_FROM=noreply@mail.uniconnection.app
EMAIL_LOGO_URL=https://assets.uniconnection.app/email/unicon-logo-v1.png
RESEND_API_KEY=<private; present, never emitted>
```

Both the actual current configuration and a separate in-memory copy with only
`EMAIL_ADAPTER=resend` pass `parseEnvironment`. The persisted adapter remains Fake.
The development target matches the existing independently approved fingerprint and
URI user `unicon_dev`. The parser validates API-key shape/presence/distinctness,
not provider authenticity, scope or deliverability. Effective email settings remain
5000ms timeout, one retry (at most two transport attempts per logical delivery),
two provider HTTP requests/second; OTP remains six digits, 600-second lifetime,
60-second resend cooldown, maximum three resends and five incorrect attempts.
No configuration was changed by the agent. A post-recheck private digest baseline
confirms the owner-updated `.env` remains byte-for-byte unchanged during the rest
of this task; earlier invalid-sender results are historical, not the current state.

#### Published logo verification and mismatch

Historical comparison before the owner's canonical-asset decision below. The
mismatch was subsequently resolved by the explicitly authorized local sync; the
published R2 file was not changed.

Read-only HTTPS GET of
`https://assets.uniconnection.app/email/unicon-logo-v1.png` returned **HTTP 200**,
`Content-Type: image/png`, **9006 bytes**, with no redirect. Normal certificate
verification was retained and curl required HTTPS/TLS 1.2 or newer. This is public
availability evidence, not an independent audit of the Cloudflare minimum-TLS rule.
The sandbox initially blocked DNS; the authorized network execution succeeded.

Both published and local files have valid PNG signatures, complete chunk bounds,
CRC checks, deflate streams and RGBA scanline/filter structure; system image tooling
also recognizes both PNGs. Their content differs:

| Property   | Published asset                                                    | Repository versioned asset                                         |
| ---------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Dimensions | 512 × 512                                                          | 480 × 480                                                          |
| Bytes      | 9006                                                               | 18279                                                              |
| Encoding   | 8-bit RGBA, non-interlaced                                         | 8-bit RGBA, non-interlaced                                         |
| Alpha      | Transparent pixels present                                         | Fully opaque                                                       |
| SHA-256    | `82f47c552f6d7f1d1717e7fa9329b57e9ec239becfa52ad33ce79a952a2b09b0` | `da1872689ae4ca97b493ef5bfc13d7018fc238875a6ef42c648fd26b1c968dbf` |

Direct image inspection also shows different contours/padding. The hosted image is
therefore not the exact approved export at
`backend/src/shared/email/assets/unicon-logo-v1.png`; this is more than metadata-only
re-encoding. The downloaded public file is retained at `/tmp/unicon-public-logo.png`;
repository and hosted files were not replaced. Resolve this before accepting the
email asset: either publish the existing canonical export under a separately
approved operation or explicitly review/version the alternative. Preserve immutable
asset content through any live delivery retry horizon; no automatic replacement is
part of this task.

#### Synthetic local preview

The existing `scripts/preview-emails.cjs` ran against the current compiled renderer
with `test/support/no-network.cjs` preloaded and a clean inherited environment. It
does not read `.env`, connect to a database or invoke a provider. Direct script
execution avoided the npm wrapper's unnecessary rebuild; application source and
compiled template code are unchanged from the successful build above.

Preview index: `/tmp/unicon-email-preview-VSnQUD/index.html` (temporary local files).
Twenty files cover OTP, New Sign-in and Security Alert with 320/375/600px iframe
viewports, image-disabled variants and plain text. Static checks confirm contiguous
synthetic `001234`, ten-minute initial-request validity copy, all variants present,
no scripts, and a byte-identical copy of the local PNG. Ordinary preview HTML uses
that local PNG through a relative path; it intentionally does not demonstrate the
different public image or consume runtime `.env` settings.

The published/local PNGs were visually inspected directly. Browser setup found no
available browser, so HTML visual layout/overflow and real Gmail/Outlook/Apple Mail
compatibility are **not** claimed. The owner can open the index locally, retaining
the complete directory beside it. No real email was sent.

#### Owner-selected canonical email logo v1 — synchronized

The owner accepted the email configuration findings and selected the already
published transparent 512 × 512 R2 PNG as canonical **email logo v1**, explicitly
authorizing local synchronization under the existing filename. This resolves the
historical 480px/512px mismatch above without changing templates or original designs.
No real OTP or other email has been sent in these Stage 1 preparation tasks.

A fresh HTTPS GET of the agreed URL returned HTTP 200, `Content-Type: image/png`,
9006 bytes. Its SHA-256 matched the previously observed owner-selected public file
before local replacement. PNG signature, dimensions/encoding, chunk CRCs and
inflated scanline size were checked. Only
`backend/src/shared/email/assets/unicon-logo-v1.png` was replaced, byte-for-byte
from that download. The resource README now identifies the selected publication,
transparent 512px format, byte length, checksum and immutable version/retry policy.
It does not assert an unverified export process for this owner-provided publication.

The published download, repository asset and freshly generated preview copy all
have the same SHA-256:

```text
82f47c552f6d7f1d1717e7fa9329b57e9ec239becfa52ad33ce79a952a2b09b0
```

The unchanged existing preview script ran again with the network-blocking preload:

```sh
cd /Users/vadimiskakov/Centennial/UniCon-frontend/backend
env -i PATH="$PATH" node --require ./test/support/no-network.cjs scripts/preview-emails.cjs
```

New preview index: `/tmp/unicon-email-preview-464FB1/index.html`. All 20 artifacts
were checked: OTP/New Sign-in/Security Alert, 320/375/600px iframe viewports,
image-disabled and plain-text variants, contiguous synthetic `001234` and a PNG
copy identical to the canonical asset. Earlier preview directories remain
historical; use this new directory to review the chosen logo. To open on macOS:

```sh
open /tmp/unicon-email-preview-464FB1/index.html
```

The complete directory must stay together so relative image paths work. The agent
did not launch a GUI or claim HTML visual/real-mail client acceptance. Existing
network-blocked `test/email.test.js` passes **15/15**, including preview export,
PNG/fallback and rendering/adapter regressions. Targeted README/Stage 1 formatting
and `git diff --check` pass. No full build/integration run is claimed or required
for this binary-resource/documentation change.

Original `design/` files, email templates/version/display dimensions, application
logic, scripts and `.env` remain unchanged. No R2/DNS/Resend/permission mutation,
backend startup, real send, commit/push or Stage 2 work occurred. The remaining
real-send gates are explicit tracking OFF, account quota/usage review, one approved
owner-controlled institutional recipient and separate authorization of the smoke.
Suggested commit after review:
`chore(email): sync canonical transparent logo v1 and refresh preview evidence`.

#### Proposed first real OTP smoke — requires separate authorization

The first smoke is deliberately one initial delivery through the existing API.
It does not include `verify-code`, onboarding, User/Session creation, intentional
resend or security email testing. Those need a later explicit scope.

1. Privately select **one owner-controlled, reachable mailbox** with an exact
   Centennial domain (`my.centennialcollege.ca` or `centennialcollege.ca`). The sender
   `noreply@mail.uniconnection.app` is not an eligible recipient institution domain.
   Confirm the approved recipient privately; do not commit its address or OTP.
2. Use the owner-selected canonical transparent logo v1 synchronized above. Confirm
   Resend open **and** click tracking OFF, available account quotas/other usage and
   the domain-scoped Sending Access
   key. Confirm the corrected bare sender still passes the parser. Domain/key
   acceptance and mailbox delivery remain unproven until the controlled operation.
3. Obtain separate approval for starting the backend with a **process-only** Resend
   override and one `POST /api/auth/request-code` to that exact private recipient.
   Scope includes committed OTP slot, persistent rate-limit binding/budget state
   and delivery ledger writes, plus up to two existing bounded transport attempts
   under one immutable delivery/idempotency identity. No policy/key reset or
   application change is proposed. Keep port 3000 free; preserve all existing keys.
4. Only after that approval, run from backend with the existing `.env`:

   ```sh
   cd /Users/vadimiskakov/Centennial/UniCon-frontend/backend
   env -i PATH="$PATH" EMAIL_ADAPTER=resend npm start
   ```

   This does not edit `.env`; startup's normal dotenv behavior retains the explicit
   process override. Confirm storage verification/listen and `GET /api/health`.
   Do not send anything if validation/readiness fails.

5. Privately prepare a regular UTF-8 request file outside Git with exactly
   `{"email":"<approved owner-controlled institutional mailbox>"}`; the placeholder
   is intentionally invalid. Keep request/response/header files private. Then send
   **once**, using the existing browser-auth transport contract:

   ```sh
   curl --silent --show-error --retry 0 --connect-timeout 5 --max-time 30 \
     --request POST 'http://localhost:3000/api/auth/request-code' \
     --header 'Origin: http://localhost:5173' \
     --header 'X-UniCon-Client: web' \
     --header 'Content-Type: application/json' \
     --data-binary '@/ABSOLUTE/PRIVATE/otp-request.json' \
     --dump-header '/ABSOLUTE/PRIVATE/otp-response-headers.txt' \
     --output '/ABSOLUTE/PRIVATE/otp-response.json' \
     --write-out 'HTTP %{http_code}\n'
   ```

   This is a manual API transport check; it is not browser/CORS/Stage 2 acceptance.
   No Authorization or Cookie header, query or extra body fields are needed.

6. Expect HTTP **200**, `Cache-Control: private, no-store`, `X-Request-ID`, no
   `Set-Cookie`, and exactly `success:true` with data containing `challengeId`,
   `expiresAt`, `resendAvailableAt`. API JSON contains no OTP. A newly reserved
   delivery returns success only after the existing adapter records provider
   acceptance; **acceptance is not mailbox delivery**. An existing active challenge
   can return the original metadata without another send. Do not repeatedly request
   a code to force email or bypass that behavior.
7. Check the approved inbox/spam manually. Confirm one logical OTP email, sender
   display **Unicon**, subject **Sign in to Unicon**, six contiguous/copyable digits
   (including any leading zero), ten-minute validity from the initial request,
   readable plain text/images-disabled content and the reviewed logo. Inspect raw
   headers for actual SPF/DKIM/DMARC results and alignment; do not assume dashboard
   verification proves inbox authentication. Check for unwanted tracking pixels or
   rewritten links. Retain only redacted status/request/provider IDs and timings;
   no real mailbox, OTP, body or API key in committed evidence.
8. On any HTTP error, timeout, provider/delivery uncertainty or missing mail, stop
   without manual retry/resend/data repair. A 503 can follow committed budgets/slot/
   ledger changes or uncertain delivery; it does not prove nothing was sent. On 429
   retain Retry-After evidence; never reset limiter state/keys. Intentional recovery
   or resend after the returned cooldown requires its own explicit decision.
9. Stop the owned backend and confirm port 3000 is free. The existing `.env` stays
   Fake throughout; removing the process override restores the usual Fake start.
   Record safe evidence and stop for owner review before any verification journey
   or Stage 1 acceptance.

No backend startup, OTP request, User/Session creation, authenticated Resend API call,
real send, adapter switch, DNS/R2 mutation, application source edit or commit/push
occurred in this preparation. Targeted documentation formatting and diff checks
pass; no additional application test/build or provider deliverability result is
claimed. Suggested commit after review:
`docs(p7): record email preflight, logo mismatch and controlled OTP smoke plan`.

### Authorized single real OTP smoke — provider accepted; receipt confirmed, logo issue open

The owner accepted implementation/content of `33f0824` and logo synchronization,
confirmed both Open Tracking and Click Tracking OFF and available Resend quota, and
authorized one real OTP request to one privately specified owner-controlled student
mailbox. The recipient, OTP and credentials are omitted from repository evidence.
No verification, intentional resend or manual repeat was authorized or performed.

Preflight evidence:

- Checkout was clean on `feat/frontend`, HEAD
  `33f0824ff3f83b60941c8654aad5669ed460b26f`.
- [Remote CI 49842196616](https://github.com/jjbacnis/UniCon/actions/runs/49842196616)
  for this commit returned completed/success when queried directly.
- All 116 compiled application modules remain current relative to their TypeScript
  sources and build inputs; application logic is unchanged since the successful
  fresh build above. No unnecessary rebuild was performed.
- Current `.env` passes the existing parser with persisted adapter Fake; a separate
  candidate passes with process-only `EMAIL_ADAPTER=resend`. Target fingerprint,
  development/`unicon_dev`, runtime username `unicon_dev`, port 3000 and localhost
  origins match the approved configuration. Sender is the corrected bare mailbox;
  canonical HTTPS logo and API key are configured. No private value was emitted.
- Port 3000 was initially held by Node PID 50966 in this checkout's backend. The
  agent did not signal it; the owner stopped it and confirmed completion. Subsequent
  port inspection and short IPv4/IPv6 bind/release probes found the port free.

An external temporary smoke harness called the real exported startup with a clean
inherited environment and **process-only** `EMAIL_ADAPTER=resend`. The existing
startup loaded `.env` without overriding this explicit setting, connected with the
runtime credential, verified aggregate authentication storage read-only, then
listened on 3000. Actual `GET /api/health` returned HTTP 200,
`{"success":true,"status":"ok"}`, JSON, no cookie.

The harness issued exactly **one** `POST /api/auth/request-code`, with the approved
private email JSON, `Origin: http://localhost:5173`, `X-UniCon-Client: web` and
`Content-Type: application/json`. It supplied no Authorization or Cookie and used
no HTTP/client retry. Only existing implementation-controlled transport retries
were permitted (configured maximum one retry under the same logical delivery).
The observed provider-attempt count was not separately instrumented or claimed.

| Evidence                   | Result                                                                                       |
| -------------------------- | -------------------------------------------------------------------------------------------- |
| Smoke operation ID         | `258d03a0-e75c-45ad-a6e6-2c54a72ab712`                                                       |
| HTTP POST count            | **1**                                                                                        |
| HTTP response              | **200**, application/json, `Cache-Control: private, no-store`, no Set-Cookie                 |
| Response schema            | Strict ChallengeResponse valid: success plus challengeId/expiresAt/resendAvailableAt; no OTP |
| Request ID                 | `7b398df8-65df-496a-8614-d699a03b9470`                                                       |
| Observed client duration   | 1423ms (application completion log: 1419.558ms)                                              |
| Delivery ledger ID         | `6b22b89685d7e286728b525a`                                                                   |
| Provider ID                | `01a27fa1-0df9-74ba-b06e-4f4a201b1411`                                                       |
| Persisted delivery outcome | **accepted**, initial OTP delivery, resendNumber zero                                        |
| Delivery completedAt       | `2026-12-16T16:13:11.095Z`                                                                   |
| Process exit / shutdown    | **0** / clean HTTP and MongoDB close                                                         |
| Port after shutdown        | No listener; IPv4/IPv6 connection refused; independent lsof empty                            |

Provider acceptance was checked through the existing runtime connection using a
narrow majority read of only this challenge's initial delivery ledger fields. Its
ID was absent from the pre-request OTP-delivery ID projection, so this was a new
initial delivery, not merely an active-challenge metadata response. The row is
accepted with a valid provider ID and completion timestamp. No recipient, body,
plaintext code or signing metadata was selected for this final ledger inspection.
The checks performed no additional mutation. **Provider acceptance is not proof of
mailbox receipt, inbox placement or appearance.** The owner subsequently confirmed
receipt and all required text content. They report both sender avatar and the
in-message logo absent in Outlook, with no prompt to download images. Authentication
header review and complete visual acceptance are not claimed.

Safe startup / shutdown observations:

```text
MongoDB connected
Startup passed: real start() completed storage verification before listening on port 3000.
==== The app is running on http://localhost:3000
GET /api/health -> HTTP 200 {"success":true,"status":"ok"}; no Set-Cookie.
POST /api/auth/request-code -> HTTP 200; strict ChallengeResponse verified; no OTP or cookie in response.
Provider acceptance confirmed by newly created initial delivery ledger: accepted, provider ID present.
Shutdown: owned HTTP server closed.
Shutdown: owned MongoDB connection closed.
Shutdown verified: no listener on port 3000 (IPv4/IPv6 connection refused).
```

Safe structured evidence is retained with mode 0600 in Git-ignored
`frontend/.p7-operator/.env.real-otp-smoke-258d03a0-e75c-45ad-a6e6-2c54a72ab712.json`.
It omits the recipient, challenge handle, OTP, provider payloads and credentials.
Before/after digests confirm application TypeScript sources and both private `.env`
files unchanged. The persisted adapter remains Fake after shutdown. Existing
policies, signing/pseudonym keys and namespaces were retained. Authorized OTP,
limiter/budget and delivery-ledger writes remain persisted; no reset/refund/cleanup
or claim of rollback is made. No User/Session creation endpoint or helper ran.

No `verify-code`, `resend-code`, refresh, onboarding, additional operator command,
manual repeated request, production/test Atlas access, permission/DNS/R2 change,
application edit, commit/push or Stage 2 work occurred. Targeted documentation
Prettier and `git diff --check` pass; no additional full test/build result is claimed.
Owner-confirmed mailbox receipt and text content are now recorded below. Missing
logo diagnosis/visual acceptance and final Stage 1 acceptance remain pending.
Suggested documentation commit after review:
`docs(p7): record single real OTP provider acceptance and clean shutdown`.

#### Owner receipt follow-up — Outlook does not show the in-message logo

The owner confirmed the real message arrived with all required text, then clarified
that the logo inside the message also does not display (in addition to no sender
avatar). The client is Outlook and no image-download prompt is visible. The owner
subsequently confirmed the same missing-logo behavior on both computer and phone.
Exact received MIME/HTML and image-proxy/network results have not been inspected. Do not claim a root cause from the absence of a prompt, conflate a
sender avatar with the HTML logo, or call image rendering accepted.

Read-only follow-up did **not** send another message or start/connect the backend:

- A fresh public GET of the canonical URL returns HTTP 200, image/png, 9006 bytes,
  without redirects, with the same approved SHA-256 as the local asset. Headers
  show Cloudflare cache HIT and `Cache-Control: max-age=14400`. This proves the
  public origin is reachable from this diagnostic client, not from Outlook's image
  proxy or the recipient's network.
- A synthetic render through the unchanged current compiled renderer and actual
  configured logo URL contains the expected HTTPS `<img>` with Unicon alt text,
  width 112, height 109 and display:block. This confirms current rendering output;
  it is not an inspection of the actually received message's MIME or rewritten URL.
- Additional public GETs with synthetic Referer values for outlook.office.com,
  outlook.live.com and outlook.office365.com all return HTTP 200/image/png/9006
  bytes, matching the canonical SHA-256. Referer-based blocking was not reproduced
  in these probes; they do not emulate Microsoft's actual proxy, location or
  recipient account policies.
- Persisted EMAIL_ADAPTER is still Fake; no configuration, asset, template, DNS/R2,
  tracking or policy change was made to work around the issue.

Microsoft documents external-image controls in Outlook Mobile and image-proxy
handling in Outlook.com; these references do not identify the owner's exact client
or establish causality:
[external image controls](https://support.microsoft.com/en-us/outlook/what-is-block-external-images-in-my-settings),
[Outlook.com image protection](https://support.microsoft.com/en-us/outlook/external-image-protection-in-outlook-com).
Next diagnosis requires the already-received message. The owner was asked to save
an .eml outside the repository and supply only its local path for private MIME/HTML
inspection. Inspect only the sanitized image tag/request/error; do not emit or
commit the recipient, OTP, headers containing personal data or full message. No new send,
source change or infrastructure adjustment is authorized by this observation.

#### Owner-directed diagnostic stop and deferred follow-up

The owner supplied the received .eml in the worktree root. Private read-only MIME
inspection found multipart/alternative with valid plain-text and HTML parts, no
reported parser defects, and the expected canonical HTTPS logo image element
(width 112, height 109, Unicon alt text). The image URL was not replaced in the
received HTML. This proves the element reached the received message; it does not
prove Outlook fetched or rendered it.

Receiver Authentication-Results reports SPF softfail, two DKIM fail results and
DMARC fail. These are observed receiver results, not a proven root cause for the
missing logo. Provider dashboard verification, provider acceptance and received
message authentication are distinct evidence. Investigation of failure reasons
was interrupted at the owner's explicit request; no diagnosis, DNS change or
corrective send is claimed.

The owner directed stopping this investigation and moving forward. Logo rendering
and receiver authentication remain documented deferred issues, not passing checks
or production email acceptance. The successful single-request/provider acceptance,
owner-confirmed receipt/text and clean backend shutdown remain valid evidence.
No additional request, resend, verification, source/configuration change or
commit/push was performed. The supplied .eml remains untouched and untracked; it
contains private content and must never be staged or committed. Its content,
recipient, OTP and raw headers are omitted from repository documentation.

Next work is preparation of the scoped P7 Stage 2 Auth Runtime & Refresh
Coordination plan. This stop does not implement Stage 2 or resolve the deferred
mail findings. Final acceptance and any implementation scope must explicitly
retain these known limits.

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

- [x] Existing private configuration validated offline and exercised by authorized
      runtime/operator operations; existing keys/policy namespaces were retained.
- [x] Independent Atlas target/pin reviewed and compared; separately authorized
      scoped operator provisioning and runtime startup/OTP operations succeeded.
- [x] Both real-target offline plans return `OPERATOR_PLAN_VALID` with exit 0.
- [x] Separately approved storage/Institution operations return confirmed ready/created
      outcomes, accepted by the owner.
- [x] Authorized Fake Email backend startup passes aggregate storage verification,
      public health contract and clean shutdown, with port 3000 released. Frontend
      localhost integration remains for the later controlled browser smoke.
- [x] Owner-reported Resend domain verification, tracking OFF and quota reviewed;
      canonical logo synchronized, sender/parser checks pass, one authorized real
      OTP request confirmed new provider acceptance and clean shutdown.
- [x] Actual mailbox receipt and required text content confirmed by owner.
- [ ] In-message logo display in Outlook: owner reports it missing, no download
      prompt; root cause and visual acceptance remain unresolved.
- [ ] Authentication-header review and final owner Stage 1 acceptance.
- Appropriate both-app checks and updated shared handoff status, with secrets and
  personal mailbox/OTP values omitted. Final owner acceptance before Stage 2.

References: [operator runbook](../../../docs/OPERATOR_RUNBOOK.md),
[email delivery](../../../docs/EMAIL_DELIVERY.md),
[OpenAPI](../../../docs/openapi.yaml),
[profile/onboarding](../../../docs/PROFILE_ONBOARDING.md),
[Resend domains](https://resend.com/docs/dashboard/domains/introduction),
[Resend API keys](https://resend.com/docs/dashboard/api-keys/introduction).
