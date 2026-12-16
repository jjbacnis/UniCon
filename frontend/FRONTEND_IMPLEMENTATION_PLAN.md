# Unicon — Frontend Implementation Plan

Status: proposed for owner review. This document is a frontend workstream, not an independent product or API specification.

## 1. Goal and ownership

Build the Part 2 web interface from the approved designs while backend P5/P6 development continues. Start with foundations and reusable, interactive visual components; integrate real features only when their backend contracts are accepted. The frontend contributor owns frontend implementation, tests and UI documentation. The project owner reviews architecture, design deviations, dependencies and integration boundaries.

Read before starting:

- `../AGENTS.md` — repository conventions and security rules.
- `README.md` — current frontend, runtime, scripts and legacy behavior.
- `../docs/IMPLEMENTATION_PLAN.md` — canonical P7–P14 scope, dependencies and acceptance gates.
- `../docs/ARCHITECTURE.md` and `../docs/openapi.yaml` — approved architecture and API contracts (planned endpoints are not necessarily mounted).
- `../design/` — approved visual references and source assets.

The root implementation plan takes precedence over this document. If a design, API or requirement conflicts with it, ask the owner rather than inventing a new contract.

## 2. Technical direction

- Retain the current Node 22.19.0, npm 10.9.3 and React/Vite baseline during the initial migration. React and Vite upgrades require separate review.
- Use strict TypeScript for new application code. Migrate existing JavaScript/JSX incrementally with behavior parity.
- Approved targets: React Router, TanStack Query, Bootstrap grid/responsive utilities and custom UI. Select compatible versions when needed; explain optional libraries (icons, cropper, forms, test tools) before adding them. Do not introduce another UI framework or state manager without approval.
- Use semantic HTML, CSS custom properties, custom component styles and consistent feature folders. Avoid inline styling duplication, generic abstraction layers and unnecessary component variants.
- Keep frontend and backend separate npm applications; do not change backend, root CI or API contracts without owner coordination.
- English source code, documentation, comments and commit messages; follow the repository's existing source-header conventions.

## 3. Work sequence

| Step | Deliverable | Dependency | Status |
| --- | --- | --- | --- |
| FE-01 | TypeScript and quality foundation (P7/7A) | P4 accepted | Ready |
| FE-02 | Design tokens and reusable UI primitives (P7 foundation) | FE-01 | Next |
| FE-03 | Responsive application layout and routing foundation (P7/7B) | FE-02 | Next |
| FE-04 | Shared authentication and onboarding presentation (visual subset of P7/7D–7E) | FE-02 | Next |
| FE-05 | Real API/query/auth integration (P7/7C–7E) | Accepted P5/P6 and owner coordination | Blocked |
| FE-06 | Event and academic journey UI (P8/P9) | Accepted corresponding API contracts | Later |
| FE-07 | Social, feed, messages, notifications and settings (P10–P13) | Accepted feature contracts | Later |

FE-01–FE-04 are the initial assignment. Review each step before starting the next. FE-05 onward is a roadmap, not authorization to implement those features now. Completing presentation work does not mark P7 complete.

### FE-01 — TypeScript and quality foundation

- Inspect `main.jsx`, `App.jsx`, `api.js`, `styles.css`, `vite.config.js`, the package scripts and existing ESLint/Prettier configuration.
- Propose a small migration sequence; introduce TypeScript configuration, React types, strict type checking and TS-aware linting. Keep Vite behavior, current entry and existing API behavior intact. Move legacy code only in reviewable parity changes; no authentication redesign here.
- Add a `typecheck` script and expand format check/write lists consistently for new files. Propose a lightweight component-test setup with compatible versions. Do not weaken lint/type checks to pass.
- Document local commands and verify existing frontend build and behavior. Coordinate any CI changes separately with the owner.

Suggested commit: `chore(frontend): establish TypeScript and quality foundation`.

### FE-02 — Design tokens and UI primitives

Use `../design/assets/branding/`, `../design/assets/avatars/`, `../design/assets/backgrounds/` and approved screen PNGs. Copy needed runtime assets into frontend; do not change the design originals. Use approved Figma values if supplied; otherwise propose token values from the references for review rather than claiming exact measurements.

- Define colors, typography, spacing, radii, borders, shadows, responsive breakpoints and focus/disabled states in shared tokens.
- Start with Button (primary/secondary/text as needed), Input, form label/error/hint, Avatar and shared icons. Add Modal/Dialog, loading/empty/error states, Badge/Tag, tabs or card surfaces only as the first screens require them.
- Components accept typed props, use native semantics, support keyboard interaction and do not contain feature/API/business logic. Prefer composition over one oversized universal component.
- Provide development-only component previews or isolated component tests, clearly separated from the live app. Include hover/focus/disabled/loading/error states where relevant. No production mock route or authentication bypass.

Suggested commit: `feat(frontend): establish Unicon design tokens and UI primitives`.

### FE-03 — Responsive layout and routing foundation

- Use React Router and Bootstrap responsive utilities with custom styling after compatible versions are reviewed.
- Build reusable application shell, navigation/sidebar, content container and optional secondary column from `../design/feed/feed.png` and related screen references. Include narrow/mobile navigation, active item states, overflow handling and visible keyboard focus.
- Build reusable authenticated-looking and guest-looking layout variants as presentation only. Keep guest views free of private identity data; do not fake a logged-in actor or bypass real route guards.
- Preserve legacy entry and behavior until coordinated P7 cutover. Preview new layouts separately with synthetic fixtures; proposed production route names/guards must be reviewed before mounting.
- Check 375px, 768px and 1440px viewport widths as initial test sizes (adjust with owner feedback). No unintended horizontal page scrolling.

Suggested commit: `feat(frontend): prepare responsive application layouts`.

### FE-04 — Authentication and onboarding presentation

Implement these visual references in order:

| Screen | Reference | Reusable behavior |
| --- | --- | --- |
| Welcome / email entry | `../design/auth/01-welcome.png` | Email input, submit, disabled/loading, validation error, guest-entry callback |
| OTP verification | `../design/auth/02-verify.png` | Six-digit string including leading zero, keyboard/paste/backspace, resend countdown presentation, errors, change email |
| Account setup | `../design/auth/03-accountSetup.png` | Optional profile fields per approved P6 contract, avatar placeholder/selection UI, save/skip callbacks |
| Guest auth entry/modal | `../design/guest/02-join.png`, `03-verify.png`, `04-accountSetup.png` | Reuse the same forms inside a dialog; preserve underlying route in later integration |

- Shared typed EmailForm, OtpForm and AccountSetupForm serve both full-page AuthPage and AuthModal; do not duplicate validation/interaction implementations. Modal supports focus management, Escape and return focus.
- Use local form state and explicit props/callbacks for pending/error/success presentation. Preview with synthetic data only; no real email sending, credential creation, persistence, token storage, refresh calls or account authorization. Do not simulate login success as an actual authenticated application state.
- Countdown is a display component based on supplied server-style timestamps, not authority for OTP expiration or admission. Do not reset the code lifetime on resend. Leave real server error and Retry-After mapping to FE-05.
- Owner reviews each screen against the design; document intentional responsive deviations. Test empty, invalid, pending and error states, OTP keyboard/paste, accessible labels and dialog behavior.

Suggested commit: `feat(frontend): build shared authentication and onboarding presentation`.

### FE-05 — Real integration (later, coordinated P7)

Use accepted OpenAPI and P5/P6 contracts. Implement typed fetch/API boundaries, TanStack Query, auth bootstrap, memory-only Access JWT, browser-owned HttpOnly refresh cookie, approved refresh/logout coordination and cache cleanup. Shared forms become consumers of the same real auth state machine. Use server-supplied timestamps/error codes and strict browser header/cookie requirements. Do not store tokens or user credentials in localStorage/sessionStorage, expose refresh tokens to JS or invent compatibility routes. Complete onboarding and same-session full-scope transition through P6 APIs. Preserve route when opening an auth modal; do not automatically replay protected actions after sign-in. Remove legacy auth only at coordinated P7 integration. Verify reload, tabs, refresh conflicts, expiration, revoked session, logout and isolated fake-email E2E. This is not part of the initial assignment.

### FE-06 — Event and academic journey (later P8/P9)

Prioritize Event create/edit/cancel, detail, history, guest-safe listing and Hosted/Joined views over full social feed. Use `../design/feed/createEvent.png`, `../design/guest/01-feed.png` and relevant profile references. Events remain independent of Posts. Do not infer real form fields or permissions from screenshots if API contracts are not yet approved. Owner reviews supported visibility, history, participation and capacity states. Remove map/MapLibre only after an approved replacement and coordinated removal. The academic Event gate takes priority over optional features.

### FE-07 — Social product screens (later P10–P13)

Use `../design/profile/`, `../design/feed/`, `../design/messages/`, `../design/notifications/` for approved features. Reuse publication cards, profile elements, dialogs and the application shell. Social/privacy/block behavior, combined Feed, messaging, notifications and Session settings depend on their approved backend phases. No mock permission shortcuts in live UI. Secondary screens must not delay the academic gate. Detailed implementation is planned separately when their contracts are ready.

## 4. Proposed source organization

Adapt the existing files incrementally; do not create empty folders or a duplicate production app solely to match this tree.

```text
frontend/
  IMPLEMENTATION_PLAN.md
  src/
    app/          # composition and routing
    pages/        # route-level composition
    layouts/      # shared app/auth layouts
    features/
      auth/       # shared auth forms and later integration
      profile/    # later profile-specific UI
      events/     # later Event-specific UI
    components/
      ui/         # reusable feature-neutral primitives
    assets/       # runtime copies of approved assets
    styles/       # tokens, global styles
```

Test/preview fixtures live in a clearly isolated test or development-only location. No production fallback to mock data. Feature-specific components remain within their feature until a second genuine consumer justifies extraction.

## 5. Definition of done and review

For each step:

- Scope matches the approved plan; no unrelated backend, API, legacy removal or dependency churn.
- Frontend runs locally; `npm ci`, `npm run lint`, `npm run format:check`, `npm run build`, and newly introduced typecheck/component-test scripts pass. Run `git diff --check`. Do not claim CI, browser tests or accessibility certification without evidence.
- Screen work includes desktop/mobile screenshots or a short recording, relevant interactive states, keyboard tests and notes on intentional design differences.
- New components have typed props and only necessary reusable behavior. No secrets, real student data, network side effects or mock authentication in production.
- Update this plan with completed step, implementation notes, tests and remaining issues. Keep the main plan's integration gates authoritative.

## 6. Git collaboration

Start from the owner-approved latest `origin/chore/project-setup`; do not branch from Part 1 `main`.

```sh
git fetch origin
git switch -c feat/frontend-foundation origin/chore/project-setup
```

Use scoped commits and PRs targeting `chore/project-setup`, not `main`. Prefer a separate reviewable PR per completed step (or a clearly agreed small batch). Coordinate changes to shared files, dependency locks and CI before merging. Sync the feature branch with the backend workstream regularly using the team's agreed Git workflow; do not force-push shared branches. Never commit `.env`, credentials, real account data, build output or node_modules.

For review, provide the commit/PR, changed files, design screenshots, tests/checks with actual results, known limitations and the next proposed step. Owner approval is required before merging and before expanding the assignment. No automatic deployment.

## 7. First assignment

Read the references and propose the FE-01 implementation details (migration sequence, compiler/lint/test setup and exact dependency changes). Do not start coding other steps or alter backend/auth integration. After owner approval, implement FE-01, run checks and open a PR. Then plan FE-02.
