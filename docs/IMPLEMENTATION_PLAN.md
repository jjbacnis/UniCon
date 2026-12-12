# UniCon implementation plan

Status: proposed sequence, December 12, 2026. This session authorizes documentation only. Phase scopes are plans, not authorization to implement every phase or automatic dependency installation, Git actions or deployment. Each coding session starts with owner-selected bounded scope and ends with review, appropriate checks and a proposed commit message.

References: [Product](PRODUCT_SPEC.md), [Architecture decisions](ARCHITECTURE.md), [academic matrix](ACADEMIC_REQUIREMENTS.md), [AGENTS](../AGENTS.md). G1-G7/T1-T3 refer to the matrix. P0 highest priority; P1 product core; P2 secondary. No deadline/capacity was supplied, so phase IDs express dependencies, not promised dates.

## Delivery strategy and gates

The academic vertical slice must ship before social breadth. Introduce frontend foundations early, then build both sides of each Event journey together. Do not complete all backend modules before starting frontend. Preserve runnable apps at each phase and keep old UI available until the replacement handles its critical journeys. No giant backend or frontend rewrite commit.

```mermaid
flowchart TD
  P0[P0 Documentation and decisions] --> P1[P1 TS backend parity]
  P1 --> P2[P2 Config and DB safety]
  P2 --> P3[P3 Validation policies tests CI]
  P3 --> P4[P4 Frontend TS and guest foundation]
  P4 --> P5[P5 Event and audit backend]
  P5 --> P6[P6 Integrated academic GUI gate]
  P6 --> P7[P7 Participation and optional check-in]
  P6 --> P8[P8 OTP onboarding and profiles]
  P8 --> P9[P9 Follow blocking privacy]
  P9 --> P10[P10 Posts walls feed]
  P10 --> P11[P11 Messaging notifications if time]
  P7 --> P12[P12 Responsive integration and audit]
  P10 --> P12
  P11 --> P12
  P12 --> P13[P13 Cloud release]
  P13 --> P14[P14 Submission verification]
```

P8 OTP can begin sooner after P3/P4 if approvals are ready, but must not delay P6. P7 and P8 need not run in parallel; choose by time and owner priorities. Dependency arrows describe implementation readiness, not permission to spawn agents.

Three release gates:

1. **Academic slice (P6):** current or approved new JWT auth, editable profile basics, owned Event creation/edit/status, public list/details, dashboard/management/status badges and full authenticated history GUI; both apps and MongoDB persistence work end-to-end in development/test.
2. **Product core (P10):** institutional OTP if approved, minimal onboarding, privacy-aware profile, follow/block, unified publications/feed, capacity-safe Event participation and basic regular posts. Scope can be reduced to gate 1 if academic stability is at risk.
3. **Release (P14):** responsive framework demonstrated, both apps deploy/run, all academic evidence and archives/links ready. Secondary features never block this gate.

## P0 - Foundation and documentation

- Objective / priority: establish trustworthy requirements and decisions; P0.
- Scope: inspect PDFs/design/code/Git, create the eight requested Markdown documents, separate present/proposed behavior and record security/academic gaps. Out of scope: application/config/dependency/data changes and runtime operations.
- Dependencies: current repository and owner brief.
- Expected changes: root/application READMEs, AGENTS, four docs only.
- Acceptance: source traceability, exact scripts/endpoints, reviewed alternatives, explicit unknowns, no non-document changes introduced.
- Verification: link/consistency check, Git diff/status and baseline hashes; no DB or email.
- Risks: treating designs/proposals as approval, real-looking mock data, unknown student IDs/deadline.
- Academic: all categories mapped; does not itself complete missing application features.
- Review outcome needed: instructor questions, actual deadline, selected next scope. Suggested commit: `docs: establish Part 2 product architecture and delivery plan` (owner commits).

## P1 - Backend TypeScript parity in small slices

- Objective / priority: typed build foundation without behavior changes; P0.
- Scope: after runtime/module approval add TS/compiler/dev tooling, explicit app/startup types; convert bounded source slices preserving current endpoints, schemas and auth. Out of scope: OTP, model redesign, status changes and frontend rewrite.
- Dependencies: P0; runtime/CommonJS-versus-ESM decision; real developer IDs and external-code guidance where required.
- Expected changes: approved compiler/scripts/development dependencies and lockfile, converted backend files, documentation; temporary JS interoperability only as needed.
- Acceptance: current API parity, startup guard/app import separation, strict checking, production JS output runs; no hidden casts or accidental DB import connections.
- Tests: inspect first, run three existing DB-free tests, add meaningful startup/module parity test if necessary, backend build/typecheck, frontend build and owner-authorized safe startup smoke of both apps.
- Risks: require.main semantics, output paths, Mongoose typing, incompatible imports/engines; avoid changing runtime/module/API simultaneously.
- Academic: G7, T1-T2, hard run gate.
- Sessions/commits: 1A TS build/app/server boundary; 1B models; 1C controllers/router/tests. Each limited conversion preserves parity. Example: `refactor(backend): add TypeScript startup foundation`.

## P2 - Central configuration and database safety

- Objective / priority: fail closed before connecting to wrong environment; P0.
- Scope: Zod environment config; NODE_ENV mapping; MONGODB_URI/name split; explicit dbName; startup redaction, readiness and bounded shutdown. Out of scope: schema/data migration and new business features.
- Dependencies: P1; owner agrees environment transition and safe local test setup.
- Expected changes: config/database modules, examples/docs, tests; intentional ATLASDB replacement with clear migration instructions. No real secrets committed.
- Acceptance: dev/test cannot target `unicon`; URI path/name mismatch rejected; invalid config fails before connection; services use typed config; no sensitive logging. Distinct secrets provisioned by environment, not falsely claimed detectable by one parser.
- Tests: pure table-driven config/URI cases, startup connector mock proving no connection on invalid config; safe authorized development smoke only after guards pass. Frontend still builds.
- Risks: authSource versus target database, URI encoding, developer env transition and old secret fallback; never inspect/print credentials.
- Academic: G7, T1, T3.
- Sessions/commits: 2A config parser/guards; 2B connector/lifecycle/examples. `feat(backend): validate environment and database targets`.

## P3 - Request boundaries, authorization baseline and verification infrastructure

- Objective / priority: secure and test current functionality before broad domain changes; P0.
- Scope: module boundary extraction one feature at a time, Zod request validation, explicit editable fields, current account checks, safe errors/logs; isolated integration runner, lint/format and CI. Out of scope: full social policy engine, new publication schema and auth replacement.
- Dependencies: P2; test database/container permission and tooling decisions.
- Expected changes: services/policies/middleware, request schemas, tests; npm scripts, ESLint/Prettier and GitHub Actions in separate reviewed sessions.
- Acceptance: owner IDs immutable; invalid body/params/query receive controlled errors; missing Event 404 regression fixed; inactive users denied; unit suites cannot connect implicitly; integration target guards pass before any write.
- Tests: validation/authorization/API error regressions; safe replica-set DB for unique indexes and persistence; both builds. CI uses npm ci, typecheck/lint/format/tests/builds, fake email and explicit isolated DB config.
- Risks: behavior fixes mixed with refactors, default .env loaded by test imports, formatter-wide churn, suspended-account decisions.
- Academic: G1, G4-G7, T1-T3.
- Sessions/commits: 3A extraction with parity; 3B input/errors/security fixes; 3C isolated test infrastructure; 3D lint/Prettier/CI. `fix(backend): enforce Event ownership and request boundaries`; `ci: verify both applications with isolated tests`.

## P4 - Frontend TypeScript, routing and public boundary

- Objective / priority: start real frontend early and expose safe public Events; P0.
- Scope: TS/Vite foundation, approved routing/responsive framework, shared shells/UI tokens, typed fetch/auth state, initial PublicEventDTO endpoint and guest list. Out of scope: full Figma rewrite, complex recommendations and OTP delivery.
- Dependencies: P3; review framework/router/query choices and publication visibility meaning.
- Expected changes: src/app/layouts/styles/assets structure moved in small commits, current screen still usable, separate public DTO mapper/query and tests. Copy approved brand assets without moving originals.
- Acceptance: current auth still works, both builds pass, guest page opens without login and shows no author identity; denied actions prompt shared auth entry, server rejects bypass.
- Tests: recursive DTO allowlist including injected future sensitive fields; guest negative API cases; route/loading/error/empty accessibility checks. Cross-app safe smoke.
- Risks: old frontend expects _id/createdBy, proxy versus production URL, TS transpile mistaken for typecheck, visual framework overrides.
- Academic: G3, G6-G7, T1-T2.
- Sessions/commits: 4A TS/router skeleton; 4B framework/shell/components; 4C public endpoint and guest Event list. `feat(frontend): add typed public Event browsing foundation`.

## P5 - Event publication foundation and atomic audit

- Objective / priority: complete academic Event lifecycle backend; P0.
- Scope: approved publication storage alternative, Event subtype commands, text location/start/end/status, cancellation, owner-only edit, durable audit actor snapshot/descriptions and authorized history API. Out of scope: regular Post interactions, recommendation ranking and social graph.
- Dependencies: P3-P4, owner approval of storage/status/history audience; any legacy data migration/backfill separately reviewed before DB operations.
- Expected changes: publication/Event/history modules and validated contracts; preserve existing IDs where feasible; compatibility adapter or explicit cutover to current UI; no user Event delete route. Update client in same bounded contract stage.
- Acceptance: every Event mutation and audit atomically commit; users/admin cannot edit others or delete Event; status/end time valid; history persists across cancellation/archive. Event remains clearly demonstrated primary entity.
- Tests: lifecycle boundaries, ownership, no-delete, DTOs and history actor/diff; isolated DB transaction rollback and retry cases; both builds/startup.
- Risks: old required coordinates/status semantics, accidental generic deletion of Event, audit gaps, background state transitions, existing records. Never silently drop old collections/data.
- Academic: G2, G4-G5, G7.
- Sessions/commits: 5A reviewed model/compatibility contract; 5B create/edit+audit; 5C cancel/lifecycle/history. `feat(events): preserve lifecycle changes with atomic history`.

## P6 - Integrated academic vertical slice GUI

- Objective / priority: achieve end-to-end academic gate before social expansion; P0.
- Scope: auth/profile basics, Event create/edit, guest details/list, authenticated dashboard/management/statuses, cancellation and history GUI. Out of scope: social discovery/messaging and advanced profile content.
- Dependencies: P4-P5; current password auth may remain if OTP pending.
- Expected changes: shared forms/cards, actual routes and relevant API integration; replace enough old map UI for event journeys, retain only useful fallback until parity.
- Acceptance: synthetic user logs in, edits profile, creates Event, guest views redacted record, owner edits/cancels and authorized authenticated viewer reads full audit; unauthorized viewer denied. Refresh/reload confirms persistence. Both applications run.
- Tests: few browser E2E journeys with isolated DB, API negative access tests, keyboard/forms/status labels, responsive shell checks and both builds. No production test data.
- Risks: frontend delayed behind backend, history authorization ambiguous, status colors mistaken for complete GUI.
- Academic: G1-G7; T1-T2; hard run gate.
- Sessions/commits: 6A Event forms/details; 6B dashboard/management; 6C profile basics/history GUI and E2E. `feat(frontend): complete Event management and audit journey`.

## P7 - Participation and optional attendance

- Objective / priority: reliable Event join/leave; P1, optional check-in P2.
- Scope: unique participation, capacity-safe transaction/count/audit, Hosted/Joined lists, optional selected check-in method and participant management. Out of scope: QR infrastructure unless separately approved.
- Dependencies: P5-P6; host membership/join windows/capacity/status rules and check-in decision.
- Expected changes: participant module/model/indexes, transaction operations, card/management controls and audit entries.
- Acceptance: duplicate joins prevented, concurrent requests never exceed limit, leave/count/history consistent; guest receives totals only. Check-in only if enabled and permitted.
- Tests: race/load-at-small-scale integration cases, duplicate/retry/leave/rejoin boundaries, blocked or unauthorized access and audit rollback; UI action states.
- Risks: count drift, retries causing repeated notifications, host removal/capacity reduction semantics.
- Academic: G2, G4-G5, G7.
- Sessions/commits: 7A join/leave; 7B Hosted/Joined GUI; 7C optional attendance. `feat(events): enforce atomic capacity-safe participation`.

## P8 - Institutions, approved OTP, onboarding and profile foundation

- Objective / priority: establish preferred student account experience; P1, G1 profile remains P0.
- Scope: curated domains/institutions; code request/verify, rate limits, fake/real provider adapter, scoped onboarding, selected JWT refresh/logout; shared AuthPage/AuthModal and minimal first-name onboarding; optional profile fields/edit/privacy. Out of scope: deleting old password flow before reviewed cutover, mandatory extended profile wizard, unapproved provider sends.
- Dependencies: P2-P4; instructor passwordless/external-code clarification, verified domain list, session topology and provider approval. Can follow P6 to protect academic delivery.
- Expected changes: auth/institution/session modules, indexes/TTL, provider config/examples, frontend state machine and restricted routes. Profile changes delivered separately; optional image provider/cropper later if time permits.
- Acceptance: account-neutral request; OTP one-use/expiry/resend/attempt limits atomic; only verified supported email assigns institution; incomplete onboarding denied full API; existing unfinished account resumes; successful modal auth updates feed without reload; logout revokes as designed.
- Tests: complete auth negative matrix, concurrent verification/resend and refresh/revoke DB cases; fake delivery/failure; OTP keyboard/paste; onboarding bypass attempts; both-app E2E/builds. Real provider smoke only when explicitly authorized.
- Risks: deliverability, resend race, school domains, browser cookies, account migration, unknown external-code permission.
- Academic: G1, G4, G6-G7, T1-T2.
- Sessions/commits: 8A institutions; 8B challenges/fake email; 8C approved session transport; 8D shared auth forms; 8E onboarding/cutover; 8F profile/privacy; 8G optional image/cropper. Each independently reviewable. `feat(auth): verify institutional email with single-use challenges`.

## P9 - Social graph, blocking and centralized privacy

- Objective / priority: enforce relationship-based access before friends-only content/walls; P1.
- Scope: follow/unfollow/back, derived friends, lists, blocks and settings; common access facts/query predicates/field filtering. Out of scope: ML suggestions and unresolved retention changes.
- Dependencies: P8 users/profile and reviewed block/private-header semantics; can use current verified-equivalent test identities during service development.
- Expected changes: follow/block indexes/services/policies, profile relationship UI and settings.
- Acceptance: self/duplicate follow forbidden; mutual friendship accurate; blockers excluded in reads/writes/search/counts/recommendations; fields hidden per policy; unblock does not restore data contrary to chosen rules.
- Tests: policy matrix for stranger/follower/friend/self/blocked; DB uniqueness; Event/publication history audience regressions; field visibility and direct endpoint bypass.
- Risks: asymmetric blocking, cache invalidation, old participation/messages and audit preservation.
- Academic: strengthens G1, G4, G7; not a substitute for mandatory Event work.
- Sessions/commits: 9A edges; 9B blocking; 9C field/wall privacy integration. `feat(social): apply friendship and blocking access rules`.

## P10 - Posts, walls and unified feed/discovery

- Objective / priority: deliver recognizable social product after event stability; P1 basic posts/feed, interactions P2.
- Scope: own regular Post create/edit/delete, public/auth cards and DTOs, access-aware cursor feeds/tabs, copied links; friend walls/archive and likes/comments/replies in later optional sessions; simple accessible Event suggestions/tags/user recommendations.
- Dependencies: P5 storage, P6 UI, P9 privacy/social; publication Everyone/public semantics approved.
- Expected changes: Post/interaction modules and indexes, shared composer/cards, wall/Hosted/Joined/owner Archive routes, query invalidation; remove MapLibre dependency/code only when final map removal approved and replacements work.
- Acceptance: one feed combines Event/Post consistently; all filters apply before pagination; no private data via counts/cursors; Post author edits, wall owner only removes placement as agreed; Event deletion remains impossible; secondary actions omitted clearly if deferred.
- Tests: stable pagination/ties, cross-type filters, public allowlists, wall owner/author/friend matrix; comments/replies authorization if added; archive retention and blocked cache regression.
- Risks: overlarge interaction scope, visibility mismatch, counter drift, copy/share access widening.
- Academic: G3-G4, G6-G7; Event still primary evidence.
- Sessions/commits: 10A basic Post; 10B feed/tabs; 10C wall/archive; 10D likes/comments/replies if approved; 10E simple discovery; 10F map cleanup. `feat(feed): combine access-filtered Posts and Events`.

## P11 - Messaging and notifications (secondary gate)

- Objective / priority: social communication if academic schedule permits; P2.
- Scope: direct text persistence, unique pair, list/search, cursor messages/read/unread, per-user pin/mute; polling first or approved Socket.IO; notification list/filter/read-all/link behavior; settings preferences. Out of scope: groups/voice/video/media, broker/Redis, advanced grouping/reminders.
- Dependencies: P8-P10 and approved non-friend/block/presence/retention rules; realistic time remaining.
- Expected changes: conversation/message/notification models/services and dedicated messaging layout; post-commit delivery adapter, reconnect and session checks if real-time added.
- Acceptance: only participants read/send; deduped sends, accurate read position; blocked traffic denied; presence honors privacy; pin/mute private to user; notifications respect visibility and no message duplication.
- Tests: pair uniqueness, send retries/read counters, membership/block/session/socket tests; notification read-all cutoff and unavailable target; UI reconnect/failed send state. Both builds and safe E2E.
- Risks: scope explosion, unauthorized rooms, lost broadcasts, counter races, sleep/restart behavior. Defer entire phase if mandatory gaps remain.
- Academic: G4, G6-G7 support; not intrinsically required by PDFs.
- Sessions/commits: 11A REST messages/layout; 11B unread/pin/mute; 11C optional real-time/presence; 11D persisted notifications; 11E notification/settings GUI. `feat(messages): persist authorized direct conversations`.

## P12 - Responsive completion, integration and documentation audit

- Objective / priority: eliminate release-blocking gaps; P0.
- Scope: narrow/tablet/desktop layouts, keyboard/contrast/focus/loading/errors/empty states; end-to-end negative security/guest tests; required source headers/attribution; About/Contact and accurate draft legal pages/settings links. Out of scope: invented legal retention policy and new feature breadth.
- Dependencies: P6 minimum, selected P7-P11 scope; actual team IDs and final policy decisions.
- Expected changes: responsive CSS/components, tests and current docs, missing internal comments; final remove-only-if-safe unused dependencies with rationale.
- Acceptance: academic matrix evidence complete locally, no guest identity leaks; both apps runnable from clean setup; no missing required GUI; chosen framework demonstrably used; all developers understand reviewed code.
- Tests: both typechecks/lint/format/tests/builds, isolated persistence/race suites, key browser journeys on multiple viewports; inspect runtime errors and redacted logs.
- Risks: delaying responsive work too late, privacy regression from UI shortcuts, docs drifting from code. Basic responsive checks already required in earlier phases.
- Academic: all categories, especially G5-G7/T1-T2 and run gate.
- Sessions/commits: 12A responsive/a11y; 12B security/E2E; 12C comments/docs/source audit. `fix(frontend): complete responsive academic workflows`.

## P13 - Separate cloud deployment

- Objective / priority: verified live frontend/backend and online DB; P0.
- Scope: prepare reviewable deployment config/commands and production env checklist, then owner-authorized deployment via Git; HTTPS/CORS/cookies, public API URL, health/readiness and provider settings. Out of scope: automatic push/deploy or new repositories.
- Dependencies: P12, production credentials provisioned privately, chosen hosts/domain topology and academic monorepo clarification.
- Expected changes: documented service roots/build/start/static fallback/runtime settings; actual cloud configuration only after authorization.
- Acceptance: independent services work together; frontend refresh/deep links and API calls succeed; JWT/logout/email/image features work as shipped; no production test suite or destructive seed.
- Tests: staging first if available, build/start parity, read-only production health/public browser smoke; any production account/write test requires explicit owner approval. Verify live URLs and Git deployment evidence.
- Risks: cross-site cookies, Atlas network rules, cold starts, CORS typo, build-time API URL and provider delivery/storage permissions.
- Academic: T3 (20-mark category with explicit Git-deployment 10-mark subclause), T1 and run gate.
- Sessions/commits: 13A deployment preparation; 13B authorized deploy/verification. `docs: record verified frontend and backend deployment setup`.

## P14 - Final coursework verification and submission artifacts

- Objective / priority: evidence-based submission; P0.
- Scope: recheck every criterion, both live apps, Git stages, source documentation, separate archives and four links; record instructor approvals. Out of scope: last-minute speculative features or fabricated compliance.
- Dependencies: P13 and confirmed submission rules/deadline.
- Expected changes: final compliance/checklist/docs and frontend/backend ZIPs when separately authorized; exclude secrets and dependencies/caches appropriately.
- Acceptance: both apps run, every mandatory GUI demonstrated; source and deployment correspond to submitted revision; all unresolved academic approvals addressed; owner approves upload/submission.
- Tests: clean install/build/test in authorized safe environment, smoke both cloud apps, inspect ZIP contents and link access, final secret/reference-data audit without displaying personal values.
- Risks: stale archive, inaccessible links, accidentally included .env, not testing backend run gate. No automatic submission.
- Academic: all ten categories and Part 2 checklist.
- Sessions/commits: 14A final audit; 14B packaging and owner submission. `docs: finalize Part 2 verification and submission evidence`.

## Exact recommended next coding session

**Session 02A: Backend TypeScript startup/build foundation only**, after owner reviews Node/module choices and instructor external-code guidance.

1. Read AGENTS and relevant docs, capture status, confirm allowed scope and developer header IDs.
2. Keep current CommonJS runtime behavior; add approved TypeScript build/typecheck tooling and minimal temporary JS interoperability.
3. Convert only app construction and HTTP startup boundary (current config/express.js and server.js responsibilities); keep database/auth/Event schemas/controllers/routes in JS, imported without changing behavior. Avoid unrelated renames/moves.
4. Preserve exports/start guard, npm start/dev intent, default port, current ATLASDB contract, endpoints and existing error responses. Do not fix security/business behavior in this mechanical session; schedule P3/P5 fixes explicitly.
5. Run database-free tests/typecheck/backend build and frontend build; authorize safe development startup checks only within that coding session. Do not connect to production or run database-writing tests. If runtime pin is selected, compatibility validation is a distinct change/check.
6. Update READMEs for actual scripts, report diff/risks/check results. No branch change/commit/push/deploy.

Expected review surface: compiler/tooling/scripts/lockfile and the two startup/app files, plus matching documentation. No OTP, environment contract rename, models, social functions, map removal or complete backend conversion. Proposed commit: `refactor(backend): add TypeScript startup and build foundation`.

## Decisions to resolve without blocking documentation

Instructor: passwordless acceptability, AI/external-code treatment, monorepo links, actor-name interpretation. Owner: final MVP cut, deadline/capacity, Node/module format, publication storage/status, session deployment topology, public visibility/privacy/blocking defaults, supported domains and providers. Resolve each before its dependent phase; do not treat unanswered questions as consent.
