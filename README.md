# UniCon

COMP229 Project Part 2 — a MERN application for institutional email sign-in,
student profiles and private publications with linked Events.

## Project links

- [Live frontend](https://unicon-dev-api.onrender.com)
- [Backend health](https://unicon-dev-api.onrender.com/api/health)
- [Frontend source](https://github.com/jjbacnis/UniCon/tree/feat/frontend/frontend)
- [Backend source](https://github.com/jjbacnis/UniCon/tree/feat/frontend/backend)

The frontend and API share one Render service. Live availability and the deployed
revision must be checked before submission.

## Stack and structure

- `frontend/`: TypeScript, React 18, Vite, React Router, TanStack Query,
  Bootstrap grid/utilities and custom CSS.
- `backend/`: TypeScript, Node.js, Express, MongoDB/Mongoose, Zod and JWT.
- `docs/openapi.yaml`: API contracts.

Use **Node 22.19.0** (`.nvmrc`) and **npm 10.9.3**. Each application has its own
package manifest and lockfile; there is no root npm workspace.

## Run locally

```sh
npm ci --prefix backend
npm ci --prefix frontend
npm run build --prefix backend
npm run build --prefix frontend
```

Create private `backend/.env` from `backend/.env.example` and configure the database,
authentication keys, browser origins and email provider. The example intentionally
contains no usable secrets. Startup requires a reachable MongoDB replica set,
a provisioned Institution and compatible collections/indexes, including
`posts/post_owner_feed`. Startup only verifies storage; it does not provision it.
The guarded operator CLI is `backend/dist/operator/run.js`; its default is an
offline plan. Applying storage changes requires an independently reviewed target
registry/pin and explicit authorization. Do not reset limiter state or share
operator credentials with the application.

Start the backend from `backend/`:

```sh
npm start
```

In another terminal, from `frontend/`:

```sh
VITE_API_URL= npm run dev -- --host localhost --port 5173 --strictPort
```

Open http://localhost:5173. The empty API setting uses the development proxy to
backend port 3000. A nonempty `VITE_API_URL` must be an absolute backend origin
without `/api`. Frontend environment values are public; never place secrets there.
Fake Email does not send mailbox codes. Real OTP delivery requires a configured
provider and an authorized interactive demonstration.

## Demonstration

1. Sign in with a supported institutional email and verify the delivered code.
2. Complete onboarding with a first name; open Profile and edit profile fields.
3. Create a text publication. Optionally add an Event with a future date, duration,
   text location, tags and participant limit.
4. Reload to check Session restoration and saved data. Log out when finished.

Feed and Profile Blog show the latest 50 own private publications. Access JWTs
remain in memory; refresh credentials use HttpOnly cookies. Guest Event listing,
Event edit/cancel/history screens, social sharing, messaging, notifications,
Sessions UI and photo uploads are not implemented. Existing Event API contracts
remain separate from private composer Events.

## Checks

```sh
npm test --prefix backend
npm run test:integration --prefix backend
npm test --prefix frontend
npm run build:demo --prefix frontend
npm run test:browser --prefix frontend
```

Integration tests use an owned disposable local Docker MongoDB replica set and
Fake Email. Browser tests use a synthetic loopback server; build production and
demo first. Linux browser tests require a display (`xvfb-run -a npm run test:browser`
from `frontend/`). Both packages also provide `lint`, `format:check` and `typecheck`.
The same-origin deployment wrapper is tested with
`node --test deploy/render-server.test.cjs` from `frontend/`, after both packages
are installed and the frontend is built.

Latest local checks: 401 backend unit, 315 integration, 101 frontend and 44 browser
tests passed, plus both application builds and lint/format checks. These results
do not establish live deployment or complete rubric compliance.

Owner-provided branding includes the email logo published at
https://assets.uniconnection.app/email/unicon-logo-v1.png. Preserve its versioned
URL during delivery retries. Source headers currently identify
`301468504 - Vadim Iskakov`; confirm all team IDs before final submission.
