/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks unmounted refresh transport precedence, strict absence, exact DTO/cookies and closed-response safety.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const { createRefreshRouter } = require('../dist/modules/auth/auth.refresh.http');
const { createBrowserCors } = require('../dist/middleware/browser-security');
const { errorHandler } = require('../dist/middleware/error-handler');
const { requestContext } = require('../dist/middleware/request-context');
const { ApplicationError } = require('../dist/shared/errors');
const { parseAuthenticationSettings } = require('../dist/config/authentication');
const { authenticationEnvironment } = require('./support/authentication-config.cjs');
const { dispatch } = require('./support/http.cjs');
const settings = parseAuthenticationSettings(
  authenticationEnvironment(),
  'test',
  'synthetic-refresh-http-jwt-aaaaaaaaaaaaaaaaaaaaaaaaaaaa',
);
const browser = { origin: settings.browser.origins[0], 'x-unicon-client': 'web' };
const result = (values = {}) => ({
  accessToken: 'synthetic-access-only',
  expiresIn: 900,
  scope: 'full',
  refreshToken: 'synthetic-successor-only',
  idleExpiresAt: new Date(Date.now() + 60000),
  sessionId: '111111111111111111111111',
  ...values,
});
function harness(refresh, values = {}) {
  const app = express();
  app.set('trust proxy', values.trustProxy ?? false);
  app.use(requestContext);
  app.use(createBrowserCors(values.browser ?? settings.browser));
  app.use(
    '/api/auth',
    createRefreshRouter({
      service: { refresh },
      environment: values.environment ?? 'test',
      browser: values.browser ?? settings.browser,
    }),
  );
  app.use(errorHandler);
  return app;
}
const post = (app, values = {}) =>
  dispatch(app, {
    method: 'POST',
    url: '/api/auth/refresh',
    headers: { ...browser, cookie: 'unicon-refresh-dev=synthetic-current-only' },
    ...values,
  });

test('successful refresh delegates once and returns exact validated Access DTO with successor cookie', async () => {
  const calls = [];
  const reply = await post(
    harness(async (...args) => {
      calls.push(args);
      return result({ internal: 'must-not-escape' });
    }),
  );
  assert.equal(reply.status, 200);
  assert.deepEqual(calls, [['synthetic-current-only', '127.0.0.1']]);
  assert.deepEqual(reply.body, {
    success: true,
    data: { accessToken: 'synthetic-access-only', expiresIn: 900, scope: 'full' },
  });
  assert.equal(reply.headers['cache-control'], 'private, no-store');
  assert.match(reply.headers['x-request-id'], /^[a-f0-9-]{36}$/);
  const cookie = String(reply.headers['set-cookie']);
  assert.match(cookie, /^unicon-refresh-dev=synthetic-successor-only;/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\//);
  assert.equal(cookie.includes('Domain='), false);
  assert.equal(cookie.includes('Secure'), false);
});
test('browser guard precedes body validation and service; preflight has no business effect', async () => {
  let calls = 0;
  const app = harness(async () => {
    calls++;
    return result();
  });
  for (const [headers, expected] of [
    [{}, 'AUTH_ORIGIN_FORBIDDEN'],
    [{ origin: 'null', 'x-unicon-client': 'web' }, 'AUTH_ORIGIN_FORBIDDEN'],
    [{ origin: browser.origin + '/', 'x-unicon-client': 'web' }, 'AUTH_ORIGIN_FORBIDDEN'],
    [{ origin: 'https://untrusted.invalid', 'x-unicon-client': 'web' }, 'AUTH_ORIGIN_FORBIDDEN'],
    [{ origin: browser.origin }, 'AUTH_CLIENT_REQUIRED'],
    [{ ...browser, 'x-unicon-client': 'native' }, 'AUTH_CLIENT_REQUIRED'],
  ]) {
    const reply = await post(app, { headers, body: '{}' });
    assert.equal(reply.body.code, expected);
    assert.equal(reply.headers['set-cookie'], undefined);
  }
  for (const name of ['Origin', 'X-UniCon-Client']) {
    const reply = await post(app, {
      rawHeaders: [
        'Origin',
        browser.origin,
        'X-UniCon-Client',
        'web',
        name,
        name === 'Origin' ? browser.origin : 'web',
      ],
    });
    assert.equal(
      reply.body.code,
      name === 'Origin' ? 'AUTH_ORIGIN_FORBIDDEN' : 'AUTH_CLIENT_REQUIRED',
    );
  }
  const preflight = await dispatch(app, {
    method: 'OPTIONS',
    url: '/api/auth/refresh',
    headers: {
      origin: browser.origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'X-UniCon-Client',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(calls, 0);
});
test('physical body absence cannot be bypassed by content type, parser or transfer framing', async () => {
  let calls = 0;
  const app = harness(async () => {
    calls++;
    return result();
  });
  for (const type of [
    'application/json',
    'text/plain',
    'application/octet-stream',
    'application/x-www-form-urlencoded',
  ]) {
    const reply = await post(app, { headers: { ...browser, 'content-type': type }, body: '{}' });
    assert.equal(reply.body.code, 'VALIDATION_ERROR');
    assert.equal(reply.headers['set-cookie'], undefined);
  }
  for (const headers of [
    { ...browser, 'transfer-encoding': 'chunked' },
    { ...browser, 'content-length': '01' },
  ]) {
    const reply = await post(app, { headers });
    assert.equal(reply.body.code, 'VALIDATION_ERROR');
  }
  const duplicate = await post(app, {
    rawHeaders: [
      'Origin',
      browser.origin,
      'X-UniCon-Client',
      'web',
      'Content-Length',
      '0',
      'Content-Length',
      '0',
    ],
  });
  assert.equal(duplicate.body.code, 'VALIDATION_ERROR');
  const query = await post(app, { url: '/api/auth/refresh?extra=1' });
  assert.equal(query.body.code, 'VALIDATION_ERROR');
  assert.equal(calls, 0);
  const empty = await post(app, {
    headers: { ...browser, 'content-type': 'text/plain', 'content-length': '0' },
  });
  assert.equal(empty.status, 200);
  assert.equal(calls, 1);
});
test('missing, duplicate, oversize and malformed cookie input never selects an ambiguous credential', async () => {
  const seen = [];
  const app = harness(async (raw) => {
    seen.push(raw);
    throw new ApplicationError('REFRESH_TOKEN_INVALID');
  });
  for (const cookie of [
    undefined,
    'other=value',
    'unicon-refresh-dev=',
    'unicon-refresh-dev=a; unicon-refresh-dev=b',
    `unicon-refresh-dev=${'x'.repeat(257)}`,
    `other=${'x'.repeat(16400)}; unicon-refresh-dev=a`,
  ]) {
    const reply = await post(app, {
      headers: { ...browser, ...(cookie === undefined ? {} : { cookie }) },
    });
    assert.equal(reply.status, 401);
    assert.equal(seen.at(-1), undefined);
    assert.equal(reply.headers['set-cookie'], undefined);
  }
  const duplicate = await post(app, {
    rawHeaders: [
      'Origin',
      browser.origin,
      'X-UniCon-Client',
      'web',
      'Cookie',
      'unicon-refresh-dev=a',
      'Cookie',
      'unicon-refresh-dev=b',
    ],
  });
  assert.equal(duplicate.status, 401);
  assert.equal(seen.at(-1), undefined);
  await post(app, { headers: { ...browser, cookie: 'unicon-refresh-dev=%broken' } });
  assert.equal(seen.at(-1), '%broken');
});
test('all service errors preserve cookie and map Retry-After without retries or refresh recovery', async () => {
  for (const [code, status, seconds] of [
    ['REFRESH_CONFLICT', 409],
    ['REFRESH_TOKEN_INVALID', 401],
    ['SESSION_EXPIRED', 401],
    ['SESSION_REVOKED', 401],
    ['ACCOUNT_INACTIVE', 403],
    ['RATE_LIMIT_EXCEEDED', 429, 10],
    ['AUTHENTICATION_UNAVAILABLE', 503],
  ]) {
    let calls = 0;
    const reply = await post(
      harness(async () => {
        calls++;
        throw new ApplicationError(code, { retryAfterSeconds: seconds });
      }),
    );
    assert.equal(reply.status, status);
    assert.equal(reply.body.code, code);
    assert.equal(reply.headers['set-cookie'], undefined);
    assert.equal(reply.headers['retry-after'], seconds === undefined ? undefined : String(seconds));
    assert.equal(calls, 1);
    assert.match(reply.headers['access-control-expose-headers'], /Retry-After/);
  }
});
test('invalid Access DTO fails before any cookie mutation', async () => {
  for (const value of [{ expiresIn: 901 }, { accessToken: '' }, { scope: 'invalid' }]) {
    const reply = await post(harness(async () => result(value)));
    assert.equal(reply.status, 503);
    assert.equal(reply.body.code, 'AUTHENTICATION_UNAVAILABLE');
    assert.equal(reply.headers['set-cookie'], undefined);
  }
});
test('production onboarding cookie uses effective deadline without renewal or Domain', async (context) => {
  const now = Date.parse('2035-01-01T23:59:59Z');
  context.mock.method(Date, 'now', () => now);
  const production = parseAuthenticationSettings(
    authenticationEnvironment({ NODE_ENV: 'production' }),
    'production',
    'synthetic-production-refresh-jwt-aaaaaaaaaaaaaaaaaaaaaaaaa',
  );
  const reply = await post(
    harness(async () => result({ scope: 'onboarding', idleExpiresAt: new Date(now + 1000) }), {
      environment: 'production',
      browser: production.browser,
    }),
    {
      headers: {
        origin: production.browser.origins[0],
        'x-unicon-client': 'web',
        cookie: '__Host-unicon-refresh=current',
      },
    },
  );
  assert.equal(reply.status, 200);
  const cookie = String(reply.headers['set-cookie']);
  assert.match(cookie, /^__Host-unicon-refresh=/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /Max-Age=1;/);
  assert.ok(cookie.includes('Expires=Tue, 02 Jan 2035 00:00:00 GMT'));
  assert.equal(cookie.includes('Domain='), false);
});
test('only trusted Express req.ip is passed through, never arbitrary forwarding header parsing', async () => {
  const seen = [];
  const refresh = async (_raw, ip) => {
      seen.push(ip);
      return result();
    },
    headers = { ...browser, 'x-forwarded-for': '198.51.100.6', forwarded: 'for=203.0.113.6' };
  await post(harness(refresh), { headers });
  assert.equal(seen.at(-1), '127.0.0.1');
  await post(harness(refresh, { trustProxy: ['127.0.0.1/32'] }), { headers });
  assert.equal(seen.at(-1), '198.51.100.6');
  await post(harness(refresh, { trustProxy: ['127.0.0.1/32'] }), {
    headers,
    remoteAddress: '192.0.2.4',
  });
  assert.equal(seen.at(-1), '192.0.2.4');
});
test('closed response receives no successor cookie or credentials after service success/failure', async () => {
  const { Duplex } = require('node:stream'),
    { IncomingMessage, ServerResponse } = require('node:http');
  for (const fail of [false, true]) {
    let started, release;
    const entered = new Promise((resolve) => {
        started = resolve;
      }),
      pending = new Promise((resolve) => {
        release = resolve;
      });
    const app = harness(async () => {
      started();
      await pending;
      if (fail) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
      return result();
    });
    const socket = new Duplex({
      read() {},
      write(_chunk, _encoding, done) {
        done();
      },
    });
    Object.defineProperty(socket, 'remoteAddress', { value: '127.0.0.1' });
    const req = new IncomingMessage(socket);
    Object.assign(req, {
      method: 'POST',
      url: '/api/auth/refresh',
      httpVersion: '1.1',
      httpVersionMajor: 1,
      httpVersionMinor: 1,
      headers: { ...browser, cookie: 'unicon-refresh-dev=current' },
    });
    req.rawHeaders = Object.entries(req.headers).flat();
    req.once('end', () => {
      req.complete = true;
    });
    const res = new ServerResponse(req);
    res.assignSocket(socket);
    app(req, res);
    req.push(null);
    await entered;
    const closed = new Promise((resolve) => res.once('close', resolve));
    res.destroy();
    await closed;
    release();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(res.getHeader('Set-Cookie'), undefined);
    assert.equal(res.writableEnded, false);
    socket.destroy();
  }
});

test('context cookies isolate delayed responses and clean only names captured at dispatch', async () => {
  const old = 'a'.repeat(32),
    current = 'b'.repeat(32);
  let release;
  let entered;
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  const late = post(
    harness(async (credential) => {
      assert.equal(credential, 'old-proof');
      entered();
      await waiting;
      return result();
    }),
    {
      headers: {
        ...browser,
        'x-unicon-context': old,
        cookie: `unicon-refresh-dev-${old}=old-proof`,
      },
    },
  );
  await started;
  const fresh = await post(
    harness(async (credential) => {
      assert.equal(credential, 'new-proof');
      return result();
    }),
    {
      headers: {
        ...browser,
        'x-unicon-context': current,
        cookie: `unicon-refresh-dev-${old}=old-proof; unicon-refresh-dev-${current}=new-proof`,
      },
    },
  );
  assert.equal(fresh.status, 200);
  assert.match(
    String(fresh.headers['set-cookie']),
    new RegExp(`unicon-refresh-dev-${current}=synthetic-successor-only`),
  );
  assert.match(String(fresh.headers['set-cookie']), new RegExp(`unicon-refresh-dev-${old}=;`));
  release();
  const reply = await late;
  assert.equal(reply.status, 200);
  assert.equal(String(reply.headers['set-cookie']).includes(current), false);
});
test('context never reads legacy or another generation and rejects malformed context before service', async () => {
  let count = 0;
  const app = harness(async (credential) => {
    count++;
    assert.equal(credential, undefined);
    return result();
  });
  const reply = await post(app, {
    headers: {
      ...browser,
      'x-unicon-context': 'a'.repeat(32),
      cookie: 'unicon-refresh-dev=legacy',
    },
  });
  assert.equal(reply.status, 200);
  for (const context of ['', 'A'.repeat(32), 'x'.repeat(33), 'bad; cookie']) {
    const rejected = await post(app, { headers: { ...browser, 'x-unicon-context': context } });
    assert.equal(rejected.status, 403);
  }
  assert.equal(count, 1);
});

test('cookie cleanup bounds response size and rejects oversized incoming headers', async () => {
  const names = Array.from(
    { length: 40 },
    (_, index) => `unicon-refresh-dev-${index.toString(16).padStart(32, '0')}=old`,
  );
  const app = harness(async () => result());
  const reply = await post(app, {
    headers: { ...browser, 'x-unicon-context': 'f'.repeat(32), cookie: names.join('; ') },
  });
  assert.equal(reply.status, 200);
  assert.equal(reply.headers['set-cookie'].length, 33);
  assert.equal(
    reply.headers['set-cookie'].filter((value) => value.includes('Expires=Thu, 01 Jan 1970'))
      .length,
    32,
  );
  const oversized = await post(app, {
    headers: { ...browser, 'x-unicon-context': 'f'.repeat(32), cookie: 'x'.repeat(16385) },
  });
  assert.equal(oversized.status, 400);
});
