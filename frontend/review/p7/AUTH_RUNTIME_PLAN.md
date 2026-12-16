# P7 Stage 2 — Auth Runtime and Refresh Coordination plan

Status: refined protocol owner-approved; Stage 2 implemented pending owner review.
Date: December 16, 2026. Baseline: `feat/frontend`, `f154106`.

Stage 1 is owner-accepted for development. The owner independently confirms all
three successful jobs in CI 49844838390. Outlook logo rendering and received-mail
SPF/DKIM/DMARC failures remain open until production acceptance.

The owner subsequently authorized the complete refined implementation block,
including frontend source/dependencies/tests/scoped CI and documentation. See
[implementation evidence](STAGE_2_RESULTS.md) for actual checks and limitations.
Private environments, infrastructure, backend policies and original designs are
unchanged. No commit/push or Stage 3 work is authorized before review.

## Scope and existing contracts

- Native fetch, explicit P5/P6 wire types and Zod v4 response validation.
- Private in-memory Access, restoration, current scope and safe runtime snapshots.
- One credential coordinator using Web Locks and BroadcastChannel.
- TanStack Query v5 for server DTOs, without cache persistence.
- One real adapter compatible with the existing FE-04 UI port.
- Unit/component/Query integration and actual browser coordination regressions.
- Pinned compatible dependencies and scoped Vitest/browser CI checks.

Preserve Welcome, OTP, Setup Profile, AuthEntry/modal, AuthFlow, useAuthFlow,
shared controls, design/responsive rules and isolated demo composition. Runtime
owns Session credentials; useAuthFlow continues to own form steps/input/challenge.
There is no second UI state machine. Real screen wiring/navigation is Stage 3;
profile/Session management UI is Stage 4; full backend browser acceptance is Stage 5.

Actual contracts are docs/openapi.yaml, mounted backend composition and
docs/PROFILE_ONBOARDING.md. AccessResponse contains accessToken/expiresIn/scope;
identity/profile comes from GET /api/users/me. Refresh/logout are physically
bodyless, including no JSON null/empty object. Completion is JSON, including {}
when permitted. Browser mutations use cookies and X-UniCon-Client: web; Origin is
browser-owned. Ordinary protected calls use Bearer. Never read a raw refresh
credential or put credentials/OTP in logs, storage, Query data/keys/mutation
variables, persisted state or review artifacts. A 204 has no JSON body.

## Minimal durable fence: owner-approved

Web Locks orders live holders. BroadcastChannel has no durable history or common
counter. With only those mechanisms, a reloaded tab cannot distinguish a completed
operation from an abandoned request which might have committed. A responsive old
peer also cannot prove that no newer operation happened while it was suspended.
Local generation counters and wall-clock timestamps cannot solve this.

Propose one small versioned localStorage record, scoped by frontend origin and
validated API target. It stores only protocol metadata:

`{version, lineageId, revision, lifecycleId, phase, operationId, ownerId, kind, accessId}`

- IDs are random opaque protocol IDs, not User/Session IDs or token hashes.
- revision is a safe integer allocated from the current record under one exclusive
  Web Lock; increment before every credential operation. No per-tab counter merge.
- lifecycleId changes for bootstrap, verify, elevation, logout, self-revoke and
  uncertainty/invalidation. Ordinary successful same-Session refresh preserves it.
- phase is restoreAllowed, pending, ready, uncertain or signedOut.
- accessId exists only for ready and identifies a particular in-memory result.
- No JWT, refresh, OTP, email, identity/profile, signed-in boolean, or TTL lease.
  ready is transport/fencing metadata, never evidence of authorization.

Use one record and one lock, no history, heartbeat, leader election, IndexedDB,
distributed lease or localStorage mutex. localStorage is not a credential store or
lock fallback. All record writes require Web Locks. Storage/channel/lock failure,
invalid schema, revision exhaustion, or unexpected disappearance/change in a live
lineage disables real auth; no silent record repair or deletion to bypass a fence.
An absent record blocks automatic bootstrap. Explicit initializeFreshContext can
initialize once under lock with a fresh lineage and restoreAllowed only with the
caller precondition of a newly isolated cookie context. Absence cannot establish
that precondition: a reloaded tab cannot distinguish first use from lost metadata.
External concurrent site-data clearing is outside the protocol; a live runtime
detecting it stops. No legacy storage is read/migrated.

The owner approved this metadata and conservative recovery policy before coding.
No memory-only protocol is claimed to provide the reload/crash uncertainty guarantee.

## Ordering and acceptance rules

One lock name, channel name and storage key are namespaced by protocol/API target.
The browser profile must use one frontend origin for that API cookie; multiple
origins sharing its cookie are outside the guarantee. Demo never joins this domain.

The shared fence is `(lineageId, revision, lifecycleId, accessId)`. Equality with the
current ready record is required; numerical ordering is meaningful only within
the same lineage. Random IDs and timestamps are not sortable epochs. A separate
local generation invalidates local callbacks and is never compared across tabs.

Credential operation sequence:

1. Acquire the lock; re-read the record and local intent. Reconcile any current
   ready Access before deciding a refresh is needed. signedOut forbids automatic
   restoration. uncertain forbids normal credential operations.
2. Allocate revision/operationId; atomically persist pending before network I/O,
   removing accessId. Broadcast INVALIDATE with that exact stamp. No credential
   request may be sent if the fence write failed.
3. Hold the lock across fetch, response-body settlement/validation and publication.
   No timeout/abort is treated as server rollback. Local logout intent suppresses
   local publication even if an earlier refresh succeeds.
4. A complete validated Access response permits ready with a fresh accessId only
   if operationId/revision are still exactly current. A terminal auth rejection
   permits signedOut; an ambiguous outcome permits uncertain. Never restore a
   pre-operation Access after uncertainty. Known nonmutating rejection can retain
   usable Access only by an explicit reviewed endpoint/code allowlist and a fresh
   result stamp; default behavior is conservative invalidation.
5. Install the winning memory result, notify peers, release the lock. Every later
   consumer still validates the record, not just the received message.

A crashed holder leaves pending. A later lock holder converts that orphan to
uncertain, never restoreAllowed. Lock availability proves neither rollback nor
that the browser already installed or did not install a cookie.

For protected reads, capture the fence before dispatch; network work occurs outside
the lock. Publish the result/cache update only through a short locked fence check.
Auth generation also scopes Query keys. Invalidation cancels reads and removes
private cache; late results cannot populate a new identity. Components never read
the token. Ordinary refresh can retain same-lifecycle profile data while rejecting
old in-flight results; verify/elevation/logout clear the private lifecycle.

No frontend protocol provides instantaneous repaint in a frozen tab or retroactive
cancellation of server work already authorized. The enforceable guarantees are no
acceptance/publication of a stale response after its fence check, and revalidation
before resumed/new private work. Backend current-state checks remain authoritative.

## Messages and peer handshake

Messages carry strict version/type, sender instance ID, unique message ID, shared
stamp and, for replies, request nonce/target instance. Reject malformed/oversized
messages. Broadcasts are hints to re-read the record; they cannot advance it.

INVALIDATE and CHANGED contain metadata only. Access is transferred only as a
reply to an outstanding ACCESS_REQUEST, not adopted from unsolicited broadcasts.
Replies contain the matching stamp, nonce, bounded AccessResponse and conservative
remaining lifetime; no raw refresh, OTP or profile. Duplicate message IDs/replies
are ignored using bounded in-memory bookkeeping. A delayed notification may cause
an extra record read but can never reinstall its historical Access.

Handshake:

1. Under lock, read ready and emit ACCESS_REQUEST with a fresh nonce for its exact
   stamp. Wait at most 250 ms, configurable only as a bounded testable constant.
2. Peers reply directly from memory after checking the stored exact ready stamp
   and their local generation/deadline. Reply handlers never acquire the lock,
   dispatch network work or wait for the requester.
3. Accept at most one validated exact-stamp/nonce reply. The requester verifies
   current self-profile through the backend before publishing its auth snapshot;
   final publication is fenced. JWT decoding alone grants no identity/scope rights.
4. No matching peer is normal. A healthy ready/restoreAllowed record can initiate
   one refresh under the same operation protocol. pending/uncertain/signedOut
   cannot use that fallback. Close the nonce window and discard later replies.

Access expiration is conservatively bounded by server expiresIn, elapsed request
time, sender remaining lifetime and bounded transit age. A receiver must never
restart the original expiresIn on receipt; unmeasurable/invalid lifetime is rejected.
JWT expiry can further reduce, never extend, a local scheduling deadline. Client
time and decoded JWT claims are not backend authorization evidence.

## Logout, identity change and page lifecycle

Logout intent immediately increments local generation, blocks protected work,
removes local Access and clears private Query state. The implementation keeps this
early intent local; the shared durable boundary and notification are pending
written under lock. A preceding holder may finish, but local
logout intent cannot accept that result; logout then uses the browser's latest
cookie. Waiting credential tasks re-read the record before sending.

Verify and elevation establish a new lifecycle before dispatch, invalidate previous
peer Access and publish only their new ready stamp. Old full/onboarding results,
even from the same user, fail equality. A ready flag without matching in-memory
Access never opens a protected route. Backend GET self validates accepted Access.

Reload/initial bootstrap, pageshow (including BFCache), visibility resume and before
new protected work re-read the durable fence before exposing private state. On
pagehide/freeze, stop sharing Access and invalidate local continuations; if a
credential request is active, do not rewrite pending as successful or rolled back.
Reconcile under lock on return. No reliance on unload delivery, a timer firing in
a suspended tab, or BroadcastChannel/storage-event delivery before resume.

Keep three facts separate:

| Fact                        | Evidence / meaning                                                                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Local authorization absent  | No usable Access or explicit local invalidation; not proof of server revoke                                                                   |
| Logout cleanup acknowledged | Logout 204; cookie clearing acknowledged, automatic restoration suppressed                                                                    |
| Server Session revoked      | Explicit SESSION_REVOKED for the current fenced Session, or a contractually confirmed targeted revoke command; never inferred from logout 204 |

Logout 204 also covers absent/invalid/consumed cookie; store signedOut, but do not
say "Session revoked" or infer all other copies unusable. Network/503/lost logout
response yields logoutUncertain with local authorization removed and restoration
blocked. UI cannot say logout completed. signedOut survives reload until a new
explicit sign-in; ordinary bootstrap never consumes an old peer Access.

## Uncertainty and bounded conflict recovery

Timeout, abort, network failure, malformed successful credential response, 503,
failure to record a received success, or orphan pending can hide a committed
mutation. Persist uncertain before allowing another holder to proceed. If storage
itself fails, the prior pending stays conservative and the runtime stops.

No automatic refresh retry, old peer Access fallback, five-second "safe retry",
lease expiry, or record reset. A lost successful response may strand a counted
Session; existing hard-cap/no-eviction rules remain unchanged.

Explicit recovery is a separate user action: cookie cleanup logout, followed by
fresh OTP sign-in, never replay of verify/completion/refresh. It can be offered in
the same cookie context only once the preceding browser transport is definitively
settled/terminated. A settled fetch error still does not prove server rollback;
cleanup does not claim to revoke an inaccessible committed Session. If the old
transport can still deliver a cookie (for example a suspended live owner), keep
recovery blocked. Losing the lock alone is insufficient evidence. If transport
quiescence cannot be established after owner loss, require a fresh isolated browser
cookie context; do not manufacture a timeout after which the context is "safe".
This conservative recovery cost is an explicit owner-review tradeoff. Stage 2
defines runtime errors/commands; user-facing recovery presentation belongs to Stage 3.

REFRESH_CONFLICT follows these rules:

- First discard a response whose original stamp is already obsolete; reconcile
  the current record instead of changing it from an old callback.
- Release the operation lock before any bounded wait for a different holder's
  result. A peer reply itself never needs the lock. Wait at most two seconds;
  reacquire only for a short record/result acceptance check.
- Accept only a result already made ready by its recorded successful operation,
  with matching nonce/current stamp. Waiting does not authorize a new mutation.
- With this strict single-writer protocol, a current conflict generally has no
  compliant concurrent winner: it may indicate an external writer or a previously
  lost response. Do not pretend an older ready peer token resolves it. Such a
  conflict remains uncertain after the bounded wait and needs explicit recovery.
- Never hold the lock waiting for an operation that must acquire that lock. No
  automatic retry after grace, no cookie clearing on conflict, no busy loop.

Unavailable required APIs/storage fail closed; guest navigation remains available.
Lock acquisition has a bounded wait without stealing/force release. A hung live
holder may reduce availability; subsequent mutations cannot bypass it.

## Profile completion and FE-04 compatibility

Runtime distinguishes bootstrap, guest, onboarding, full and temporarilyUnavailable;
profile completion and current Session scope remain independent facts. Full snapshot
requires full Access plus consistent current self-profile, not a completed-profile
boolean alone. Network/503 is not confirmed logout.

Extend VerifiedIdentity minimally with optional sessionScope. Real adapter always
provides it; demo semantics remain compatible. useAuthFlow resumes setup for
onboarding scope even when complete is true, and does not call onComplete until
full scope. Existing complete continues to describe the profile. No new form/hook.

For already-completed User + onboarding Session, the adapter/runtime exposes the
explicit elevation command and sends JSON {} with the current restricted Bearer
and cookie. It does not resend stored names, edit the profile, infer full scope or
auto-elevate from a GET/broadcast. For first completion, send validated nonempty
firstName and optional lastName; omit blank optional lastName (or use contractual
null when clearing), never send an invalid empty string from ProfileDraft. No avatar
upload is attempted; real composition uses the default avatar. A full Session never
replays completion. Preserve names/completion timestamp established elsewhere.

Auth credential commands run outside Query mutation caches. Query stores server
DTOs only, without persistence/dehydration. Reads can have one bounded network/503
retry if their fence remains current; mutations have no automatic retries. Only
ACCESS_TOKEN_EXPIRED triggers coordinated refresh and at most one safe-read replay;
generic 401, mutation failure and conflict do not trigger blind replay.

## Implementation surface and verification

Use api transport/error helpers; feature-local wire contracts/APIs; auth runtime,
browser coordinator and React provider; realAuthAdapter; QueryClient/app providers.
Add a small fence-record helper only if it improves readability; no generic
distributed-system framework. Modify auth.types/useAuthFlow only for the scope
boundary. Keep demo isolated. Add pinned TanStack Query v5/Zod v4 and Playwright
dev tooling, frontend tests/browser fixture/CI commands and accurate README/evidence.

| Regression                                                   | Level and required assertion                                                                                                                                                        |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared revision allocation                                   | Unit + actual multi-page browser: tab-local counter collisions cannot affect order; all writes require the lock                                                                     |
| Peer correlation                                             | Unit + browser: wrong nonce/target/lineage/revision/accessId, unsolicited, duplicate and reordered messages never authorize                                                         |
| Reload after logout/verify/elevation                         | Browser: old peer reply is rejected despite valid signature/unexpired token; signedOut/uncertain survive reload                                                                     |
| Suspended peer / BFCache                                     | Browser where lifecycle is supported: resume reads marker before private work, clears old cache, never shares stale Access; distinguish synthetic events from real BFCache evidence |
| Fresh bootstrap and many tabs                                | Browser: actual Locks/Channel, one rotation with shared Access, conservative remaining lifetime, no refresh storm                                                                   |
| In-flight private read                                       | Query integration + browser: logout/identity/elevation fence prevents old response/cache publication                                                                                |
| Refresh versus logout                                        | Browser: no cookie-changing overlap; local intent cannot be undone by preceding refresh result; 204 is cleanup only                                                                 |
| Verify/elevation versus refresh                              | Browser: exact operation ordering and pair recheck; old epoch/identity cannot be published                                                                                          |
| Crash before send / after commit / before record publication | Browser synthetic server: orphan pending stays uncertain even after lock release, reload and responsive old peer; no automatic mutation                                             |
| Lost/malformed response / timeout / 503                      | Unit + browser: no stale fallback or claim of rollback; cache hidden and no credential retry                                                                                        |
| Hung owner / late Set-Cookie                                 | Browser fixture: no forced lock takeover; no cleanup/new sign-in while old transport can still change cookies                                                                       |
| Explicit cleanup recovery                                    | Browser: only after transport termination; 204 does not claim previous Session revoke or free its slot; otherwise isolated-context requirement                                      |
| REFRESH_CONFLICT                                             | Unit + browser: bounded two-second recovery outside lock, no deadlock/retry-after-grace, reject old peers; no invented successful winner                                            |
| Logout outcomes                                              | Unit/component: local absence, cleanupAcknowledged, logoutUncertain and confirmedRevoked are distinguishable                                                                        |
| Scope/profile matrix                                         | Unit/component: incomplete+onboarding, complete+onboarding, complete+full; inconsistent full+incomplete fails closed                                                                |
| Existing completed profile elevation                         | Adapter integration + contract fixture: exact JSON {}, restricted Bearer+cookie, no name overwrite, full-only success                                                               |
| FE-04 compatibility                                          | Existing and added component/browser tests: same page/modal/forms/useAuthFlow, pending/close/reset behavior and demo layout/flow                                                    |
| Failure of storage/coordination                              | Unit + browser: disabled APIs, invalid/disappearing record, write failure and unsupported version fail closed, no fallback                                                          |
| Credentials/cache isolation                                  | Query integration + browser: tokens/OTP absent from Query/storage/log artifacts; identity change cancels/removes private data                                                       |
| Production/demo                                              | Build graph + browser: production cannot import demo; demo never initializes real coordinator or sends API calls                                                                    |

Browser tests use separate pages in the same browser context and actual Web Locks,
BroadcastChannel, localStorage and HttpOnly cookies, with a synthetic HTTP fixture
controlling delays/commit-like outcomes. Protocol fault injection tests are named
as such. They do not prove MongoDB commit semantics. Full browser-to-UniCon-backend
with disposable MongoDB/Fake Email is Stage 5; existing backend regressions retain
their authority. No Atlas/real email use. Do not label mocked APIs as browser proof.

Acceptance includes frontend lint/format/typecheck/Vitest/browser checks and both
production/demo builds, backend build/database-free tests, existing isolated CI
gate, credential/log hygiene and documentation. Tests run only during authorized
implementation; this plan claims none of those checks have run.

## Frontend CSP in the remaining P7 roadmap

Stage 2 keeps the transport/API-origin surface explicit and introduces no executable
HTML, eval or third-party scripts. It does not configure production hosting/CSP.
Backend Helmet does not establish a CSP for frontend documents.

Stage 3/4 inventory actual connect-src, local fonts/assets, avatar blob previews and
existing React inline-style requirements; document a least-permissive candidate
policy without assuming the current layout works under an untested style policy.
Stage 5 implements and browser-tests that frontend policy against built artifacts
on a local HTTP test server with real response headers. Test script/connect/font/
image restrictions, normal OTP/onboarding/profile/Session journeys and absence of
required-resource violations. frame-ancestors and reporting/header delivery must
be considered at the document server, not assumed from a meta tag. Development
Vite/HMR policy is separate and does not relax the production candidate.

P14 production acceptance verifies the selected host actually serves the agreed
headers with HTTPS/CORS/cookie/proxy topology. No deployment, DNS/provider mutation
or claim of production CSP acceptance is included in Stage 2 or local Stage 5 tests.

Browser API references reviewed during planning:
[Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API),
[BroadcastChannel](https://developer.mozilla.org/en-US/docs/Web/API/Broadcast_Channel_API),
[localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage),
[CSP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP).
