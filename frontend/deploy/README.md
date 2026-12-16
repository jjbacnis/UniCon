# Same-origin Render development demo

The owner approved one Render service hosting both apps, using the existing
development `unicon_dev` database and Resend. This is a development demo, not P7 or
production acceptance. Known CI run 49927501549 failures remain open: one backend
Event query test and two browser coordination tests; integration was skipped.

Existing service: `unicon-dev-api`, workspace `UniconCOMP229`, branch `feat/frontend`,
root directory `backend`, free compute plan, automatic deployments off.

- Build: `npm ci --include=dev && npm run build && npm --prefix ../frontend ci --include=dev && NODE_ENV=production npm --prefix ../frontend run build`
- Start: `node ../frontend/deploy/render-server.cjs`
- Health: `/api/health`
- Public URL: `https://unicon-dev-api.onrender.com`
- `NODE_ENV=development`, `MONGODB_DATABASE_NAME=unicon_dev`, Node `22.19.0`.
- Both `API_ORIGIN` and the sole `FRONTEND_ORIGINS_JSON` entry use the public URL.
- Leave frontend `VITE_API_URL` unset so it uses same-origin `/api`.

The frontend build alone overrides `NODE_ENV=production` to bundle release React;
the backend runtime keeps the approved development database/configuration guards.

The wrapper reuses the backend's ordinary validated startup and read-only storage
readiness before serving traffic. API requests retain their original handler,
authorization, cookie flags, JSON errors and rate limits. The built frontend is
served with Helmet and SPA fallback; unknown API routes never return HTML.
SIGTERM/SIGINT drain HTTP and close MongoDB. No new dependencies or API changes.

Private Render environment variables already exist. Do not commit or print their
values, copy operator credentials, edit private `.env`, or create database storage
as a side effect of deployment. Atlas network access and storage readiness must
already permit this runtime. Proxy trust remains disabled until a trusted proxy
configuration is separately established; IP limits can therefore be shared by
clients behind Render ingress. Do not claim client-IP/load acceptance.

Local verification: both app builds pass, and
`node --test deploy/render-server.test.cjs` passes with a synthetic HTTP API, no
database or email. Real OTP delivery and authenticated browser flows are not part
of this check. The owner must separately permit any real-mail smoke.
