# Unicon — Frontend Implementation Plan

R1.2.1 is accepted at `211afbe`: ordinary tab switches preserve Access/cache/sharing,
and peer reconciliation uses committed IndexedDB and Web Locks. Its native focus,
reload, expiry and shared-Session regressions remain required.

R1.2.2 is a local review candidate: bounded conflict coordination precedes isolation,
known nonmutating rejections preserve usable Access, and new peer sign-in works in
the logout initiator. An unavailable credential result leads to ordinary sign-in;
full ambiguous-rotation recovery is deferred to V2. Backend protocol/dependencies
are unchanged. See [scope and verification](../docs/MVP_DEMO.md).
No R1.2.2 commit, push, deployment or production acceptance is included.

Current authorized rapid MVP: real shared auth screen wiring, self Profile and own private text Posts/Feed are implemented as a review candidate. See [MVP demo guide](../docs/MVP_DEMO.md) for limits, setup and checks. This does not close the remaining formal P7 stages, accept Stage 2 remotely or authorize production/social access.

## P7 — Approved integration stages; Stage 2 planning

Stage 1 is owner-accepted for development at `f154106`. The owner independently
confirmed all three jobs successful in CI 49844838390. Outlook logo rendering and
SPF/DKIM/DMARC findings remain open until production acceptance. Historical Stage 1
preparation entries below retain their original evidence dates.

The owner accepted the general Stage 2 scope: native fetch, memory-only Access
sharing, Web Locks/BroadcastChannel, fail-closed coordination, TanStack Query v5,
Zod v4, Playwright development tooling, and Vitest/browser checks in CI. The
[Stage 2 implementation plan](review/p7/AUTH_RUNTIME_PLAN.md) records the proposed
lifecycle protocol, uncertainty handling, regression matrix and CSP handoff.
The owner accepted the refined block, persistent noncredential metadata and
conservative recovery, then authorized Stage 2 source/dependencies/test/CI/docs.
Stage 2 is implemented as a local acceptance candidate; see
[implementation and verification](review/p7/STAGE_2_RESULTS.md). Review is required
before commit/push. Stage 3 screen integration has not started. Missing metadata
never automatically initializes a lineage: explicit fresh-context initialization
has a newly isolated cookie-context precondition, not inferred safety from absence.

The owner accepted backend P6 at `dea21b4` (392 unit / 314 integration tests,
all three jobs successful in CI 49817935798, owner-reported) and approved five P7
stages: development environment/contracts; auth runtime/coordination; real
OTP/onboarding integration; self-profile/Sessions UI; end-to-end acceptance.
FE-10 proceeds from merged `bb3ae27` without requiring FE-05–FE-09 presentation first.
Sessions management UI is included in P7; in-app security notifications remain later.

Only Stage 1 preparation is active. Existing Atlas `unicon_dev`, fixed localhost
ports 5173/3000, the owned `uniconnection.app` domain and proposed
`mail.uniconnection.app` sender are selected. The owner-supplied backend `.env`
passes offline validation; the independently reviewed target/pin match and both
freshly built CLI offline plans return `OPERATOR_PLAN_VALID` with exit 0. Live
storage readiness was initially unverified. A separately owner-authorized `auth:indexes`
apply returned `uncertain` / `OPERATOR_UNCERTAIN`, exit 75; no retry or Institution
apply followed. The subsequently authorized Atlas compatibility fix replaces `$in`
metadata filters with exact-name queries. Local backend checks pass (394 unit /
314 isolated integration tests), and both builds pass. Live read-only inspection
passes with compatible existing `users`, `events`, `eventhistories`; seven required
collections remain absent, so storage is not ready. Existing operator permissions
and runtime configuration are unchanged. The fix was committed/pushed at `08c2235`;
all three jobs in CI 49833638195 subsequently passed. The owner then separately
authorized one repeat `auth:indexes --apply`, which returned `ready` /
`AUTH_INDEXES_READY`, exit 0 (operation `f6798a6c-74b3-4411-b2a6-e396bb26e13f`).
Aggregate structural readiness is now confirmed; this supersedes the earlier
missing-structure observation above. The owner accepted `08c2235` and structural
readiness, independently confirmed remote CI, then authorized one Centennial
Institution apply. It returned `created` / `INSTITUTION_CREATED`, exit 0, operation
`d80e370f-c34a-44ad-a831-32468d9b82f2`, stable Institution ID
`6b22afd154b641fabdc914b6`. Input and both private environments are unchanged.
The owner accepted provisioning and authorized a development backend smoke with
runtime `unicon_dev` and Fake Email. Current build/runtime target checks, real startup
storage verification, `GET /api/health` (200, `success:true,status:ok`) and explicit
HTTP/MongoDB shutdown all pass; port 3000 is released. Source and private `.env`
files are unchanged. No OTP/User/Session/operator operation was included. The owner
subsequently configured Resend/R2 manually. After the owner corrected `EMAIL_FROM`
to a bare mailbox, the current Fake configuration and an in-memory Resend candidate
both pass the parser without agent changes to `.env`. Public logo GET returns
200/image/png. The owner selected the published transparent 512px PNG as canonical
email logo v1 and authorized replacing the historical opaque 480px local asset.
Download, repository asset and refreshed synthetic preview copy now share SHA-256
`82f47c552f6d7f1d1717e7fa9329b57e9ec239becfa52ad33ce79a952a2b09b0`.
The asset README and Stage 1 evidence are updated; all 15 email tests pass. New
preview: `/tmp/unicon-email-preview-464FB1/index.html`; HTML browser visual review
remains unperformed. The owner accepted `33f0824`, confirmed tracking OFF and
available quota, and authorized one real OTP request to a privately agreed student
mailbox. CI 49842196616 is successful. Real startup/health with process-only Resend,
exactly one request-code POST (HTTP 200), new initial delivery ledger/provider
acceptance and clean shutdown all pass (smoke `258d03a0-e75c-45ad-a6e6-2c54a72ab712`).
The persisted adapter stays Fake; no User/Session, verify/resend, manual retry or
source/configuration change occurred. Provider acceptance does not establish
mailbox delivery. The owner subsequently confirmed receipt and all required text,
but the in-message logo is missing in Outlook with no image-download prompt. Fresh
read-only checks find the canonical PNG reachable and the synthetic rendered image
URL correct; received-message/client diagnosis and visual acceptance remain open.
The received .eml confirms the canonical image element is present; receiver headers
report SPF softfail / DKIM fail / DMARC fail, without an established root cause.
The owner stopped further diagnosis and chose to move forward with logo rendering
and authentication findings deferred. Next is the scoped Stage 2 runtime/refresh
coordination plan; no Stage 2 implementation or production email acceptance is
claimed. No commit/push in this follow-up.
See [environment inspection, joint setup sequence and offline operator templates](review/p7/DEVELOPMENT_ENVIRONMENT.md).

## Decision and ownership

Owner-approved direction: start a new frontend from scratch in `feat/frontend`. This supersedes the previous frontend parity migration, legacy-entry preservation, map-replacement prerequisite and branch-creation instructions. FE-01 was accepted at `1abc3c3`; FE-02 was technically accepted at `4ee865f`; FE-03 was fully accepted at `46e6dc4`; FE-04 is implemented pending owner review. Later steps require scoped review; this roadmap does not authorize all modules at once.

Build an interactive presentation frontend that can become the production frontend through accepted API integration. Backend develops independently. Do not modify backend, root CI or design originals in this workstream without separate coordination. No automatic branch switches, commits, pushes, PR publication or deployment.

Read `../AGENTS.md`, `README.md`, product/architecture/academic requirements, `../docs/IMPLEMENTATION_PLAN.md`, `../docs/openapi.yaml` and applicable `../design/` references. Explicit product/academic rules override screenshots. The canonical plan retains backend dependencies and academic/production gates; this frontend sequence does not declare P7–P14 complete.

## Roadmap

| Step                                     | Deliverable                                                                                                                        | Dependency and acceptance                                                                                        |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| FE-01 — Technical Foundation             | Fresh React/strict TypeScript/Vite app; ESLint/Prettier/Vitest/Testing Library; no product screens                                 | Owner-accepted at `1abc3c3`. Quality checks recorded below                                                       |
| FE-02 — Design System                    | Brand assets, tokens, typography, semantic UI primitives, accessible dialogs and common states                                     | Technically accepted at `4ee865f`; visual values remain refinable                                                |
| FE-03 — Application Shell & Routing      | React Router, Bootstrap grid/utilities with custom UI, responsive guest/student layouts; separate demo composition                 | Owner-accepted at `46e6dc4`; shared shell/routes and isolated demo build                                         |
| FE-04 — Authentication & Onboarding      | Shared email/OTP/setup forms for full-page and modal presentation, explicit local demo scenarios                                   | Implemented pending review; six-digit keyboard/paste, isolated demo flow and production unavailability           |
| FE-05 — Feed & Events                    | Guest-safe content, Event cards/details/create/edit/cancel/history, Hosted/Joined and approved participation presentation          | FE-04; prioritize the academic Event journey; unresolved lifecycle/feed semantics reviewed before implementation |
| FE-06 — Profile & Social                 | Own/other/empty/private/blocked presentation, profile editing and approved relationship interactions                               | FE-05; synthetic demo only until actual privacy/social policies are accepted                                     |
| FE-07 — Messages & Notifications         | Interactive conversation and notification presentation with explicit delivery/read states                                          | Core Event journey first; demo state is never evidence of server persistence or real-time delivery               |
| FE-08 — Settings & Guest                 | Settings and Session-management presentation, complete guest navigation/redaction, static information pages                        | Guest safety begins in FE-03/FE-05; no guest personal-data access or invented legal/retention promises           |
| FE-09 — Presentation Acceptance          | Rehearsable complete journeys, deterministic fixture reset, loading/empty/error states, keyboard/responsive checks and screenshots | Review agreed presentation scope; does not close production or academic acceptance                               |
| FE-10 — Incremental Real API Integration | Replace feature adapters after accepted/activated P5/P6, then P8/P9 and later APIs                                                 | Can proceed per feature in parallel with presentation work; contracts and backend acceptance are explicit gates  |

Messages/social breadth must not delay the academic Event slice. Presentation scheduling does not change the canonical requirement that real auth/User foundations precede new Event business logic. Demo interactions illustrate approved behavior without implementing backend authorization policies.

## Technical direction

Retain Node 22.19.0/npm 10.9.3, React/React DOM 18.3.1, Vite 5.4.2 and plugin-react 4.3.1 during FE-01. Runtime upgrades are separate decisions. Keep independent frontend/backend manifests and lockfiles, existing API proxy and public API-origin convention.

Use strict TypeScript, descriptive identifiers, feature-local components and explicit DTO/view-model boundaries when needed. React Router, TanStack Query and Bootstrap grid/utilities with custom UI remain approved targets, introduced when used. Explain and review optional dependencies. Avoid empty folders, generic adapter registries, DI containers and premature abstractions.

English code/comments/docs; Russian owner communication. Touched source headers use the supplied identity `301468504 - Vadim Iskakov`; the complete team roster and academic external-code interpretation remain unresolved.

## FE-01 — Technical Foundation

Implemented scope:

1. Remove root `App.jsx`, `main.jsx`, `api.js`, `styles.css`, MapLibre and map-only Vite configuration. Remove password/localStorage logic with the old app; do not implement credential migration or storage cleanup.
2. Create `src/App.tsx` and `src/main.tsx` with minimal semantic content and guarded StrictMode mount. Update `index.html`; remove legacy font/theme resources. No product screens or design-system work.
3. Add strict no-emit app/test and Node tooling TypeScript configs and Vite environment declarations. Preserve ESM and API proxy. New application code is TS-only.
4. Add pinned approved TypeScript/types, typescript-eslint, Vitest/jsdom and Testing Library dependencies, verifying peer/engine compatibility and the actual installed tree. Remove unused MapLibre transitive dependencies through the frontend lockfile.
5. Add type-aware lint, matched explicit Prettier lists, typecheck, test/watch and typechecked build scripts. Keep root CI unchanged.
6. Add one foundation component regression verifying semantic render and no API calls. Shared test setup cleans DOM; test runner restores mocks/globals. Detailed interaction tests arrive with actual interactive features, not test-only product widgets.
7. Rewrite frontend README and this roadmap to describe implemented scope and remaining gates accurately.

Current structure (no empty feature folders):

```text
frontend/
  src/
    App.tsx
    App.test.tsx
    main.tsx
    vite-env.d.ts
  test/
    setup.ts
  index.html
  vite.config.ts
  eslint.config.js
  tsconfig.json
  tsconfig.node.json
```

Dependencies and command details: [frontend README](README.md). Suggested owner commit: `chore(frontend): establish fresh TypeScript foundation`.

### FE-01 verification

Local FE-01 verification passed on Node 22.19.0/npm 10.9.3:

- Clean `npm ci --offline --no-audit --no-fund` from the populated cache, including install scripts.
- `npm run lint`, `npm run format:check`, `npm run typecheck`.
- `npm test`: 1/1 component test; accessible main/heading and no fetch calls.
- `npm run build`: typecheck plus Vite production build.
- `git diff --check`; scope review confirms backend, design and root CI unchanged.
- `npm ls` confirms the approved versions, no invalid peer relationships and one retained Vite 5.4.2/React 18.3.1 tree.
- Local Vite startup and HTTP 200 for `/`, `/src/main.tsx`, `/src/App.tsx`, with expected entry/content; server stopped afterward. Local listening/HTTP required sandbox permission. This is HTTP startup smoke, not real-browser interaction or accessibility certification.

The retained Vite/Rollup declarations conflict under exact optional properties; `skipLibCheck` skips dependency declarations while all application/test/tooling source remains strict. npm reports the existing ESLint 9 support deprecation and transitive whatwg-encoding deprecation; no runtime upgrade or security audit was included. No backend/database, remote Actions or deployment verification was performed. FE-02 has not started.

## Demo composition and integration boundary (future)

FE-03 introduces a separate demo entry/build with visible demo identification, deterministic synthetic fixtures and resettable in-memory state. Shared presentation components are reusable by both compositions; feature-specific mock adapters live only in the demo graph. No mock adapters in the production build, URL/storage-controlled production auth bypass, fabricated JWTs, real email calls or API-error fallback to mocks. Verify the production output/dependency graph excludes demo modules when this boundary is implemented.

Before an API is accepted, label feature contracts/view models as provisional. Production features connect incrementally through narrow real adapters; do not invent backend endpoints or change shared OpenAPI from this workstream. Track per-feature demo/accepted/integrated status. Backend acceptance includes activation and confirmed contract/version, not only an implemented-unmounted adapter.

FE-10 implements memory-only access tokens, HttpOnly cookie transport, approved browser marker/header rules, refresh/bootstrap/logout and query-cache cleanup after P5/P6 acceptance. No localStorage/sessionStorage credentials, refresh-token JavaScript access, arbitrary mutation retry or protected-action replay after sign-in. Verify reload/tabs/refresh conflict/expired/revoked/logout cases with isolated fake-email E2E. P6 first name is mandatory; optional fields cannot block completion, but skipping required completion cannot grant full access.

## Design and presentation acceptance

Use original logo/icon/avatar/chat background assets through approved runtime copies in FE-02 onward. Never copy mockup names, email addresses or photographs into fixtures. Auth page/modal reuse the same forms; OTP resend keeps original expiry, countdown is display only. Public views omit author/profile/institution/participant/comment/history identities. Screenshots of blocked/private profiles do not authorize exposing their personal headers.

Desktop references cover auth, guest/feed, profiles, messages and notifications. Event Details/History/Management, Settings and mobile compositions need owner review. General maps to Lifestyle; Wall wording follows product. Product-unresolved lifecycle, visibility, blocking, interaction-sharing and check-in rules remain unresolved rather than becoming accidental demo contracts.

Start responsive checks at 375/768/1440 px; test focus/keyboard/dialog return focus and relevant pending/disabled/error/empty states. Capture review screenshots/recordings when actual screen work begins. Presentation acceptance is separate from production API acceptance and the academic persisted both-app workflow.

## Review and remaining gates

After each step provide changed files, purpose, actual verification, limitations and a proposed commit message. Stop before the next unapproved step. Coordinate backend contracts and shared files before integration. Keep fixtures synthetic; no real database/email tests or production use.

Academic gates remain: both apps run; real auth/profile and owner-only Event management; no physical Event deletion; persisted lifecycle/history; guest-safe reads; responsive framework; required headers/attribution; Git/cloud deployment and final submission evidence. Production gates additionally require accepted API/security/privacy behavior, environment/hosting and end-to-end checks. A presentation demo satisfies neither gate by itself.

## FE-02 — Design System checkpoint (technically accepted at 4ee865f)

Owner authorized tokens/styles, primitives and a development-only preview as one reviewable change; no commit/push performed. Figma MCP absence is explicitly nonblocking. Owner-provided colors, primary button dimensions, Inter Variable family/400–700 weights, spacing scale, Bootstrap breakpoints and focus indicator are retained. Unconfirmed typography/geometry are provisional in `src/styles/tokens.css`; this is not a claim of exact Figma measurements.

Implemented:

- Copied original logo/icon/avatar SVGs, preserved `design/`; local Fontsource Inter Variable for all interface text.
- Approved palette, spacing and focus tokens; provisional typography/dimensions, semantic global styles, Bootstrap grid/responsive utilities without framework component CSS or JS.
- Button, Input, Avatar, native Dialog, IconButton, Spinner and FormMessage; strict typed props and local CSS with `.unicon-*` names. No feature/API/auth abstractions.
- Separate dev gallery at `/ui-preview.html`, excluded from the production import graph/build. No demo adapters, product screens, router or authentication.
- Native Dialog closes on Escape/close, cycles Tab/Shift+Tab, restores focus to the opener and restores previous page overflow on close/unmount.
- Component behavior tests, real Chromium review script and six screenshots under `review/fe02/`.

See [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) for component contracts, sources, exact approved/provisional distinctions, contrast calculations and limits. The accepted palette has low-contrast secondary text/borders; keep small active copy in primary text, reserve inactive colors for genuinely disabled controls and retain the documented input-border limitation without silently recoloring it.

Verification: lint, format check, strict typecheck, 8/8 tests, production build and `git diff --check` passed locally. Chromium passes at 375/768/1440px: no page overflow, 200% text, expected primary/compact dimensions, keyboard activation, disabled/loading semantics, local fonts/no external requests, native Dialog focus/cancel/close/confirm and reduced-motion behavior. Standard production output contains no preview HTML, preview content, demo modules or UI-only icon library. Screenshots and JSON results are review artifacts, not a full accessibility/production acceptance report. Backend and root CI remain unchanged. FE-03 has not started.

Suggested owner commit for all three parts: `feat(frontend): establish Unicon design system`.

## FE-03 — Application Shell & Routing checkpoint

Implemented as one reviewable frontend change; no commit/push performed. FE-02 is technically accepted at `4ee865f`, without freezing provisional visual geometry. FE-04 has not started.

- Added pinned React Router 7.18.7, compatible with React 18.3.1/Node 22.19.0, declarative BrowserRouter/HashRouter composition. React/Vite/Node, API proxy and environment conventions are unchanged.
- One shared `AppRoutes` tree and shared `ApplicationLayout`, `MessagingLayout`, navigation links and discovery placeholders. No duplicated product UI/route map, feature directory, real-auth gate or adapter layer. Student/Guest are presentation variants only.
- Production uses fixed Guest presentation. Private route destinations render unavailable placeholders; neither query/storage nor demo state enables Student or loads protected content. No fake Session/token/cookie/account or auth simulation exists.
- Reserved `/profiles/:userId`, `/posts/:postId`, `/events/:eventId/history`, `/events/:eventId/edit`; no feature implementation or inferred resource/privacy semantics.
- Responsive desktop sidebar/content/discovery, tablet compact navigation/content and mobile header/bottom navigation/menu. Desktop 3/6/3/max-width 1440px and responsive layout dimensions are provisional, not measured Figma values. Messaging has separate list/detail frame without discovery, one pane at a time on mobile.
- Demo `demo.html` → `src/demo/main.tsx`, HashRouter with `/guest` and `/student` prefixes, visible banner, independent `dist-demo`. Static presentation placeholders suffice: no mock adapter was created. UI Preview remains a separate dev-only entry.
- `vite.demo.config.ts` is included in tooling typecheck. Frontend-local `.gitignore`, ESLint and Prettier exclude `dist-demo`. Production build rejects any reachable `src/demo`/`src/dev` modules; negative real-build tests exercise both entries.
- Route title/focus/scroll handling, active links, Back/Forward, skip link, mobile menu close on navigation and dynamic bottom padding for enlarged navigation/safe-area.

Local checks: clean install, lint, format check, typecheck, 24 tests, production build, demo build and `git diff --check` pass. Built demo was served directly by Vite preview from `dist-demo` on localhost, with nine Guest/Student/Messages scenarios at 375/768/1440px. Direct links/reload, active state, history, focus, menu Escape/navigation close, Messages list/detail, 200% text and no API/source requests pass. Production preview confirms deep-link fallback and fixed Guest behavior. See [review evidence](review/fe03/README.md).

Implementation files: `src/app/`, `src/layouts/`, `src/components/navigation/`, `src/components/layout/`, minimal `src/pages/`, separate `src/demo/`, demo HTML/config and frontend-local tests/docs. Exact routes, build commands and responsibilities are documented in [README](README.md). Existing FE-02 palette/font/contrast limitations are preserved. Backend, root CI and design originals remain unchanged; academic and production acceptance gates remain open.

Suggested owner commit: `feat(frontend): establish application shell and isolated demo routing`.

### FE-03 skip-link review correction

Owner approved the FE-03 architecture at `218a527` and requested a scoped HashRouter skip-link fix. `ApplicationLayout` retains a native accessible anchor, prevents its default fragment navigation, then focuses the existing main ref and scrolls it into view. Neither composition changes URL/hash/history on activation; no other routing/layout architecture changed.

Added three BrowserRouter/HashRouter Guest/Student keyboard regressions. Local lint, format check, typecheck, 27/27 tests, both builds and `git diff --check` pass. Built-demo Chromium review checks Enter activation, actual scroll/focus and unchanged URL/history/variant in all nine existing scenarios; production also preserves its query string. Updated JSON evidence records these checks; existing screenshots are unchanged. FE-04 has not started; no commit/push performed. Suggested commit: `fix(frontend): preserve hash routes when skipping to content`.

## FE-04 — Authentication & Onboarding checkpoint

FE-03 is fully owner-accepted at `46e6dc4`, including the HashRouter-safe skip link. FE-04 is implemented as one reviewable change, pending owner review; no commit/push performed.

- Shared email/OTP/profile forms, one small controller, standalone AuthPage layout and native guest modal. References: `design/auth/` and `design/guest/`; Inter/palette/primary 60px and 24px radius retained. Additional geometry is provisional in auth CSS.
- OTP six-digit string/paste/keyboard navigation, leading zeroes, absolute expiry/resend deadlines and separate lock/rate-limit states. Demo preserves code/expiry/attempts on resend, challenge single-use, active request reuse and post-proof account neutrality.
- Mandatory first name, optional last name/avatar, established read-only identity; incomplete demo onboarding resumes. File preview has separate form/session URL ownership and no upload. Provisional avatar limits are not a P6 contract.
- Only `src/demo/` implements synthetic identities, scenario/time controls and auth adapter. No fake JWT/cookie/browser credentials, network/email or production fallback. Production clearly marks auth unavailable and allows guest continuation.
- Modal success replaces `/guest` with `/student`, preserving remaining URL/router state and mounted underlying page; page success goes to Student Feed. No protected-action replay. Synchronous pending fence and stale-response generation protect resets/close; adapter reset invalidates pending demo work.
- No dependencies or root CI changes. Real auth/session restoration, P6 completion/avatar upload and accepted production API integration remain FE-10. Current OpenAPI annotations are not evidence of activated/accepted endpoints.

Verification: frontend lint/format/typecheck, 41 tests, production/demo builds and `git diff --check`; built-browser review for 375/768/1440px page/modal flows, keyboard/focus, prefix/query/history/DOM retention, avatar lifetime and production isolation. See [FE-04 evidence](review/fe04/README.md). No backend/database checks or production readiness are implied. Academic/production gates remain unchanged; FE-05 is not started.

Suggested commit: `feat(frontend): add authentication and onboarding presentation`.

### FE-04 visual review — bottom demo drawer

Owner requested moving demo chrome below the product canvas, then confirmed a floating overlay. The 44px Demo control reserves no layout space. A subsequent owner review supersedes the earlier demo-only compact auth adaptation: all product geometry, responsive rules and document scrolling now match the shared production interface. Demo CSS styles review controls only. Overflow follows the shared page layout rather than a demo-specific no-scroll requirement. Earlier browser evidence describes the previous adaptation and does not verify this correction.

### FE-04 visual review — shared desktop viewport fitting

Owner authorized fitting Welcome, OTP and Setup into the desktop viewport, starting at 1366×768. Shared auth styles now use height-responsive whitespace and a bounded illustration; desktop Setup places the photo alongside name fields with identity/actions below. Approved desktop title/logo/button/page/footer dimensions remain unchanged. Mobile and modal Setup retain a single column, and normal scrolling remains available for enlarged text, errors and insufficient height. Demo-specific product styles remain prohibited; production auth availability and integration scope are unchanged.

Verification: frontend lint/format/typecheck, 45 tests and both builds pass; Chromium confirms no desktop scroll for all three steps at 1366×768, 1440×900 and 1440×1000, with mobile/200% text overflow reachable. Existing page/modal browser scenarios pass. Screenshots and measurements are in [FE-04 review](review/fe04/README.md#shared-desktop-viewport-fitting). No commit/push performed. Suggested commit: `fix(frontend): fit auth pages to desktop viewport`.

### FE-04 visual review — reduced auth typography

Owner requested a 48px desktop title with Welcome “next” still on its own line. Shared auth tokens now use 48px desktop titles, 20px Welcome labels/guest continuation, 24px email/primary action text and 16px footer links. Existing tablet/mobile/modal heading sizes and standard OTP/Setup body copy remain; control geometry, colors, weights and viewport-fitting rules are retained. Earlier screenshots and measurements remain historical.

Verification: lint, format check, typechecking and both builds pass. Chromium verifies the exact Welcome text sizes and two-line desktop heading, desktop viewport fitting for all three steps at 1366×768/1440×900/1440×1000, mobile/tablet flow completion, reachable 200% text overflow, and updated dev/production Welcome. Diagnostics are in `/private/tmp/unicon-auth-type-results.json`; earlier committed screenshots/measurements retain their original 56px-title evidence. Component tests were not rerun for this token-only CSS change. Suggested commit: `style(frontend): refine auth typography scale`.

### FE-04 visual review — compact Welcome

Owner requested Welcome label 16px, email/action 21px, guest continuation 18px and footer 14px, with smaller gaps and controls. Welcome form now caps at 560px with a 600px heading area; its email field is 48px minimum and action is 52px minimum with 20px radius. Form/field gaps are 12px/4px, heading gap 12–24px and guest top margin 8px. Desktop title stays 48px and “next” remains the second line. These Welcome-local overrides supersede its previous 60px action geometry; OTP/Setup and shared UI defaults are unchanged. Production and demo reuse the same styles.

Verification: lint, formatting, strict typecheck and both builds pass. Chromium confirms the exact requested text sizes, normal two-line Welcome title, 52px Welcome action, desktop fitting across all three auth steps at 1366×768/1440×900/1440×1000, mobile/tablet flow completion and no horizontal overflow at 200% text. Welcome permits natural first-phrase wrapping under enlarged text while “next” remains a separate block. Diagnostic results are in `/private/tmp/unicon-auth-compact-results.json`; component tests were not rerun for the CSS-only change. Suggested commit: `style(frontend): compact welcome form and typography`.

### FE-04 visual review — shared sign-in frame

Owner approved reusing Welcome geometry for OTP, then clarified that the approved Welcome position relative to the illustration must remain unchanged. AuthFlow exposes a narrow presentation-step notification; AuthPage measures the Welcome section and retains its reference height during desktop OTP only when real OTP content fits before the footer. Content extends downward from the same title origin, with normal-flow fallback for insufficient space. No larger fixed/minimum stage is introduced. Shared sign-in CSS owns form/button dimensions and gaps; OTP has its own cells and a wrapping secondary-action row. Welcome title remains left-aligned; subsequent visual review centers OTP title text over its form. Setup and modal remain natural-layout presentations. No authentication policy, network or production/demo boundary changes.

Verification: lint/format/typecheck, 45 tests and both builds pass. Built Chromium page/modal scenarios pass at 375/768/1440px; targeted checks confirm unchanged Welcome geometry, matching desktop title origins and unchanged illustration at 1366×768/1440×900/1440×1000, footer clearance, errors and 200% text fallback. Evidence details are in [FE-04 review](review/fe04/README.md#shared-sign-in-title-anchor). No commit/push performed. Suggested commit: `fix(frontend): share sign-in layout and preserve title anchor`.

### FE-04 visual review — OTP cleanup

Owner requested centered OTP title text, removal of the visible “Code expires in” countdown and no “Continue as a guest” link on verification. OTP title/description now center over the shared form width, with its vertical Welcome anchor retained. Expiration checks/expired feedback and resend cooldown remain; Welcome/Setup guest links are retained. The browser review checks absence of the removed presentation and uses the actual form bottom for footer clearance.

Verification: lint/format/typecheck, 45 tests, both builds and built-browser page/modal flows pass. Review assertions verify removed countdown/guest link, preserved title height and expiration/lock/resend behavior. ResizeObserver also watches actual flow content so enlarged text can release the anchor even when the section itself retains its reference height. No commit/push performed. Suggested commit: `fix(frontend): refine shared OTP presentation`.

OTP subtitle review sets prompt and email to 21px with 31.5px line-height in the shared page/modal presentation; existing weights and centered alignment remain. Suggested commit: `style(frontend): enlarge OTP subtitle`.

OTP secondary-action review sets Resend and Change email to the same 18px typography size as Continue as a guest, retaining existing button weights/targets and shared sizing tokens.

OTP cell review changes stretched landscape cells to a centered portrait row: 48×60px desktop, 44×52px mobile, 12px radius, 12px/8px gaps. Columns shrink when the viewport cannot fit those maxima. The shared page/modal input component, typography, keyboard/paste and expiry behavior remain unchanged. Suggested commit: `style(frontend): compact OTP code inputs`.

OTP spacing/type review increases gaps to 28px desktop / 16px mobile and digit weight to Semibold 600, retaining portrait cells and responsive shrinkage. Suggested commit: `style(frontend): refine OTP input spacing and weight`.

OTP secondary-button review uses Medium 500 for Resend/Change email in page and modal. Verify retains shared Continue primary-button Semibold 600; sizes and Semibold code digits remain. Suggested commit: `style(frontend): use medium OTP button labels`.

OTP width clarification increases actual cell width to 56px desktop / up to 48px mobile, keeping 60px/52px heights. Desktop gap remains 28px; mobile gap is 8px to accommodate larger controls. Suggested commit: `style(frontend): widen OTP code cells`.

OTP focus review colors the existing border Primary on focus and removes the external rectangle; invalid blur returns to Error with existing aria-invalid/messages. Preserve the owner's manual desktop 52px cell width / 14px gap. Suggested commit: `style(frontend): match OTP border focus to input fields`.

### FE-04 visual review — compact shared form frame

Owner authorized a frame matching illustration height, with header/fields/controls zones, then refined the composition to avoid large distributed gaps. Welcome/OTP fields now stay at the icon center; header and controls sit 32px above/below rather than being pinned to frame edges. OTP Resend/Change email are a column. Onboarding spans the branding/illustration rows and can expand upward to logo level. Mobile/modal retain natural flow.

AuthPage replaces the previous Welcome-height anchor with illustration-only observation. Shared form sections and CSS subgrid preserve real form submission and reuse layout across Email/OTP/Setup. Guest continuation moves into Email/Setup controls, remaining absent from OTP. Owner cell sizes and authentication behavior are preserved. Browser review now checks stable field center and stacked actions rather than fixed title position. Earlier screenshots/anchor geometry are historical.

Verification: lint/format/typecheck, 45 tests and both builds pass. Targeted Chromium checks confirm 24px desktop gaps, centered fields, icon-height minimum frame, expanded onboarding, no overlaps at 200% text and safe 320px mobile flow. No backend/dependency/demo-adapter changes. Suggested commit: `refactor(frontend): compose compact shared auth form frames`.

Owner subsequently adjusted the desktop composition gap from 24px to 32px (`--space-8`); the earlier measured 24px browser evidence predates this spacing adjustment.
