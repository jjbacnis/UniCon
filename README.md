# UniCon

COMP229 Group Project: MERN stack backend for student campus and event map app (Part 1).

**Be part of what happens next**

UniCon is evolving into a student social network connecting colleges and universities. Events remain the primary coursework entity and have an independent lifecycle and collection. Posts may optionally reference Events; shared visual components do not require shared storage or identity.

## Status and documentation

Session 01 source baseline: December 12, 2026, HEAD `3302be3`; Session 01B documentation review starts from `48f617c` on `chore/project-setup`. Sessions 02A-02C introduce backend TypeScript startup/build tooling, a typed database connector and typed existing Mongoose models only. Part 2 business features remain unimplemented; original source/security findings still apply.

Part 1 currently implements password registration/login, JWT bearer authentication, public event API reads, authenticated event forms, a MapLibre map, and basic event audit records. The UI requires login even to reach its event views. Admin event deletion and incomplete audit access conflict with coursework; see the compliance document.

| Document | Purpose |
| --- | --- |
| [Backend README](backend/README.md) | Actual scripts, API and current backend behavior |
| [Frontend README](frontend/README.md) | Actual Vite setup, map UI and API integration |
| [Product specification](docs/PRODUCT_SPEC.md) | Approved business rules, scope and unresolved choices |
| [Academic requirements](docs/ACADEMIC_REQUIREMENTS.md) | PDF requirements, evidence, gaps and acceptance checks |
| [Architecture](docs/ARCHITECTURE.md) | Proposals, alternatives and technical risks |
| [Implementation plan](docs/IMPLEMENTATION_PLAN.md) | Small sessions, dependencies and release gates |
| [Agent instructions](AGENTS.md) | Persistent development rules |
| [Project requirements PDF](PROJECT_REQUIREMENTS.pdf) | Original four-page specification |
| [Part 2 PDF](PROJECT_PART_2.pdf) | Original final-release rubric and submission requirements |

Priority: academic PDFs > explicit product decisions > design details. Proposed technical choices are not approvals.

## Current and planned stack

Current: TypeScript for backend app/server boundaries, database connector and existing models with temporary JavaScript interoperability; Node.js/Express 5 (CommonJS), Mongoose 9/MongoDB; React 18/Vite 5 (ES modules), MapLibre GL; bcryptjs, jsonwebtoken; Node built-in test runner. Independent npm lockfiles use lockfileVersion 3. Backend uses TypeScript 5.9.3 with strict checking and a compiled dist entry point; frontend remains JavaScript. No root npm package, CI or lint configuration exists.

Approved direction: keep Node, Express, MongoDB, Mongoose, React and Vite; migrate both apps incrementally to TypeScript; rewrite the map UI, remove MapLibre in that later rewrite, introduce Zod configuration/request validation, better authorization, testing, ESLint, Prettier and CI. Session 01B approves feature modules/thin controllers/services, separate posts/events collections, Email OTP, in-memory access JWT plus rotating HttpOnly refresh/server sessions, reusable policies/explicit DTOs, separate public/authenticated APIs, React Router, TanStack Query and Bootstrap grid/utilities with custom UI. The backend startup/build, database connector and existing-model migration slices are implemented; these product/architecture changes and the rest of the TS migration remain planned. Backend TS migration preserves CommonJS initially; Node 24 LTS compatibility/pinning is a separate later change. Provider choices and session configuration remain open in Architecture. OTP instructor approval is not a blocker and no formal approval is claimed.

## Repository

```text
backend/       Current API, config, models/controllers/router, tests and npm lockfile
frontend/      Current React/Vite application and independent npm lockfile
design/        Design reference PNGs and original assets; not production assets
docs/          Product, academic, architecture and implementation documents
PROJECT_*.pdf  Original academic sources
AGENTS.md      Development rules
```

## Local development (current application)

Prerequisites: npm and a compatible Node installation. The inspected runtime is Node `22.19.0`, npm `10.9.3`; locked Mongoose requires Node >=20.19.0. A future runtime pin is a proposal, not current configuration. Development requires an authorized Atlas development connection. Never use production credentials for development or tests.

In separate terminals:

```sh
cd backend
npm ci
test -e .env || cp .env.example .env
# Edit .env privately.
npm run dev
```

```sh
cd frontend
npm ci
test -e .env || cp .env.example .env
# Existing .env is preserved.
npm run dev
```

Session 01 was documentation-only; Session 02A adds the build commands below. Backend defaults to port 3000; Vite normally prints a URL on port 5173. The development `/api/` proxy targets `http://localhost:3000`. Open the Vite URL printed in the terminal. Backend `npm run dev` compiles before each nodemon restart. For production-style startup, run `npm run build` followed by `npm start`; the latter runs `dist/server.js` without nodemon. Run backend commands from `backend/` so dotenv still finds its existing .env.

Current backend variables: `ATLASDB` (full URI), `JWT_SECRET` (legacy fallback `SECRETKEY`), optional `PORT`. Frontend `VITE_API_URL` is empty for proxy use or the public backend origin for production. Never place secrets in `VITE_*`; they are bundled into browser code. Real `.env` files are ignored. Examples were inspected and left unchanged.

### Database separation

| Environment | Database | Database user |
| --- | --- | --- |
| Development | `unicon_dev` | `unicon_dev` |
| Testing | `unicon_test` | `unicon_test` |
| Production | `unicon` | `unicon_prod` |

The owner reports separate readWrite grants within one Atlas cluster. This is database/credential isolation, not infrastructure isolation; privileges were not independently checked. Current code does not enforce this mapping. Planned `NODE_ENV`, `MONGODB_URI`, `MONGODB_DATABASE_NAME`, `PORT`, `JWT_SECRET` validation and database safeguards must be implemented separately. `ATLASDB` remains the current contract.

## Verification (current commands)

```sh
cd backend
npm run typecheck
npm run build
npm test
```

The nineteen tests include three existing map-coordinate checks, three startup regressions, three mocked connector checks and ten model/controller behavior checks. Model tests use synthetic in-memory documents and mocked insertions; they do not write to MongoDB. Connector tests stub dotenv/Mongoose and restore their test environment; startup tests stub database/network effects and dotenv in isolated child processes; they never connect to MongoDB or read real .env values. npm test builds first through pretest. This does not establish full API/security compliance.

```sh
cd frontend
npm run build
```

Frontend has no test script. Session 02A passed backend typecheck/build/six tests and frontend build; the existing large MapLibre bundle warning remains. Session 02A also verified npm start, npm run dev/restart, Vite module serving and its API proxy through a development-only smoke check. Automatic MongoDB collection/index creation was disabled via a temporary external preload; no data mutation endpoints were called. Session 02B also passed typecheck/build/nine tests, frontend build and backend/frontend HTTP/proxy startup with a verified development target; existing services were left running and temporary test services were stopped. Session 02C passed backend typecheck/build/nineteen tests, frontend build and development startup/proxy checks, preserving the existing schemas and index declarations. No cloud deployment or browser visual review is asserted. Part 2 awards zero if either application cannot run: later coding sessions must check both apps regularly against safe development/test configuration.

## Deployment overview

One repository can technically host two independently deployed applications. Proposed Render service roots: `backend/` as a Node web service and `frontend/` as a static site. Current backend build/install `npm ci && npm run build` (include development dependencies in the build environment), start `npm start`; frontend build `npm ci && npm run build`, publish `dist`. Set production secrets only in backend hosting, the public backend origin as frontend `VITE_API_URL`, and a restricted backend CORS policy in a later change. `/api/health` is currently a static liveness response, not database readiness. Frontend `preview` is local inspection, not a production static hosting server.

Part 2 requires separate frontend/backend ZIPs, GitHub links and live links. Confirm whether links to two directories of this repository satisfy the GitHub wording. No new repository or deployment is authorized by this document.

## Design references

All 27 screen PNGs and the chat-background PNG were opened during review. SVG source for logo, icon and default avatar was inspected, but SVG assets were not rendered independently. Keep originals in `design/`; copy selected assets into frontend asset directories only during implementation. References include apparently personal email, photos and profile details: replace or obtain appropriate permission before public publication, without copying those values into documentation, fixtures or seeds. See Product specification for the exact inventory and design conflicts.
