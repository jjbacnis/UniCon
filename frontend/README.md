# UniCon frontend

Rapid development MVP connects production Welcome/OTP/Setup/AuthModal to the existing real runtime, plus self-profile editing and a private text-publication Feed. Browser context initialization is automatic; no demo fallback. See [demo setup and actual verification](../docs/MVP_DEMO.md). Stage 2 remains the separate `d7bbf43` commit; historical deferred-screen descriptions below are superseded for this MVP only.

R1.2.1 changes frontend tab lifecycle/reconciliation only. Ordinary hidden/visible
transitions retain memory Access, private Query data and peer sharing. Actual
pagehide/freeze still invalidate private callbacks/cache; logout, identity and
lifecycle changes still clear private state immediately. Credential-change hints
reuse the existing single-flight bootstrap, which waits for the writer's Web Lock
and reads the committed IndexedDB fence before adopting peer Access. The localStorage
mirror can invalidate state but cannot authorize restoration. Production shows a
separate recovery view without redirecting to sign-in or showing guest navigation;
public OTP forms remain mounted across temporary restoration.
Credential submissions carry a presentation-only operation marker so correctable
OTP/setup errors stay in their form instead of becoming a Session recovery screen.

R1.2.2 coordinates REFRESH_CONFLICT before destructive isolation: a shared metadata
marker prevents refresh/recovery in other tabs during a two-second wait outside
Web Locks. One subsequent lock acquisition (existing three-second queue bound)
checks committed IndexedDB and an exact-stamp peer reply (250ms bound). Only a
newer ready result in the same lineage/lifecycle is eligible; completion requires
full scope. No winner means namespace isolation and the ordinary sign-in form.
A later logout or explicit sign-in supersedes the waiter and is never reset.
Deadlines are coordination hints, never authorization evidence. Browser suspension
may defer execution until resume; the runtime does not poll or replay credentials.

Known nonmutating rejections retain usable Access with its original deadline and
share Retry-After (or a one-second coordination debounce) so tabs without Access
cannot cause a refresh ping-pong. Read-only network/503 failures retain settled
credentials and may retry reads. Terminal Session/account denials clear private
state. Network/protocol failures and credential-operation 503s remain ambiguous:
the server can commit rotation before returning 503 or losing its response. Without
a deliverable result, isolation requires normal OTP sign-in, without technical
recovery messages or manual confirmation. Full recovery of such stranded Sessions
requires a separately reviewed V2 protocol; the old Session remains server-counted.
A confirmed new peer sign-in also releases the logout initiator's local intent.
Backend protocol and dependencies are unchanged; no blind refresh retry was added.
Mixed old/new frontend bundles fail closed on new metadata; reload stale tabs.
The native-focus browser regression launches owned Chromium directly through CDP
to avoid Playwright's automatic focus/visibility emulation, using a disposable
profile and the same loopback-only synthetic server. Linux runs need a display:
`xvfb-run -a npm run test:browser` (also used in CI). No real Session/database/email
is involved in these browser checks; the fixture supplies a stable Session identity.

## Current scope: P7 Stage 2 runtime acceptance candidate

P7 Stage 2 adds native fetch/Zod wire validation, a memory-only Auth Runtime,
Web Locks/BroadcastChannel coordination and nonpersistent TanStack Query server
state. Existing authentication forms remain unavailable in production until
Stage 3 wires the shared real adapter. Demo presentation/behavior remains isolated.
The historical FE-04 description below records the preceding presentation baseline.

The runtime never persists Access, refresh, OTP, identity/profile or token hashes.
One versioned localStorage record stores only random operation IDs, revision,
lifecycle and phase. It is not authentication evidence. Missing/corrupt/unavailable
metadata blocks automatic restoration and never silently reinitializes. The explicit
`initializeFreshContext()` command has a caller precondition of a newly isolated
cookie context; it is not a recovery/reset command. Stage 3 must respect that
precondition when presenting first-use/recovery. Legacy storage remains untouched.

Healthy ready metadata permits restoration from an exact-stamp peer Access or one
rotation. An orphan pending/uncertain mutation blocks rotations and old peer Access.
Read-only network/503 failures preserve settled Access and can retry the read;
they do not quarantine credentials or require OTP. Logout 204 confirms cookie
cleanup, not necessarily Session revoke. See the accepted
[protocol](review/p7/AUTH_RUNTIME_PLAN.md) and
[implementation/evidence](review/p7/STAGE_2_RESULTS.md) for boundaries and limitations.

Pinned additions: `@tanstack/react-query@5.108.7` (React 18/19 peers), `zod@4.6.7`,
and development-only `@playwright/test@1.66.0` (Node >=20). Existing React/Vite/Node
versions remain unchanged. Build production/demo first; `npm run test:browser` runs full Chromium with a
loopback-only synthetic HTTP fixture; install it with `npx playwright install chromium`.
The fixture intercepts every API route and has no backend proxy, Atlas or mail access.
Trace/video/screenshots are disabled to avoid retaining in-memory credentials.
CI now runs Vitest, both frontend builds and the browser suite. Backend isolated
integration stays in its existing job. No remote CI result is implied by local checks.

Production creates one application-owned runtime/QueryClient. StrictMode replay
shares bootstrap; actual unmount disposes resources. Credential mutations do not
use Query mutation caches. Private DTO writes are fenced and auth invalidation
aborts reads/clears private state. Frontend CSP remains a Stage 5 built-artifact
browser gate and P14 hosting gate; Stage 2 does not deploy or configure hosting.

The owner authorized a fresh frontend in `feat/frontend`, superseding the earlier Part 1 parity-migration plan. The password/map UI, API wrapper, localStorage authentication and MapLibre dependency have been removed. Existing browser storage is not read, migrated or cleared by this application.

The production application now renders a guest shell and route placeholders. A separate demo entry uses the same route tree/layouts to preview Guest, Student and Messages presentations. Student is a visual scenario, not authentication state. FE-04 adds shared authentication/onboarding presentation and an isolated demo auth adapter. No real authentication, API client or credential storage is implemented. FE-01 was owner-accepted at `1abc3c3`; FE-02 was technically accepted at `4ee865f`. FE-03 was fully owner-accepted at `46e6dc4`; FE-04 awaits owner review. Academic and production acceptance gates remain unchanged.

React/React DOM 18.3.1, Vite 5.4.2 and the React Vite plugin 4.3.1 remain unchanged. Use repository `.nvmrc`: Node 22.19.0 and npm 10.9.3. Frontend and backend remain separate npm packages; frontend is ESM.

## Backend integration status

The merged backend provides institutional OTP/Session authentication and P6 onboarding/self-profile APIs. Password routes have been removed. This frontend already replaces the legacy password/localStorage UI with shared FE-04 presentation; production authentication remains unavailable and demo uses an isolated in-memory adapter. P7 will connect the existing UI to the live backend contracts. Merging the branches does not implement API integration or establish production readiness.

## Local commands

Run from `frontend/` after selecting the repository Node version:

```sh
npm ci
npm run dev
```

Both compositions run without a backend. Vite retains `/api/` proxying to `http://localhost:3000`; the proxy is development-only. `.env.example` retains `VITE_API_URL`, an optional public backend origin without `/api`. No API client consumes it yet. A future accepted adapter will append `/api`; empty origin will use same-origin requests and the development proxy. Vite environment values are public build-time data, never secrets. Existing private `.env` files must not be committed or overwritten.

| Command                     | Purpose                                                                       |
| --------------------------- | ----------------------------------------------------------------------------- |
| `npm run typecheck`         | Strict app/test and tooling checks without emitting files                     |
| `npm run lint`              | JavaScript configuration and typed TypeScript/React/Hooks lint, zero warnings |
| `npm run format:check`      | Check the same explicit source/config/docs list as `format`                   |
| `npm run format`            | Format that list; excludes lockfiles, generated files and environments        |
| `npm test`                  | Run isolated Vitest/jsdom component tests once                                |
| `npm run test:watch`        | Watch component tests                                                         |
| `npm run build`             | Typecheck, then produce `dist/` using Vite                                    |
| `PORT=4173 npm run preview` | Serve the existing production bundle locally                                  |

Preview is a local verification server, not a production hosting plan. Build output and dependencies are ignored. Root CI remains unchanged: its existing frontend job runs install/lint/format/build; the newly added test command is currently a local acceptance check, not a claimed CI gate. Build now includes typechecking.

## Source and tooling

- `src/main.tsx`: guarded DOM mount with React StrictMode.
- `src/App.tsx`: production BrowserRouter with guest presentation and unavailable-auth modal entry.
- `src/vite-env.d.ts`: Vite types and optional public API-origin declaration.
- `src/App.test.tsx`, colocated route/UI tests and `test/setup.ts`: production isolation, routes, component behavior and DOM cleanup.
- `tsconfig.json`: strict application/tests, Bundler resolution, automatic JSX, no emit or JS interoperability; unchecked indexing and exact optional properties enabled.
- `tsconfig.node.json`: Node tooling configuration, checked separately.
- `vite.config.ts`: React plugin, unchanged API proxy, Vitest setup and production graph guard. `vite.demo.config.ts` builds the separate demo entry; both configs receive tooling typechecking.
- `eslint.config.js`: TypeScript type-aware recommended rules, React/Hooks checks, browser/Node scopes and Prettier conflict suppression.

FE-01 dev dependencies are pinned in `package.json`: TypeScript 5.9.3; React types 18.3.18/React DOM types 18.3.5; Node types 22.15.32; typescript-eslint 8.48.1; Vitest 3.2.6; jsdom 26.1.0; Testing Library React 16.3.0, DOM 10.4.0 and user-event 14.6.1. user-event tests actual UI/navigation behavior; there are no test-only product widgets. FE-01 added no test UI, coverage package, state manager or runtime framework. `skipLibCheck` skips external declaration checking because retained Vite 5.4.2 declarations conflict with Rollup under `exactOptionalPropertyTypes`; application, tests and tooling source still receive strict checking, including exact optional properties. This is a documented dependency-type limitation, not evidence that all dependency declarations are valid. The retained ESLint 9/Vite 5 baseline has tooling maintenance limitations; FE-01 does not assert current security or production readiness.

## Next steps and boundaries

See [frontend roadmap](FRONTEND_IMPLEMENTATION_PLAN.md) and [design system specification](DESIGN_SYSTEM.md). FE-02 is technically accepted at `4ee865f`; FE-03 was fully accepted at `46e6dc4`. FE-04 presentation is implemented pending review. Original brand/avatar SVGs were copied into `src/assets/`; `../design/` is unchanged.

The separate demo composition uses an in-memory adapter for auth only; Feed, Events and other features remain placeholders. Production must never fall back to mocks or consume demo presentation selection as authentication. Shared layouts/routes already serve both compositions.

Real API integration follows backend acceptance and confirmed activation, not merely the presence of an OpenAPI path. The target is institutional OTP, memory-only Access JWT, browser-owned HttpOnly refresh cookie and current-account/session enforcement. No password compatibility is planned. [Product](../docs/PRODUCT_SPEC.md), [architecture](../docs/ARCHITECTURE.md), [OpenAPI](../docs/openapi.yaml), [canonical delivery plan](../docs/IMPLEMENTATION_PLAN.md) and [academic gates](../docs/ACADEMIC_REQUIREMENTS.md) remain authoritative except for the owner's explicit fresh-frontend decision.

Both-app functionality, persisted Event lifecycle/history, guest privacy, responsive framework, deployment and final submission gates remain mandatory. FE-01 does not close P7/P9/P14. No backend/database verification, remote CI or deployment is implied by frontend checks.

## FE-02 development preview

Start `npm run dev`, then open `http://localhost:5173/ui-preview.html` (use the actual port printed by Vite). The separate `ui-preview.html` → `src/dev/main.tsx` entry renders component states, not a product screen. The entry checks `import.meta.env.DEV`; production `src/main.tsx` never imports it. Standard `npm run build` produces only production `index.html`, application assets and locally served fonts. Its module-graph guard rejects `src/dev/` and `src/demo/`. The dev server is for local development only; this is not a publicly protected preview route.

Runtime additions are pinned: Bootstrap 5.3.8, Lucide React 0.468.0 and Fontsource Inter Variable 5.3.2. Lucide declares React 18 compatibility; all installed peers resolve without changing React/Vite. Bootstrap's Popper peer is installed transitively by npm but no Bootstrap/Popper JavaScript is imported. Only grid/utilities CSS is loaded; do not use Bootstrap component, color or typography classes. Inter uses Fontsource local WOFF2 files with `font-display: swap`, no Google Fonts requests.

Approved primary Button geometry is 60px minimum height and 24px radius (60px at normal text size); text enlargement can increase height to preserve content. Text Button and IconButton are compact 44px controls. All controls and dialogs inherit `--font-family`. Detailed approved/provisional tokens, component contracts and retained contrast limitations are in [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).

Component tests cover disabled/loading behavior, keyboard activation, accessible input descriptions, avatar fallback, icon names and controlled dialog dismissal. jsdom stubs only native dialog methods for lifecycle testing; actual focus behavior is checked in Chromium. Optional manual browser evidence script:

```sh
# In another terminal, with Vite running and an existing Playwright + Chromium installation:
node test/browser-review.js /absolute/path/to/playwright/index.mjs
```

Playwright is external review tooling, not a project dependency or root CI change. The script writes [review evidence](review/fe02/README.md), tests 375/768/1440px and 200% text, and records native Dialog Tab/Escape/focus behavior. This does not claim screen-reader certification, a full accessibility audit or production end-to-end acceptance.

## FE-03 shell, routing and compositions

Only new dependency: `react-router@7.18.7`, declarative mode. Its React >=18 and Node >=20 peers/engine match the retained baseline; no framework plugin, React Router DOM wrapper, state manager or Query integration was added.

| Command                                                      | Result                                                                            |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `npm run dev`                                                | Production composition in local Vite; open `/feed`                                |
| `npm run dev:demo`                                           | Demo-config Vite; open `/demo.html#/guest/feed`                                   |
| `npm run build`                                              | Typecheck and guarded production graph → `dist/index.html`                        |
| `npm run build:demo`                                         | Typecheck and demo-only entry → `dist-demo/demo.html`                             |
| `npm run preview:demo`                                       | Serve built `dist-demo` on `http://127.0.0.1:4174`; open `/demo.html#/guest/feed` |
| `PORT=4175 npm run preview -- --host 127.0.0.1 --strictPort` | Serve production bundle locally on port 4175                                      |

The default Vite dev server also exposes the separate development entries; it must not be treated as a public production server. Neither isolated entry is part of the production bundle. Demo reuses all product styles and responsive rules unchanged, with normal document scrolling; its CSS styles only the floating review controls. `dist-demo/` is ignored by frontend-local Git/ESLint/Prettier rules. The demo build intentionally uses Vite production compilation with a visible Demo banner; `import.meta.env.DEV` is not used as authentication or as a demo-build gate.

Production uses BrowserRouter. Future static hosting needs SPA fallback to `index.html` for direct routes; Vite preview supplies this for local smoke checks. Demo uses HashRouter under `demo.html`, so nested routes need no server rewrite. Build output was tested through HTTP from `dist-demo`, not via a dev server or `file://`.

`src/app/AppRoutes.tsx` is the single shared route tree. `src/demo/DemoApp.tsx` supplies Guest/Student prefixes, the demo auth adapter and visible scenario controls, reusing that tree. `src/app/navigation.ts` provides shared navigation metadata; sidebar, mobile bottom navigation and mobile menu use `NavigationLinks`. `ShellVariant` controls presentation only; it is not a user/session claim, frontend authorization policy or API permission. Production never reads a demo selector, stored token or URL parameter to select Student. Private destinations show an unavailable placeholder until accepted real authentication/feature integration.

### Routes

Paths below are production-relative. Demo uses the same paths after `/demo.html#/guest` or `/demo.html#/student`.

| Path                                       | FE-03 destination                                                    |
| ------------------------------------------ | -------------------------------------------------------------------- |
| `/`                                        | Replace redirect to `/feed`                                          |
| `/feed?tab=for-you`, `events`, `posts`     | Feed placeholder with URL filter links; unknown tab displays For you |
| `/events/:eventId`                         | Independent Event detail placeholder                                 |
| `/auth`                                    | Standalone Welcome/OTP/Setup UI; production explicitly unavailable   |
| `/profile`, `/notifications`, `/settings`  | Student placeholders; unavailable in Guest/production                |
| `/messages`, `/messages/:conversationId`   | Student list/detail frame; unavailable in Guest/production           |
| `/profiles/:userId`                        | Reserved other-user profile; Student only                            |
| `/posts/:postId`                           | Reserved Post Details placeholder                                    |
| `/events/:eventId/history`                 | Reserved Event History; Student only                                 |
| `/events/:eventId/edit`                    | Reserved Event Edit; Student only                                    |
| `/about`, `/privacy`, `/terms`, `/contact` | Information placeholders, not approved legal copy                    |
| unmatched path                             | Not Found with return-home link                                      |

Reserved routes implement no feature, permissions or data fetch. URL IDs are illustrative routing parameters, not validated backend identifiers or evidence of resource existence. Production is guest-only presentation; its unavailable page is not a substitute for future server authorization.

### Layout and accessibility

`ApplicationLayout` composes sidebar, `main`/Outlet, discovery and mobile navigation. Desktop >=1200px uses provisional Bootstrap 3/6/3 proportions/max-width 1440px. Tablet 768–1199px uses a compact accessible icon rail and main content, without discovery. Mobile <768px uses a brand/menu header, one content column and fixed bottom navigation; ResizeObserver measures navigation height so content padding follows enlarged text and safe-area. The sidebar is sticky/scrollable, and the main area uses page scrolling. These are provisional responsive compositions, not Figma measurements.

`MessagingLayout` has a compact navigation rail and list/detail areas without discovery. At mobile width `/messages` displays the list; choosing the sample route displays the conversation area with Back to conversations. No composer, messages, presence, read state or borrowed mockup identities were implemented.

Navigation uses real links, `aria-current`, visible active treatment, accessible icon names and a skip link. Route transitions update document title, reset page scroll and focus the new main heading after Dialog cleanup. The native mobile menu closes on link navigation/location change; Escape returns focus to its opener. The skip link remains a native anchor, prevents fragment navigation, then focuses and scrolls to main content without changing the BrowserRouter URL or HashRouter route. Essential navigation remains available when discovery is hidden. Palette, Inter and component styles are reused from FE-02; existing contrast caveats remain unchanged.

### FE-03 verification and evidence

Local quality gates: clean lockfile install, lint, paired format check, strict typecheck (including demo Vite config), 27 tests, production build, demo build and `git diff --check`. Tests include guest-only production even with synthetic storage/query values, shared routes/reserved destinations, query navigation, Messages routing and negative real-build checks for both demo and UI Preview graphs. The graph tests run in Node; UI tests remain in jsdom.

[FE-03 screenshots and results](review/fe03/README.md) cover Guest/Student/Messages at 375/768/1440px from the built demo. The browser review exercises direct links/reload, Back/Forward, active states, heading focus, mobile menu keyboard/dismissal/navigation, Messages list/detail, 200% text, no overflow/content overlap and no API/source-module requests. Production preview additionally checks deep-link fallback and guest-only behavior. No root CI, real auth/backend, deployment, screen-reader certification or academic persisted-workflow acceptance is claimed.

To reproduce with both built previews running and an external Playwright/Chromium installation:

```sh
node test/shell-browser-review.js /absolute/path/to/playwright/index.mjs
```

No Playwright dependency or browser download was added to the application. No mock adapter was added because static placeholders suffice. Suggested owner commit: `feat(frontend): establish application shell and isolated demo routing`.

## FE-04 authentication and onboarding presentation

`src/features/auth/` contains AuthPage, AuthFlow, EmailForm, OtpForm/OtpInput, SetupProfileForm, a small useAuthFlow controller and AuthEntry (modal entry/context using the existing native Dialog). AuthPage has its own branding/illustration/footer layout without sidebar/discovery. Guest navigation and discovery Join links open the shared flow in a modal, preserving the current URL. Modified clicks retain native link behavior and can open the standalone route.

Production supplies no adapter: email submission is disabled and explicit authentication unavailability is displayed. Continue as a guest works. No mock fallback, fake credential, cookie, password, browser-storage authentication or real auth API request exists. The production module-graph guard remains active. The current OpenAPI still labels OTP paths planned/unmounted and defers completion to P6; real activation/acceptance must be checked separately. Its verify response carries Access credentials/scope, while verified email/institution comes from `/api/users/me`. The UI adapter port exposes safe presentation models, not fake wire AccessResponses. Real memory-only Access/HttpOnly refresh restoration and P6 completion/upload integration belong to accepted FE-10 work.

Demo entry: `/demo.html#/guest/auth`; modal entry: Join Unicon on `/demo.html#/guest/feed`. Expand Demo authentication controls for synthetic email/code instructions, new/returning/incomplete and failure scenarios, or time advancement. All controls/identities/adapter implementation are under `src/demo/`. The adapter uses 10-minute challenges, 60-second resend cooldown, three maximum resends, five incorrect attempts and a five-minute lock. Resend preserves original expiry/attempts; active request reuses metadata without sending. Expiry, lock, rate-limit and resend waiting have distinct UI behavior. No email is sent; it is not a security/rate-limiting implementation. Reload resets demo memory.

After full-page demo success the app replaces the route with `/student/feed`. Modal success replaces only `/guest` with `/student`, preserving the remaining pathname, query/hash and router state. The shared route element remains mounted; prefix replacement suppresses normal scroll-to-top, then focuses the heading after dialog cleanup. No protected action is stored or replayed. Guest/Student URL variants remain presentation, never real authentication. Back/Forward still work; the replaced guest history entry is not duplicated.

First name is required (including non-whitespace); last name/photo optional. Verified identity is read-only; incomplete demo onboarding resumes on reopening. OTP supports paste, leading zeroes, mobile numeric input, explicit Verify and arrow/Backspace/Delete/Home/End navigation. A synchronous submission fence and flow generation checks prevent duplicate requests and late UI transitions after reset/close. No automatic retry or implicit resend is added. Timers derive from absolute adapter deadlines, including background-tab recovery.

Avatar file preview is local only. Provisional limits: PNG/JPEG/WebP, at most 5 MiB; these are not an approved backend upload contract. Form preview URLs are revoked on replacement/unmount; the demo adapter owns a separate URL for the completed in-memory identity until replacement/session reset/disposal. No cropper, upload or persisted avatar is provided.

No new dependencies. Reuse Inter, existing tokens/primitives and native Dialog. See [design-system notes](DESIGN_SYSTEM.md) for provisional dimensions and retained contrast limitations. Local tests cover OTP lifecycle, optional profile fields, duplicate/stale operations, recovery, avatar ownership and unavailable production; [built-browser evidence and 18 screenshots](review/fe04/README.md) cover both presentations at 375/768/1440px. Existing shell/skip-link regressions remain required. Backend, root CI and design originals are unchanged; FE-05 is not started.

### Demo review drawer

Demo navigation, identity and authentication controls are in the collapsed drawer opened by the floating **Demo** control at the bottom right. The 44px control overlays the screen and reserves no layout space; opening the drawer also overlays the product viewport without resizing it. Only the drawer contents scroll when its controls exceed the available space. The product receives the full `100dvh`, with no reserved demo header/footer. Content remains reachable through its own overflow fallback for small screens/enlarged text rather than clipping forms; this is not a global ban on future Feed/Message scrolling.

Auth pages share height-responsive desktop spacing and illustration sizing. Desktop Setup places photo/name fields alongside each other; mobile/modal Setup remains one column. Standard desktop Welcome/OTP/Setup target a single screen from 1366×768, retaining the approved title/logo/button sizes. Enlarged text, error content and small viewports use normal accessible page scrolling.

Welcome and OTP share the compact sign-in presentation (560px form, 52px primary action, 21px action text). Their desktop frame follows the illustration height; fields stay at its center, with header and controls grouped 32px above/below. Secondary OTP actions are stacked. Onboarding may use the taller area up to the logo; mobile/modal use natural document/dialog flow. The browser review accepts an optional output directory to preserve historical evidence: `node test/auth-browser-review.js /absolute/path/to/playwright/index.mjs /tmp/unicon-auth-review/`.

## R1.1B browser authentication recovery

Browser auth uses a shared version-2 coordination record committed in IndexedDB
before releasing the Web Lock; LocalStorage and BroadcastChannel carry hints only.
There is no LocalStorage-only fallback when IndexedDB is unavailable. The browser uses `X-UniCon-Context`
(its lineage UUID without hyphens). Refresh cookies are scoped to this context.
Tabs/reload retain the context and rotate the same server Session; only missing,
incompatible, orphaned or uncertain metadata selects a fresh namespace for sign-in.
No uncertain credential operation is replayed. Delayed responses retain their old
cookie names. Inaccessible Sessions still count toward the existing server limit.
The server clears up to 32 obsolete cookie names observed at request dispatch per
successful cookie response, with a 16 KiB incoming-cookie bound. Headerless callers
retain the previous transport; the new browser never reads its legacy cookie.
A protocol upgrade may require one new sign-in. Unsupported coordination/storage
still fails closed and reports an error through the sign-in form.

The browser fixture waits for initial bootstrap before preparing its synthetic
returning-session state. Browser regressions inject stale pending hints and abort
actual IndexedDB transactions; they do not retry credential operations or tests.
The first use after this storage cutover may require sign-in again. Deployments
must replace previous browser writers together; mixed old/new writer rollout is
not covered by these checks.
