# P7 Stage 1 — Development Environment & Contracts

Status: preparation in progress, not accepted. Inspection date: December 16, 2026.
No Atlas connection, database apply, DNS mutation, Resend account mutation, real email
or deployment has been performed. The owner separately authorized committing and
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

The real target plans are **prepared templates, not executed or validated plans**:
the private configuration and independent pin are unavailable. No real pin is
fabricated, and no template command contains `--apply`.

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
- Atlas target/permissions and independent operator pin reviewed.
- Both real-target offline plans return `OPERATOR_PLAN_VALID`.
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
