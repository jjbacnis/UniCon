# UniCon agent instructions

## Read and scope

Read this file, the relevant application README, and applicable sections of [Product](docs/PRODUCT_SPEC.md), [Academic requirements](docs/ACADEMIC_REQUIREMENTS.md), [Architecture](docs/ARCHITECTURE.md), and [Plan](docs/IMPLEMENTATION_PLAN.md) before work. Academic PDFs outrank product rules; explicit product rules outrank mockups. Proposals are not approved decisions.

Communicate with the owner in Russian. Repository documentation, source comments, identifiers and future agent instructions are English. Work in small, understandable, independently reviewable steps. Explain a plan before major changes; do not implement several large modules at once or add unapproved features. After each step explain what changed, why, how to verify it, and propose a clear commit message.

## Preserve the workspace

Inspect branch/status/diff first. Never overwrite owner changes or touch unrelated files. Preserve behavior during refactors unless explicitly authorized otherwise. Do not create/switch branches, commit, push or deploy without owner authorization; never do those automatically. Do not connect to databases, run destructive database operations or send real email unless the active task permits it. Never use production for testing. Do not disclose or commit secrets or real personal data.

## Current conventions and migration

Current backend is JavaScript/CommonJS; frontend is JavaScript/ES modules. Separate npm packages/lockfiles, no root workspace. Use existing scripts until a scoped migration changes them. Do not present TypeScript, OTP or future modules as implemented. Do not remove password authentication before instructor review and an approved replacement stage.

Approved future direction: TypeScript in both apps, central validated config, Zod request validation, centralized errors, stronger policies, ESLint/Prettier, CI. During migration use strict types, descriptive camelCase variables/functions, PascalCase React components/types, explicit request/DTO types and consistent feature file names. Avoid unbounded `any`, unchecked casts, unrelated formatting, and simultaneous module-system/API migrations. Exact compiler/module decisions remain subject to review.

## Responsibilities and security

Keep startup/database connection separate from app construction. Controllers translate HTTP; services enforce operations; schemas validate inputs; reusable policies enforce ownership/privacy; DTO mappers shape output. No automatic repository layer, DI container or interfaces per service. Avoid circular module imports and unnecessary abstractions/dependencies; explain each new dependency and keep lockfiles intentional.

Business logic must use validated configuration after the config migration, never scattered process.env. Enforce environment/database mapping, URI consistency, distinct secrets, safe CORS, and redacted logging. Test database setup must fail closed before connecting to an unsafe database.

Validate request body/query/params; use field allowlists and immutable ownership. Never replace backend authorization with UI checks. Revalidate account/session state as required; incomplete onboarding must not grant full permissions. Public DTOs must use explicit allowlists, never full documents or subtraction-based filtering. Never expose author identities, institutional data, participant lists, comments or history to guests. Centralize reusable privacy/blocking checks and apply them to reads, writes and real-time delivery.

Event is the primary academic entity and a conceptual publication subtype. Users may edit only their own records; no user (including admin) physical Event deletion. Preserve audit history, actor representation, timestamps and change descriptions. Archives must not destroy Events/history. Do not remove mandatory coursework behavior for a rewrite.

## Verification and documentation

Run checks appropriate to authorized changes; never claim unrun tests/builds passed. Regularly verify both app builds/startup during coding milestones: Part 2 gives zero if either app cannot run. Distinguish database-free unit/schema tests from guarded isolated database integration tests. Use fake email and synthetic fixtures. Add meaningful tests for changed security, access rules and invariants; avoid tests that only mirror implementation.

Keep README/contracts/plan accurate after changes. Academic headers on created/modified HTML/CSS/JS files need all developers' Student IDs, application name and brief description; apply equivalent discipline to TS/TSX pending instructor clarification. IDs are unknown: ask, never invent. Use contextual names, section/function comments and explanations of non-obvious GUI/business logic without excessive obvious comments. Cite external code origin/author internally. PDFs restrict external code above 10% and require formal instructor email approval otherwise; do not assume an AI-code allowance or instructor approval.

Design originals and PDFs remain reference sources. Do not copy personal mockup data to docs/seeds/tests. Copy production assets into frontend asset folders only in an approved implementation task. Record unresolved choices in the relevant document rather than silently deciding them.
