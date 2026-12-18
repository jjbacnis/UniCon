# Rapid functional development MVP

## R1.2.2 refresh failure handling

Local implementation candidate on accepted `211afbe`. Backend protocol and dependencies
are unchanged. REFRESH_CONFLICT writes a shared conflict marker and waits at most
two seconds outside Web Locks before one bounded lock/peer check. Tabs cannot rotate
or destructively reset that marker during the wait. Only a newer committed ready
fence in the same lineage/lifecycle and its correlated live Access can restore auth;
completion also requires full scope. Without that result, isolation ends recovery
and opens ordinary sign-in. A newer logout/sign-in boundary is preserved. Existing
three-second lock-queue and 250ms peer bounds apply; suspended pages continue on
resume rather than polling. The runtime never automatically replays a credential request.

Failure handling distinguishes terminal Session/account denial, documented
nonmutating rejection (including 429), read-only outages and ambiguous credential
operations. Known nonmutating failures retain valid Access without extending its
expiry; Retry-After (one-second coordination debounce when absent) prevents tabs
without Access from repeatedly rotating during admission denial. Read outages keep
settled credentials. A refresh 503 cannot safely be treated as a rollback: signing
or delivery may fail after commit, as documented in [refresh rotation](REFRESH_ROTATION.md).
Network/invalid-success responses have the same unavailable-result limitation.
Isolation then asks for normal OTP sign-in, without technical messages or manual
initialization. The server's stranded Session remains counted; recovery without a
deliverable winner is V2 work requiring separate protocol review, not old-proof replay.
A successful peer sign-in after shared logout now restores the initiating tab too.

Regression fixtures cover pre/post-rotation 503, lost/malformed responses, 429 with
shared backoff, bounded conflict/no winner, an exact newer winner, completion scope,
logout/new-sign-in races and login after common logout. Both truncated responses and
empty socket closes are covered; Chromium can resend the latter below fetch, so the
assertion is no further runtime requests after failure, reload or new sign-in.
Winner publication is modeled in unit tests; honest current frontend writers already serialize through Web Locks,
so 409 does not guarantee another tab has a deliverable winner. Browser tests use
real IndexedDB/Locks/Channel and a synthetic loopback server, never a real database
or email. All R1.2.1 native-focus/reload/expiry and shared-Session tests remain.
Mixed frontend bundles can reject new coordination fields and fail closed; reload
stale tabs when reviewing a new build.

Final local verification: 101/101 frontend Vitest tests and 44/44 Chromium browser
tests pass, including every R1.2.1 regression. Frontend lint/format/typecheck,
production/demo builds, backend build and diff whitespace checks pass. Browser
fixtures do not prove real backend Session persistence; the shared identity and
rotation accounting are synthetic. No R1.2.2 commit, push, deploy, live database/email
test or remote CI run is included. Suggested commit:
`fix(auth): bound refresh conflict recovery and preserve safe retries`.

## R1.2.1 frontend tab lifecycle correction

Ordinary tab switches no longer suspend AuthRuntime: settled Access, private Query
cache and peer sharing survive hidden/visible transitions. Actual pagehide/freeze
retain private-state invalidation. Peer credential changes trigger the existing
single-flight bootstrap under Web Locks/committed IndexedDB; same-lifecycle refresh
preserves cache while logout/new identity/lifecycle invalidate it immediately.
Production distinguishes temporary Session restoration from confirmed guest state,
preserving the requested route and the mounted public OTP form.

The native Chromium regression bypasses Playwright's focus emulation and checks real
focus/visibility, two tabs, reload, natural Access expiry, one fixture Session,
bounded rotations and cross-tab logout. It uses only the loopback synthetic server
and an owned temporary browser profile. CI wraps browser checks in Xvfb. Backend
transport is unchanged; conflict/ambiguous credential handling is superseded by
R1.2.2 above. Earlier Stage 2/MVP lifecycle descriptions below
record historical behavior.

Local verification: 91/91 frontend Vitest checks, 40/40 browser checks, frontend
lint/format/typecheck and production/demo builds, backend build, and diff whitespace
check pass. The native scenario starts with one OTP request/verification, opens a
second tab, switches real focus and reloads without refresh; natural Access expiry
causes exactly one shared refresh with the same fixture Session ID. No real database,
email, production smoke or remote CI run was performed. Owner review is pending.

Status: implementation candidate on top of P7 Stage 2 `d7bbf43`, December 16, 2026.
No new MVP commit, push, deployment, Atlas operation or live email was performed.
P5/P6 and Stage 1 acceptance are owner-reported. Stage 2 is a separate local commit;
local origin/feat/frontend was one commit behind HEAD. Latest available remote run
was successful for `a83cd15` (49848314922), not `d7bbf43`. This work does not declare
Stage 2 final acceptance, P8/P10/P11 closure or production acceptance.

## Implemented journey

Welcome → OTP request/verification/resend → initial onboarding or existing login →
self Profile → edit/save → create a text Post → own Feed → reload restoration → logout.
The page and AuthModal share the existing real adapter and one AuthRuntime.
Completed profile and full Session remain independent; restricted Sessions elevate
through the existing completion operation, with `{}` for an already completed profile.
Production does not offer an avatar picker; the isolated demo keeps its local preview.

AuthRuntime and BrowserCoordinator are unchanged. No credentials enter browser storage,
Query keys/data or mutation state. The initial bootstrap must settle before auth is
available. A missing coordination record offers explicit initialization only after the
owner confirms a newly isolated cookie context. Missing data never triggers an automatic
reset. Invalid, disappeared, uncertain or inaccessible metadata is not repaired. Use a
new isolated browser profile/private session for recovery; do not delete metadata while
keeping cookies. Private drafts/views reset on logout and coordination boundaries.

Profile uses the existing P6 GET/PATCH APIs, shared input/button controls and private
TanStack Query cache. There was no preexisting functional Profile editor, only a route
placeholder. The small editor supports names, birthday, bio, program, semester, expected
graduation, home country, city, housing and languages. It submits changed leaves only;
blank optional values clear to null. Institution/email remain immutable. After PATCH,
a fenced self read publishes authoritative data. No credentials/Session state changes.
Privacy preferences are displayed; changing them and avatar storage remain deferred.

## OTP form lifecycle correction

The MVP presentation originally keyed AuthEntry to the runtime callback generation
and treated PAGE_SUSPENDED as a broken coordination state. Switching away to read
email therefore remounted the form and lost its challenge/code, although it did not
revoke the server Session. The correction retains the adapter/form during suspension
and keys guest resets to the validated durable signed-out lifecycle. Actual logout,
invalid metadata and private-cache invalidation retain their existing behavior.
AuthRuntime and BrowserCoordinator are unchanged; no proof/code is persisted.

The existing built-production browser case now checks partially entered OTP retention
for both page and modal, active Session resume without another verification/rotation,
and challenge disposal on peer logout. It failed at OTP retention against the previous
bundle and passes with the correction. Lifecycle events are synthetic in real Chromium;
no real mailbox, Atlas or email delivery is used. The existing stale-state lifecycle
case also passes (2/2 selected browser cases); 24/24 selected App/runtime/integration
checks pass. No new test cases or dependencies were added.

Suggested fix commit: `fix(auth): preserve OTP flow across page suspension`.

## Deliberately narrow Posts and Feed

- `POST /api/posts`: full Session, strict `{content}` JSON, trimmed 1–300 characters;
  rejects extra fields and control characters except tab/newline/CR. Ownership,
  institution and `onlyMe` visibility are server assigned.
- `GET /api/feed`: full Session, no query options; latest 50 own private Posts,
  sorted by createdAt DESC then id DESC. DTO: id, content, createdAt,
  author.firstName (current owner's name).
- Separate Post collection/model; Feed only composes permitted read models. No Event
  model is reused, and no linked Event facts are copied or exposed.
- Reads intersect author, verified institution and explicit private visibility. No
  foreign profile or author lookup, public feed, friend wall or permissive social policy.
  This demonstrates durable publications, not institution-wide sharing. Wider audience
  requires implemented privacy/blocking policies and separate approval.
- Creation verifies the raw JWT independently, uses the shared User fence and bounded
  transaction coordinator, checks current User/Session/epoch/time/institution in the
  transaction and rechecks after insertion. Feed uses a read-only snapshot transaction.
  No new limiter policy, implicit DDL or external side effects.
- Only the runtime publishes Feed results into lifecycle/user-isolated Query data.
  Views subscribe to that cache; a late queryFn cannot recreate a cleared private cache.
  Mutations have no automatic retry. An unconfirmed create instructs the user to reload
  before resubmission. There is no idempotency-key duplicate suppression.

## Prepare and run the demonstration

Use the repository Node/npm versions and existing private development configuration.
Do not change secrets, Atlas configuration, institutions, DNS or email provider setup.

1. Build the backend from the repository root:

   ```sh
   npm run build --prefix backend
   ```

2. This revision adds the `posts` collection and `post_owner_feed` compound index to
   the fixed storage inventory. Startup is read-only and will refuse to listen until
   these exist. The owner must independently review the existing development target
   registry/pin and authorize the ordinary guarded operator invocation described in
   [OPERATOR_RUNBOOK.md](OPERATOR_RUNBOOK.md#authindexes--guarded-authentication-storage-preparation).
   From `backend`, the offline plan is:

   ```sh
   node dist/operator/run.js auth:indexes \
     --environment development \
     --expect-database unicon_dev \
     --expect-target "$UNICON_REVIEWED_TARGET_PIN"
   ```

   `UNICON_REVIEWED_TARGET_PIN` means the independently reviewed existing pin, not a
   value derived automatically from the current URI. After review/authorization,
   repeat the exact command with `--apply`. This creates missing compatible structure
   only; it must not reset/drop storage or modify existing data. No development apply
   was executed during this task.

3. Start backend in one terminal, from `backend`:

   ```sh
   npm start
   ```

   The persistent `EMAIL_ADAPTER=fake` deliberately does not deliver mailbox OTPs.
   For an owner-authorized real demonstration, with the already configured development
   Resend settings, use this process-only override instead:

   ```sh
   EMAIL_ADAPTER=resend npm start
   ```

   This does not edit `.env`. It enables real sending when the owner requests a code
   in the UI; do not run it for unattended automated verification. Fake has no exposed
   inbox/debug-code endpoint, and this MVP adds no OTP bypass.

4. Start frontend in another terminal, from `frontend`:

   ```sh
   VITE_API_URL=/api npm run dev -- --host localhost --port 5173 --strictPort
   ```

   The existing Vite proxy forwards `/api/` to `http://localhost:3000`. Use exactly
   `http://localhost:5173`, matching the already approved browser origins. Backend
   must use port 3000 for this default proxy. Do not run separate frontend origins
   against the same cookie context. Web Locks/BroadcastChannel/storage are required.

5. Open a fresh isolated browser profile or a new private session after closing all
   previous private windows. On first visit, explicitly confirm the fresh context and
   initialize it. Enter an institutional email from the provisioned institution,
   verify the delivered code, provide a first name, then open Profile.
6. Edit bio/program or names, save, open Feed and create a text Post. Reload the page;
   confirm that both the Session and publication return. Open Profile and log out.
   Existing-user OTP login should return directly to Profile without overwriting data.
7. The independent presentation demo remains `npm run dev:demo`; it does not contact
   the backend and is not evidence of persistence or authentication.

## Actual verification

- Backend strict typecheck and clean build: passed.
- Frontend strict typecheck, production build and independent demo build: passed.
- Both application lints and changed-file formatting/whitespace: passed.
- Existing targeted frontend tests: 29/29 (App, routing and demo auth).
- Existing targeted backend tests: 16/16 (storage inventory and OpenAPI parity).
- Existing built Chromium production/demo checks: 4/4. No new automated test cases,
  regression suites or dependencies were added. Existing assertions were updated for
  explicit production initialization and the added storage/API inventory.
- Manual Chromium interaction with actual mounted backend and a guarded disposable
  MongoDB 8 replica set/Fake Email: new OTP registration, onboarding, Profile PATCH,
  Post 201, Feed 200, page reload/refresh restoration, logout 204, existing-user login
  and AuthModal login all succeeded. Synthetic `.invalid` fixtures only; OTP proof
  was derived from the owned fixture using existing test primitives, never a real key.
  No product debug endpoint was added. MongoDB contained the saved Post after reload.
- A second synthetic user saw an empty Feed. Unauthenticated Feed/create requests
  returned 401, and the Post count stayed unchanged. Feed widths 375/768/1440 had
  document width equal to viewport width. No real delivery/Atlas/browser production
  topology acceptance is claimed.

The temporary browser/server/container were closed and removed after the smoke.
The resend button remains wired to the unchanged real adapter; its full cooldown was not manually repeated.
Resend delivery, live development target structure preparation, institution-wide
sharing, race/load regressions, other browsers and production remain unverified here.
Resend/Outlook/SPF/DKIM/DMARC findings are unchanged. The 300-character limit and
50-entry window are development constraints; no Post edit/delete, attachments,
interactions, advanced pagination or Sessions UI is included.

## Review surface and suggested commit

- Backend: `src/modules/posts/*`, `src/modules/feed/feed.http.ts`,
  `src/app/authentication.ts`, `src/app/routers/index.ts`,
  `src/shared/database/authentication-storage.ts`.
- Frontend: `src/app/ProductionApp.tsx`, `Mvp.css`, `AppRoutes.tsx`, `src/App.tsx`,
  shared auth forms/adapter/types/flow, `src/features/profile/ProfilePage.tsx`,
  `src/features/posts/*`.
- Contracts/docs: OpenAPI, operator runbook, this guide, current README/plan/architecture
  notes. Existing smoke/inventory assertions updated; no new tests written.

Suggested separate MVP commit after owner review:
`feat(mvp): connect OTP profiles and private text publications`.
Do not include the already committed Stage 2 changes in that commit.

### Exact changed files

```text
README.md
backend/README.md
backend/src/app/authentication.ts
backend/src/app/routers/index.ts
backend/src/modules/feed/feed.http.ts
backend/src/modules/posts/posts.dto.ts
backend/src/modules/posts/posts.http.ts
backend/src/modules/posts/posts.model.ts
backend/src/modules/posts/posts.service.ts
backend/src/modules/posts/posts.validation.ts
backend/src/shared/database/authentication-storage.ts
backend/test/authentication-storage.test.js
backend/test/integration/authentication-storage.test.cjs
backend/test/openapi.test.js
docs/ARCHITECTURE.md
docs/IMPLEMENTATION_PLAN.md
docs/MVP_DEMO.md
docs/OPERATOR_RUNBOOK.md
docs/openapi.yaml
frontend/FRONTEND_IMPLEMENTATION_PLAN.md
frontend/README.md
frontend/src/App.test.tsx
frontend/src/App.tsx
frontend/src/app/AppRoutes.tsx
frontend/src/app/Mvp.css
frontend/src/app/ProductionApp.tsx
frontend/src/features/auth/AuthFlow.tsx
frontend/src/features/auth/SetupProfileForm.tsx
frontend/src/features/auth/auth.types.ts
frontend/src/features/auth/realAuthAdapter.ts
frontend/src/features/auth/useAuthFlow.ts
frontend/src/features/posts/FeedPage.tsx
frontend/src/features/posts/posts.api.ts
frontend/src/features/profile/ProfilePage.tsx
frontend/src/pages/UnavailablePage.tsx
frontend/test/browser/coordination.spec.ts
```

## Linked Event creation from Feed and Profile

The shared composer now has a MapPin **Add event** toggle. Enter publication text,
open Event details, provide a name, future local date/time, duration, text location,
optional participant limit, tags and the Check in setting, then press the Send icon
(**Create event**). Toggling back preserves both drafts; a successful creation clears
them. For you and Profile Blog show both types; Events/Posts filter the latest 50
own publications. Reload to verify persistence after a confirmed response.

`POST /api/posts` accepts an optional `event` object. The existing full-Session/User
fence and transaction coordinator persist an independent Event in `events`, its
creation audit in `eventhistories`, and the Post's optional `eventId` in `posts`,
then recheck current authority before commit. No new collections/indexes, operator
apply or existing-data migration is needed. The start time must be after database
time; duration is 1–43,200 minutes, limit 1–10,000 when supplied, and tags are up to
10 unique normalized values of up to 30 letters/digits/underscore/hyphen.

The new Event is server-assigned `onlyMe` with the current verified institution.
`GET /api/feed` resolves previews independently under matching creator, institution
and private visibility in the same read snapshot. Ineligible/missing links expose
neither Event identifier nor preview. Legacy public/shared Event list/detail/update
paths exclude these private Events. Legacy map-based Event validation remains;
private composer Events use a required text location without fabricated coordinates.
No client-controlled ownership, institution or visibility is accepted. No mutation
is blindly retried. An uncertain creation should be followed by an explicit reload
before resubmission.

Participant limit and Check in are persisted Event settings. Join/attendance/check-in
commands, Friends only/public sharing, Event editing through the composer, images
and relationship indicators remain deferred. Event details live on Event, not Post;
Post creation does not establish a general social Feed or publish private profiles.

Verification for this increment: strict TypeScript, both app builds, frontend demo
build, changed-code lint/format checks, 25 selected database-free backend tests, and
Chromium synthetic smoke on Feed/Profile at 1440px and 375px (draft preservation,
past-date rejection, one submission, Event preview, filtering and reload). No live
Atlas write, real email, production activation or live persistence smoke was run.
The owner can verify the database-backed path with the steps above after rebuilding
and restarting their local backend; no environment/secret changes are required.
