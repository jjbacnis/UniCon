# UniCon agent instructions

## Read and scope

Read this file, the relevant application README, and applicable sections of [Product](docs/PRODUCT_SPEC.md), [Academic requirements](docs/ACADEMIC_REQUIREMENTS.md), [Architecture](docs/ARCHITECTURE.md), and [Plan](docs/IMPLEMENTATION_PLAN.md) before work. Academic PDFs outrank product rules; explicit product rules outrank mockups. Proposals are not approved decisions.

Communicate with the owner in Russian. Repository documentation, source comments, identifiers and future agent instructions are English. Work in small, understandable, independently reviewable steps. Explain a plan before major changes; do not implement several large modules at once or add unapproved features. After each step explain what changed, why, how to verify it, and propose a clear commit message.

## Preserve the workspace

Inspect branch/status/diff first. Never overwrite owner changes or touch unrelated files. Preserve behavior during refactors unless explicitly authorized otherwise. Do not create/switch branches, commit, push or deploy without owner authorization; never do those automatically. Do not connect to databases, run destructive database operations or send real email unless the active task permits it. Never use production for testing. Do not disclose or commit secrets or real personal data.

## Current conventions and migration

Current backend is CommonJS with TypeScript app/server boundaries/database connector/models and remaining JavaScript controllers/routes; frontend is JavaScript/ES modules. Build via tsc into dist; npm test builds first, npm run dev rebuilds through nodemon, npm start needs an existing build. Temporary allowJs/checkJs false does not typecheck unmigrated JS. Separate npm packages/lockfiles, no root workspace. Use existing scripts until a scoped migration changes them. Do not present the remaining TypeScript migration, OTP or future modules as implemented. Email OTP is the selected product direction; instructor OTP approval is not a blocking dependency and no formal approval is claimed. Retain password authentication until the planned migration/cutover stage.

Approved target: feature modules, thin controllers/services, TypeScript in both apps, Zod environment/request validation, centralized errors, reusable policies, explicit DTOs, separate public/authenticated APIs, React Router, TanStack Query, Bootstrap grid/utilities with custom UI, ESLint/Prettier/CI, and separate deployments. During migration use strict types, descriptive camelCase variables/functions, PascalCase React components/types, explicit request/DTO types and consistent feature file names. Avoid unbounded `any`, unchecked casts, unrelated formatting, and mixing TypeScript migration with ESM conversion, feature-folder refactoring, business changes or API changes. Preserve CommonJS runtime behavior initially; strict TS with temporary JS interoperability. Node 24 LTS is the preferred later baseline; validate compatibility separately, retaining the existing runtime for initial migration.

## Responsibilities and security

Keep startup/database connection separate from app construction. Controllers translate HTTP; services enforce operations; schemas validate inputs; reusable policies enforce ownership/privacy; DTO mappers shape output. No automatic repository layer, DI container or interfaces per service. Avoid circular module imports and unnecessary abstractions/dependencies; explain each new dependency and keep lockfiles intentional.

Business logic must use validated configuration after the config migration, never scattered process.env. Enforce environment/database mapping, URI consistency, distinct secrets, safe CORS, and redacted logging. Test database setup must fail closed before connecting to an unsafe database.

Validate request body/query/params; use field allowlists and immutable ownership. Never replace backend authorization with UI checks. Revalidate account/session state as required; incomplete onboarding must not grant full permissions. Public DTOs must use explicit allowlists, never full documents or subtraction-based filtering. Never expose author identities, institutional data, participant lists, comments or history to guests. Centralize reusable privacy/blocking checks and apply them to reads, writes and real-time delivery.

Posts and Events have independent collections and identities; Post may reference Event through optional eventId. Event is the single source of event details and the primary academic entity, and can exist outside Feed/Wall. Feed only composes eligible read models; it does not own Post/Event commands. Participants/history reference Event directly; deleting a linked Post never deletes Event/participants/history. Shared interactions may use targetType + targetId; whether linked Post/Event interactions are independent or shared is unresolved. Users may edit only their own records; no user (including admin) physical Event deletion. Preserve audit history, actor representation, timestamps and change descriptions. Archives must not destroy Events/history. Do not remove mandatory coursework behavior for a rewrite.

Selected session direction: short-lived access JWT in frontend memory, rotating refresh credential in Secure HttpOnly cookie, hashed credentials/server sessions in MongoDB, revocation/logout/reuse detection and current session/account checks. Restore sessions after reload via refresh, without another OTP. Lifetimes, devices/concurrency, cookies/topology/CORS/CSRF and rotation failure handling require review before implementation.

New auth/User foundation precedes new Event business logic (P5-P6 before P8); frontend foundations/auth UI start in P7 before full backend completion. Add tests with each feature and responsive behavior from frontend foundation. Reject/defer friends-only operations until actual privacy policies exist; never use permissive placeholders.

## Verification and documentation

Run checks appropriate to authorized changes; never claim unrun tests/builds passed. Regularly verify both app builds/startup during coding milestones: Part 2 gives zero if either app cannot run. Distinguish database-free unit/schema tests from guarded isolated database integration tests. Use fake email and synthetic fixtures. Add meaningful tests for changed security, access rules and invariants; avoid tests that only mirror implementation.

Keep README/contracts/plan accurate after changes. Academic headers on created/modified HTML/CSS/JS files need all developers' Student IDs, application name and brief description; apply equivalent discipline to TS/TSX pending instructor clarification. Known header identity supplied by the owner: `301468504 - Vadim Iskakov`. Use it in headers of files created/modified during coding sessions for now; other developers' identities remain unprovided. Do not invent them or claim this is the complete team roster; complete all required team IDs before final submission. Use contextual names, section/function comments and explanations of non-obvious GUI/business logic without excessive obvious comments. Cite external code origin/author internally. PDFs restrict external code above 10% and require formal instructor email approval otherwise; do not assume an AI-code allowance or instructor approval.

Design originals and PDFs remain reference sources. Do not copy personal mockup data to docs/seeds/tests. Copy production assets into frontend asset folders only in an approved implementation task. Record unresolved choices in the relevant document rather than silently deciding them.
