/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Serves synthetic browser fixtures; every /api request terminates here, never at Atlas or email.
 */
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { build } from 'vite';
import { readFile } from 'node:fs/promises';
const states = new Map();
const fresh = () => ({
  scope: 'full',
  complete: true,
  identity: 'a'.repeat(24),
  sequence: 0,
  sessionId: randomUUID().replaceAll('-', '').slice(0, 24),
  expiresIn: 900,
  current: null,
  revoked: false,
  calls: [],
  behavior: {},
  active: 0,
  peak: 0,
  held: [],
  privateHeld: [],
});
// A bundled entry avoids Vite's HMR connection interfering with actual BFCache evidence.
const bundle = await build({
  configFile: false,
  envFile: false,
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    write: false,
    lib: { entry: 'test/browser/harness.ts', formats: ['es'], fileName: 'runtime' },
  },
});
const output = (Array.isArray(bundle) ? bundle[0] : bundle).output.find(
  (item) => item.type === 'chunk',
);
if (!output) throw new Error('Missing synthetic bundle');
// Production/demo smoke uses actual builds. No dev middleware or API proxy exists.
const productionHtml = await readFile('dist/index.html');
const demoHtml = await readFile('dist-demo/demo.html');
function profile(state) {
  return {
    id: state.identity,
    email: 'browser@campus.example.test',
    emailVerifiedAt: '2026-01-01T00:00:00.000Z',
    institution: {
      id: 'b'.repeat(24),
      name: 'Synthetic College',
      shortName: 'Synthetic',
      slug: 'synthetic-college',
    },
    ...(state.complete ? { firstName: 'Browser' } : {}),
    onboardingCompletedAt: state.complete ? '2026-01-01T00:00:00.000Z' : null,
    onboardingState: state.complete ? 'complete' : 'incomplete',
    birthday: null,
    bio: null,
    education: { program: null, semester: null, expectedGraduation: null },
    lifestyle: { homeCountry: null, city: null, housing: null, languages: null },
    privacy: {
      profile: 'private',
      presence: 'hidden',
      fields: Object.fromEntries(
        [
          'lastName',
          'birthday',
          'bio',
          'program',
          'semester',
          'expectedGraduation',
          'homeCountry',
          'city',
          'housing',
          'languages',
        ].map((key) => [key, 'onlyMe']),
      ),
    },
  };
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost:4176');
  if (url.pathname === '/test/browser/harness.html') {
    res.setHeader('Content-Type', 'text/html');
    return res.end(
      '<!doctype html><html lang="en"><title>UniCon synthetic runtime</title><main>Runtime test fixture</main><script type="module" src="/__fixture/runtime.js"></script></html>',
    );
  }
  if (url.pathname === '/__fixture/runtime.js') {
    res.setHeader('Content-Type', 'application/javascript');
    return res.end(output.code);
  }
  if (url.pathname === '/test/browser/away.html') {
    res.setHeader('Content-Type', 'text/html');
    return res.end('<!doctype html><title>Temporary navigation</title>Temporary navigation');
  }
  if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/__fixture/')) {
    if (url.pathname === '/demo.html') {
      res.setHeader('Content-Type', 'text/html');
      return res.end(demoHtml);
    }
    if (['/feed', '/auth', '/profile'].includes(url.pathname)) {
      res.setHeader('Content-Type', 'text/html');
      return res.end(productionHtml);
    }
    if (/^\/assets\/[a-zA-Z0-9_.-]+$/.test(url.pathname)) {
      for (const directory of ['dist', 'dist-demo']) {
        try {
          const asset = await readFile(`${directory}${url.pathname}`);
          const suffix = url.pathname.split('.').at(-1);
          res.setHeader(
            'Content-Type',
            suffix === 'js'
              ? 'application/javascript'
              : suffix === 'css'
                ? 'text/css'
                : suffix === 'svg'
                  ? 'image/svg+xml'
                  : 'font/woff2',
          );
          return res.end(asset);
        } catch {
          /* Try the other isolated build; no filesystem path comes from an unchecked URL. */
        }
      }
    }
    res.statusCode = 404;
    return res.end();
  }
  const id =
    req.headers.cookie?.match(/(?:^|;\s*)fixture=([a-z0-9-]+)/)?.[1] ??
    req.headers.authorization?.match(/^Bearer synthetic-\d+-([a-f0-9-]{36})-/)?.[1] ??
    url.searchParams.get('id');
  const state = states.get(id);
  const send = (data, status = 200) => {
    if (res.destroyed) return;
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(status === 204 ? undefined : JSON.stringify(data));
  };
  if (url.pathname === '/__fixture/create') {
    const key = randomUUID();
    states.set(key, fresh());
    return send({ id: key });
  }
  if (!state)
    return send(
      { success: false, code: 'FIXTURE_REQUIRED', message: 'Synthetic fixture required' },
      400,
    );
  if (url.pathname === '/__fixture/status')
    return send({
      calls: state.calls,
      active: state.active,
      peak: state.peak,
      sequence: state.sequence,
      revoked: state.revoked,
    });
  if (url.pathname === '/__fixture/release') {
    for (const release of state.held.splice(0)) release();
    for (const release of state.privateHeld.splice(0)) release();
    return send({ ok: true });
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (url.pathname === '/__fixture/configure') {
    const config = JSON.parse(raw);
    if (config.behavior?.['/users/me'] === 'expiredOnce') state.expiredBefore = state.sequence;
    Object.assign(state, config);
    return send({ ok: true });
  }
  const path = url.pathname.slice(4);
  state.calls.push({
    path,
    method: req.method,
    body: raw,
    marker: req.headers['x-unicon-client'] ?? null,
    contentType: req.headers['content-type'] ?? null,
    hasBearer: !!req.headers.authorization,
  });
  const failure = (code, status) =>
    send({ success: false, code, message: 'Synthetic failure' }, status);
  const generation = req.headers['x-unicon-context'];
  const cookieName = `synthetic-refresh-${generation ?? 'legacy'}`;
  // Snapshot cleanup at dispatch, as the real cookie adapter does, before a held response.
  const obsolete = [
    ...new Set((req.headers.cookie ?? '').split(';').map((field) => field.split('=')[0].trim())),
  ]
    .filter((name) => name !== cookieName && /^synthetic-refresh-[a-f0-9]{32}$/.test(name))
    .slice(0, 32);
  const clearObsolete = obsolete.map(
    (name) => `${name}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`,
  );
  const credential =
    [
      '/auth/refresh',
      '/auth/verify-code',
      '/users/me/complete-onboarding',
      '/auth/logout',
    ].includes(path) ||
    (req.method === 'DELETE' && path.startsWith('/sessions/'));
  if (credential) {
    state.active++;
    state.peak = Math.max(state.peak, state.active);
    let ended = false;
    const settle = () => {
      if (!ended) {
        ended = true;
        state.active--;
      }
    };
    res.once('finish', settle);
    res.once('close', settle);
    if (req.headers['x-unicon-client'] !== 'web' || req.headers.origin !== 'http://localhost:4176')
      return failure('AUTH_ORIGIN_FORBIDDEN', 403);
    if (['/auth/logout', '/auth/refresh'].includes(path) && (raw || req.headers['content-type']))
      return failure('VALIDATION_ERROR', 400);
    const mode = state.behavior[path];
    if (mode === 'hold') await new Promise((resolve) => state.held.push(resolve));
    if (mode === 'rateLimited') {
      res.setHeader('Retry-After', '3');
      return failure('RATE_LIMIT_EXCEEDED', 429);
    }
    if (mode === 'conflict') return failure('REFRESH_CONFLICT', 409);
    if (mode === 'otpInvalid') return failure('OTP_INVALID', 400);
    if (mode === 'unavailable') return failure('AUTHENTICATION_UNAVAILABLE', 503);
    if (mode === 'invalid') return failure('REFRESH_TOKEN_INVALID', 401);
    if (path === '/auth/logout' || req.method === 'DELETE') {
      if (mode !== 'cleanupOnly') {
        state.revoked = true;
        state.current = null;
      }
      res.setHeader('Set-Cookie', [
        `${cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`,
        ...clearObsolete,
      ]);
      return send(undefined, 204);
    }
    if (state.revoked && path !== '/auth/verify-code') return failure('SESSION_REVOKED', 401);
    if (path === '/users/me/complete-onboarding') {
      if (state.scope !== 'onboarding' || req.headers.authorization !== `Bearer ${state.current}`)
        return failure('ACCESS_TOKEN_INVALID', 401);
      const body = JSON.parse(raw);
      if (!state.complete && !body.firstName) return failure('VALIDATION_ERROR', 400);
      state.complete = true;
      state.scope = 'full';
    }
    if (path === '/auth/verify-code') {
      state.revoked = false;
      state.sessionId = randomUUID().replaceAll('-', '').slice(0, 24);
    }
    state.sequence++;
    state.current = `synthetic-${state.sequence}-${id}-${state.identity}`;
    if (mode === 'postCommitUnavailable') return failure('AUTHENTICATION_UNAVAILABLE', 503);
    if (mode === 'socketLost') return res.destroy();
    if (mode === 'lost') {
      // Lose an already-started response; an empty socket close can be retried by Chromium itself.
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{');
      setTimeout(() => res.destroy(), 10);
      return;
    }
    if (mode === 'malformed') return send({ success: true, data: {} });
    res.setHeader('Set-Cookie', [
      `${cookieName}=${state.sequence}; HttpOnly; SameSite=Strict; Path=/`,
      ...clearObsolete,
    ]);
    return send({
      success: true,
      data: { accessToken: state.current, expiresIn: state.expiresIn, scope: state.scope },
    });
  }
  if (path === '/auth/request-code' || path === '/auth/resend-code')
    return send({
      success: true,
      data: {
        challengeId: 'c'.repeat(43),
        expiresAt: new Date(Date.now() + 600000).toISOString(),
        resendAvailableAt: new Date(Date.now() + 60000).toISOString(),
      },
    });
  if (path === '/private') {
    await new Promise((resolve) => state.privateHeld.push(resolve));
    return send({ value: 'synthetic-private-data' });
  }
  if (state.behavior[path] === 'network') return res.destroy();
  if (state.behavior[path] === 'unavailable') return failure('AUTHENTICATION_UNAVAILABLE', 503);
  if (
    state.behavior[path] === 'expiredOnce' &&
    Number(req.headers.authorization?.match(/^Bearer synthetic-(\d+)-/)?.[1]) <= state.expiredBefore
  ) {
    delete state.behavior[path];
    return failure('ACCESS_TOKEN_EXPIRED', 401);
  }
  if (state.revoked) return failure('SESSION_REVOKED', 401);
  // Refresh does not invalidate old same-Session Access, while verify/elevation is checked by frontend fences.
  if (!req.headers.authorization?.startsWith('Bearer synthetic-'))
    return failure('AUTHENTICATION_REQUIRED', 401);
  if (path === '/users/me') return send({ success: true, data: profile(state) });
  if (path === '/sessions')
    return send({
      success: true,
      data: {
        limit: 20,
        activeCount: 1,
        currentSessionId: state.sessionId,
        managementAllowedAt: '2026-01-01T00:00:00.000Z',
        canManageOtherSessions: state.scope === 'full',
        sessions: [
          {
            id: state.sessionId,
            name: null,
            browser: 'Synthetic',
            os: 'Synthetic',
            createdAt: '2026-01-01T00:00:00.000Z',
            lastActiveAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      },
    });
  return failure('ROUTE_NOT_FOUND', 404);
});
server.listen(4176, 'localhost');
const shutdown = () => {
  server.closeAllConnections();
  server.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
