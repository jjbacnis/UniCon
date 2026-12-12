# COMP229 academic requirements and compliance

## Sources, interpretation and evidence

Fully read by text extraction and rendered-page review on December 12, 2026:

- [PROJECT_REQUIREMENTS.pdf](../PROJECT_REQUIREMENTS.pdf), four pages: General 1-2 on p1, General 2-6 on p2, General 6-7 and Technical 1-2 on p3, Technical 2-3 and external-code rules on p4.
- [PROJECT_PART_2.pdf](../PROJECT_PART_2.pdf), one page: final-release gate, ten-category marks and submission checklist.

Requirement descriptions below faithfully paraphrase original clauses; source page/clause identifiers allow checking exact wording. Product privacy is stricter than the permissive anonymous-interaction examples. The primary entity is Event. No numerical grade is inferred from static review. Allowed statuses: Implemented, Partially implemented, Not implemented, Requires verification.

Evidence: Session 01 source review of models/controllers/router, React App/API/CSS, scripts/lockfiles at `3302be3`; Session 01B documentation baseline `48f617c`, branch `chore/project-setup`. No application changes in either planning session. Owner reports both applications ran and backend connected to development Atlas, and existing tests were previously run. This session did not start apps, run tests/builds, connect to a database, inspect cloud accounts or verify deployment. Therefore source support alone is not proof of end-to-end compliance.

## Compliance matrix

Phase IDs reference [Implementation plan](IMPLEMENTATION_PLAN.md). Marks are category maxima from Part 2, not scores awarded. No points are assigned to unweighted subclauses. The full specification explicitly assigns 10 marks within the 20-mark version-control/deployment category to deployment using Git; no further subdivision is invented.

| Criterion / maximum | Original requirement (source) | Current implementation and status | Required changes and planned implementation | Acceptance criteria / verification | Phases |
| --- | --- | --- | --- | --- | --- |
| G1 User Management and Site Security / 10 | Registration with essential profile information (examples include username/password/email), login/logout, editable profile page; authenticated-only protected areas/actions (Requirements p1 §1) | **Partially implemented**: password registration/login, bcrypt, JWT, self-update API; UI login/logout only; profile page absent; token does not recheck account status | Profile GUI, secure logout/session decisions, active-account enforcement, ownership/privacy; selected Email OTP/session implementation in P5-P7, preserving password auth until coordinated cutover; separate OTP instructor approval is not a blocker | Register/login/logout and profile update via GUI; guest protected operations 401; disabled/incomplete accounts denied; expired/revoked token tests; owner smoke test both apps | P2-P7, P14 |
| G2 Creation and Management of Core Records / 10 | Multi-field creation; title/details/status/timestamp; chosen activation time and optional expiration/completion; MongoDB storage (p1 §2, p2 §2c-d) | **Partially implemented**: Event fields/create/edit/date/status/timestamps and Mongo models; lat/lng mandatory; no end/expiry field or full lifecycle | Text-location Event, consistent start/end/duration, stored status and lifecycle; preserve data and provide forms | Create/edit persists and reloads; start/end validations; all states tested at boundaries; safe DB integration plus GUI checks | P8-P9 |
| G3 Public Anonymous Access / 10 | Anonymous public/active record list; theme-dependent limited interaction; interactions stored and/or displaying DB data (p2 §3) | **Partially implemented**: public event API backed by Mongoose; GUI gated by login; full documents disclose author ID | Real guest listing/details with public allowlist DTOs; no profile/participants/comments/history access | Guest browser can list/open public Events with no token; public records reflect DB; friends/private absent; recursive response allowlist regression tests | P7, P9 |
| G4 Secure User-Only Actions / 10 | Edit only owned records; no main-record deletion, change status instead; optional secure related operations (p2 §4) | **Partially implemented**: JWT and owner/admin checks; admin may edit others and physically delete Events; mass assignment can change owner | Owner-only updates, immutable IDs/ownership, cancel/status workflow, remove all user deletion paths; guarded participation | Other owner and admin cannot edit foreign Event; no user Event delete route; cancellation retains data/history; direct API authorization and GUI tests | P3, P8-P10 |
| G5 History / 10 | Each update/interaction stores actor username, time, change description; history visible to authenticated users as audit trail (p2 §5) | **Partially implemented**: create/update/delete action + userId + timestamps; no stored username/name snapshot, generic description, no GUI, admin-only route, non-atomic writes | Actor snapshot, meaningful descriptions/structured changes; every Event operation logged consistently; permitted authenticated GUI | Create/edit/cancel/join/leave/check-in/participant changes produce exact actor/time/description entries; failure rollback; renamed actor snapshot retained; guests denied; authenticated authorized viewers see history | P8-P9, P14 |
| G6 GUI / 10 | Structured navigation, create/edit forms, public list, secure dashboard, entity management/status indicators, consistent styling (p2 §6, p3 §6) | **Partially implemented**: nav, auth, Event forms/list/badges and consistent CSS; no guest GUI, profile/history/dashboard breadth | Desktop shells plus public listing, protected dashboard, management/history/profile; clear loading/empty/error states | Navigation and forms usable; Event controls reflect permissions; every state readable without color; public and secure browser journeys | P6-P9, P14 |
| G7 Functionality / 10 | Form validation, JWT sessions, persisted records/interactions/history; clear public/secure routes (p3 §7) | **Partially implemented**: Mongoose/client validation, HS256 JWT, DB operations and route middleware; weak request typing, generic errors, stale auth, no atomic audit | Zod validation, account/session policies, explicit public routes, consistent services/errors/persistence | Invalid body/params/query rejected; secure routes require token; no partial audit changes; API/validation/session/DTO tests and DB-backed reload | P2-P9, P14 |
| T1 Project Structure / 5 | Semantic HTML/CSS/JS + responsive frontend framework; viewport adaptation; own folders for CSS, JS/TS/external code and images; error-free code; online MongoDB (p3 Technical §1) | **Partially implemented**: MERN, CSS separate file, some responsive rules; source/CSS at frontend root, no responsive framework or asset folder; online Atlas is owner-reported (**Requires verification** for hosting) | Feature/source/style/asset folders, explicit responsive framework, semantic/a11y review, online DB and verified builds | Framework used and documented; narrow/tablet/desktop checks; folders organized; builds/startups pass; confirm cloud DB without publishing credentials | P1, P7, P14 |
| T2 Internal Documentation / 5 | Headers on created/modified HTML/CSS/JS with all developer Student IDs, app name and description; structure/style/function comments; contextual variables; inline GUI/function explanations without over-commenting (p3 Technical §2, p4 §2d) | **Partially implemented**: many backend description headers and comments, but no Student IDs in reviewed headers; history/test/frontend headers incomplete | Obtain actual IDs, apply header/section/function conventions to touched code; source attribution; document non-obvious logic; ask TS/TSX interpretation | File audit against roster; reviewer can explain all code; external code cited; no invented IDs or empty identity claims | Every coding phase; P14 audit |
| T3 Version Control and Deployment / 20 | Structured GitHub repo; staged major-change commits; cloud deploy via Git (explicit 10 marks within category) (p4 Technical §3) | **Partially implemented**: structured two-app Git repo with chronological feature/fix/merge commits; live deployment/Git hookup **Requires verification**; no cloud links/config in tree | Owner-reviewed commits at small milestones; independent Git-based frontend/backend deployment; gather both URLs/links/ZIPs | Inspect Git history; both live apps run and frontend reaches backend/online MongoDB; verify Git deploy evidence and submission artifacts | Every milestone; P14 |

## Hard gate and source details

Part 2 p1: if either application does not run, submission receives zero, even when other requirements are incomplete. Error-free runnable frontend/backend takes priority over feature breadth. Repeat both application checks after migration milestones, not just final day. Runtime startup with a real database was outside this planning session.

Project Requirements p4: combined project weight 45%; Part 2 p1: final release due Week 13, weight 20%. These refer to different scopes, not competing grade weights. Both documents specify 20% late deduction. No calendar deadline or remaining team capacity was supplied; obtain it before scheduling. Overview allows groups up to five.

Anonymous participant/comment access is an example, not mandatory disclosure. Redacted public Event display is compatible in principle; verify expected degree of interaction with instructor if needed. Admin role is not mandated; existing admin override conflicts with the plain owner-only requirement, and existing admin physical deletion conflicts with no main-entity deletion.

## Internal documentation and external code

For every created/modified HTML/CSS/JS source: header with all developers' Student IDs, UniCon name, brief file purpose; concise HTML/CSS section and JS function/module comments; contextual names; explain non-obvious GUI/design/logic without excessive obvious comments. No verified Student IDs found. Markdown planning documents do not substitute for source headers. Ask whether equivalent TS/TSX headers suffice after approved migration.

Requirements p4 external-code rules: cite source location and author in internal documentation; more than 10% external code is considered plagiarism; understand all project code and document its behavior; otherwise obtain formal instructor approval via email. Do not infer how packages, generated code, templates or AI assistance are counted. Instructor clarification is necessary before relying on an interpretation. No AI-generated-code allowance or approval has been established.

## Selected OTP direction and academic caveat

The PDF describes essential registration information with examples including username/password/email; it does not explicitly mandate a separate password field. The owner selected Email OTP and reports OTP was covered in COMP229. Separate instructor OTP approval is **not a blocking dependency** in the plan; no formal instructor approval is claimed. Keep this wording caveat visible during final compliance review. Preserve current password-based authentication until the planned P5-P7 coordinated migration, not until an assumed approval. Target registration remains student email -> OTP -> institution identification -> minimal onboarding -> JWT session, without mandatory password creation or separate registration/login journeys.

Events remain the independent primary academic entity in their own collection. Post links, Event Feed eligibility and future Events Hub/map do not remove owner-only management, no physical deletion, direct Event participation/history or required public Event GUI. New auth/User foundation precedes P8 Event logic; P9 is the integrated academic gate. Responsive work begins in P7; P14 completes live deployment/submission verification.

## Unresolved academic questions

1. During final review, verify the implemented OTP/onboarding/JWT/profile/logout journey against the registration wording above; this is a documentation caveat, not an instructor-approval gate.
2. How are AI assistance, generated code, framework/library code and the 10% external-code threshold evaluated? What needs formal email approval?
3. Is an immutable display-name snapshot plus actor ID accepted as username for audit history? Which interactions and authenticated audiences are expected?
4. Are two directory-specific GitHub URLs in one repository acceptable for the separately requested project links? Technical hosting supports it; academic wording is ambiguous.
5. Confirm selected Bootstrap grid/framework integration and TS/TSX documentation conventions if needed; no waiver for responsive framework is assumed.
6. Obtain all developer Student IDs and actual Week 13 calendar submission deadline. Clarify admin moderation scope while keeping ownership/no deletion requirements intact.

## Submission checklist

- [ ] Both applications run locally from clean install and live in cloud; frontend/backend integration verified.
- [ ] All G1-G7 and T1-T3 acceptance checks reviewed; explicit unresolved items recorded.
- [ ] Public listing, secure dashboard, owned Event management/status and authenticated audit GUI demonstrated.
- [ ] Online database, isolated environments, production secrets and safe logging verified without exposing values.
- [ ] Responsive framework and desktop/tablet/mobile behavior demonstrated; folders and internal headers audited.
- [ ] External code attribution, team understanding and any instructor email approvals retained.
- [ ] Git history shows sequential development and cloud deployment through Git (owner performs authorized commit/push/deploy).
- [ ] Frontend ZIP, excluding secrets/node_modules/build caches as appropriate; required source, manifest, lockfile and instructions included.
- [ ] Backend ZIP, excluding secrets/node_modules/caches; required source, manifest, lockfile, tests and environment example included.
- [ ] Frontend GitHub link and backend GitHub link (monorepo acceptance confirmed).
- [ ] Live frontend link and live backend link; verify correct API base/CORS and real workflows.
- [ ] Upload to designated course folder on time; confirm archive naming/inclusion rules with instructor if unspecified.

No deployment, grade or complete compliance is asserted by this checklist.
