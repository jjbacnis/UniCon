# P7 Stage 2 — implementation and acceptance evidence

Status: local acceptance candidate; owner review and remote CI are pending.
The owner authorized committing/pushing this candidate. Final Stage 2 acceptance
remains subject to owner review and successful remote CI. Stage 3 has not started.

## Implementation

- Native fetch with explicit cookie/Bearer/browser-marker/bodyless contracts, safe
  errors, bounded response parsing and Zod v4 wire allowlists. Transport has no retries.
- AuthRuntime privately owns Access. Public snapshots distinguish bootstrap,
  guest, onboarding, full and temporarilyUnavailable, plus logout disposition.
- One Web Lock orders credential mutations; one nonsecret localStorage record
  supplies lineage/revision/operation/lifecycle fencing; one BroadcastChannel
  handles hints and exact-stamp/nonce/target-correlated Access replies in memory.
- TanStack Query holds private DTOs only. Publication happens under a fence check;
  invalidation aborts reads and removes private query/mutation state. Bearer writes
  invalidate related server state without automatic refetch inside the lock.
- Real adapter reuses FE-04 AuthAdapter/AuthFlow/useAuthFlow and forms. The only UI
  contract addition is optional sessionScope and the associated completion guards.
  Production installs the runtime/provider but does not wire real auth forms or
  enable Student presentation. Demo never creates the production runtime.
- Self-profile and Session API interfaces prepare the later UI. Completed-profile
  restricted Session elevation sends exact JSON {}; first completion omits blank
  optional lastName and unsupported avatar upload data.

Pinned additions: @tanstack/react-query 5.108.7, zod 4.6.7 and development-only
@playwright/test 1.66.0. React 18.3.1, Vite 5.4.2, Node 22.19.0/npm 10.9.3 remain.
The frontend CI job now includes Vitest, demo build and real Chromium coordination.
No backend runtime/policy, private environment, infrastructure or design changes.

## Actual protocol and recovery

The schema-checked record contains only version, random lineage/lifecycle/operation/
owner/access IDs, revision, phase and operation kind. IDs are not User/Session IDs
or token hashes. Only a lock holder can write it. Missing, malformed, inaccessible,
unsupported metadata, observed revision rollback or a disappearing record fails closed. No automatic repair,
deletion, TTL lease or fallback mutex. Explicit fresh-context initialization requires
a newly isolated cookie context; missing data is never evidence that it is safe.

The holder persists pending before dispatch, keeps the lock through response body
validation and records ready/signedOut/uncertain. Valid Access stays in memory and
is checked through backend self read before publishing authentication. Handshake
waits at most 250 ms, replies need no lock, and the receiver subtracts the whole
round-trip plus a safety margin from remaining lifetime. Notifications do not set
credentials. Duplicate, late and mismatched replies cannot advance the record.

Reload/resume reads the durable fence. Queued verification is bound to its original
intent fence and cannot sign in after a newer logout boundary. Late expired reads
can reuse a same-lifecycle winning refresh; changed identity/elevation/logout cannot
use that replay path. There is no automatic mutation replay.

Network/503 during read-only GET preserves ready metadata and settled Access. One
bounded read retry is allowed; later bootstrap can reload the profile without OTP
or rotation. Network/503/protocol failure during credential replacement instead
records uncertain. An orphan pending is uncertain even when its Web Lock is free.
Only the same live runtime tracks its settled uncertain transport for explicit
cleanup logout. Unknown-owner uncertainty requires a fresh isolated cookie context.
This does not recover an inaccessible successor or reclaim a counted Session slot.

Conflict waits at most two seconds outside the mutation lock, then accepts only a
currently recorded successful peer result. A current strict-single-writer conflict
normally has no such winner and remains uncertain. No five-second grace replay.
Logout 204 means cleanup acknowledged, not necessarily server revoke. Session
revoke evidence, local absence and uncertain logout are separate snapshot facts.

## Verification

Local checks (December 16, 2026):

| Check                                     | Result                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------- |
| Frontend Vitest                           | 82/82, 11 files; existing presentation tests retained                     |
| Real Chromium browser coordination        | 36/36, 28.5s; actual BFCache and built production/demo smoke included     |
| Frontend lint / format / strict typecheck | Passed                                                                    |
| Frontend production / demo builds         | Passed; production rejects demo, preview and browser-fixture entry graphs |
| Backend npm test (clean build first)      | 394/394 database-free tests, 7.28s Node test duration                     |
| Git diff whitespace                       | Passed                                                                    |

Commands: frontend npm run lint, npm run format:check, npm run typecheck, npm test,
npm run build, npm run build:demo, npm run test:browser; backend npm test;
git diff --check. Backend isolated MongoDB integration was not rerun locally for
this frontend-only block; its existing remote CI gate remains. This local evidence precedes the candidate commit; its remote CI result is
reported in the commit handoff and does not establish owner acceptance.

Targeted repetition was used only to resolve observed cross-tab read races; all
three repetitions of verify/refresh and expiry/refresh cases passed before the
full browser acceptance run. Ordinary same-lifecycle reads may resynchronize once
with a current settled peer result; this never triggers another credential mutation
or crosses identity/elevation/logout boundaries. Intermediate failures were fixed
and are not reported as passing evidence.

## Acceptance checklist

- [x] Memory-only Access; metadata contains no credential, profile or identity.
- [x] Missing/corrupt/unavailable metadata fails closed without automatic reset.
- [x] Single-flight and actual multi-page credential serialization/peer correlation.
- [x] Bounded conflict recovery outside the lock; no blind mutation retry.
- [x] Uncertain mutation differs from read outage and confirmed cleanup/revoke.
- [x] Late data cannot populate a new private lifecycle; reads abort on invalidation.
- [x] Profile completion and Session scope are independent; completed-profile elevation uses {}.
- [x] Existing forms/controller/modal/demo retained; production UI wiring stays Stage 3.
- [x] Actual Chromium BFCache restore and separately labeled synthetic lifecycle coverage.
- [x] Agreed dependencies and scoped Vitest/browser CI gates prepared.
- [ ] Owner implementation review and remote CI acceptance.

## Changed files

| Area                   | Files                                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Transport              | src/api/api-error.ts, transport.ts and transport.test.ts                                                                                                                 |
| Auth contracts/adapter | src/features/auth/api/auth.contracts.ts, realAuthAdapter.ts; auth.types.ts and useAuthFlow.ts scope guards                                                               |
| Runtime                | src/features/auth/runtime/auth-runtime.ts, browser-coordinator.ts; their unit tests, AuthRuntime.integration.test.tsx and synthetic test-fixtures.ts                     |
| Server state           | src/app/query-client.ts, AppProviders.tsx; src/features/profile/api/profile.contracts.ts/profile.api.ts; src/features/sessions/api/sessions.contracts.ts/sessions.api.ts |
| Composition/boundary   | src/App.tsx, src/main.tsx, vite.config.ts, src/app/production-boundary.test.ts                                                                                           |
| Browser infrastructure | playwright.config.ts; test/browser/server.js, harness.html, harness.ts, coordination.spec.ts                                                                             |
| Dependencies/tooling   | package.json/package-lock.json, tsconfig.node.json, eslint.config.js, .gitignore/.prettierignore                                                                         |
| CI/docs                | ../.github/workflows/ci.yml, README.md, FRONTEND_IMPLEMENTATION_PLAN.md, review/p7/AUTH_RUNTIME_PLAN.md and this evidence file                                           |

## Browser evidence boundaries

Browser tests use full Chromium, real Web Locks/BroadcastChannel/localStorage and
HttpOnly cookies with separate pages in an isolated context. The loopback synthetic
HTTP fixture owns every /api route and contains no backend proxy. No Atlas, real
OTP/email, development database or provider operations are involved. Mocked APIs in
unit/component tests are explicitly separate from real-browser evidence.

Built demo completes the existing email/OTP/Setup flow at 375/768/1440px with no
API calls, persistent auth metadata or horizontal overflow. Built production keeps
real auth forms explicitly unavailable and retains guest navigation with no demo
fallback. Run production/demo builds before npm run test:browser; CI does so in
the same job. The fixture serves those built assets directly, without dev middleware.

The fixture is bundled independently of HMR. Actual BFCache restoration uses full
Chromium (headless shell reports BackForwardCacheDisabledForDelegate), history/CDP
and an assertion of pageshow.persisted=true. Synthetic pagehide/pageshow tests are
separately named and exercise stale-state invalidation. Playwright's ordinary
[goBack does not support BFCache testing](https://playwright.dev/docs/api/class-page#page-go-back),
so that evidence does not rely on its network-navigation bookkeeping.

The post-response storage-failure case confirms that a newly installed synthetic
HttpOnly cookie does not permit automatic recovery when ready publication failed.
The logout cleanup-only fixture confirms 204 without a persisted revoke.

Traces/video/screenshots are disabled. Generated reports/bundles are ignored.
No real credentials or personal data are fixtures or committed artifacts.

## Limits and remaining gates

- Required APIs/storage failures leave guest navigation available; auth fails closed.
- One frontend origin per API cookie domain is a protocol precondition. Different
  origins or external writers cannot be serialized by this Web Lock.
- Fresh-context initialization is an explicit caller precondition, not a browser
  proof. Stage 3 must not turn it into an automatic missing-record reset.
- Frozen tabs cannot repaint instantly, and already-authorized server work cannot
  be retroactively cancelled. Resume/new work/result publication rechecks fences.
- Same-origin XSS is outside coordination's protection. Memory sharing does not
  establish a new browser security boundary.
- A hung live holder reduces availability rather than allowing a lock steal.
  An ambiguous successful mutation can require fresh OTP and strand a Session slot.
- Browser coordination evidence targets pinned Chromium; Firefox/WebKit and
  production hosting/cookie topology are not claimed verified.
- Existing dependency Rollup annotations/use-client warnings are not test failures.
- Full browser-to-UniCon backend/disposable MongoDB/Fake Email journey is Stage 5;
  this fixture does not prove MongoDB transactions or live email delivery.
- Frontend CSP remains Stage 5 built-artifact/local-header verification and P14
  production-header acceptance. Outlook logo and SPF/DKIM/DMARC findings remain open.

Suggested commit: `feat(frontend): add coordinated authentication runtime and query isolation`.
