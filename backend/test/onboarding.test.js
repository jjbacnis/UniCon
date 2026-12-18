/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests onboarding transport, pre-mutation credential binding and persistence shapes without network/DB access.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const crypto = require('node:crypto');
const { createOnboardingRouter } = require('../dist/modules/users/users.onboarding.http');
const {
  createOnboardingCompletion,
} = require('../dist/modules/sessions/sessions.onboarding.service');
const { createBrowserCors } = require('../dist/middleware/browser-security');
const { errorHandler } = require('../dist/middleware/error-handler');
const { requestContext } = require('../dist/middleware/request-context');
const { ApplicationError } = require('../dist/shared/errors');
const { applicationSettings } = require('./support/authentication-config.cjs');
const { dispatch } = require('./support/http.cjs');
const { createAccessTokens } = require('../dist/modules/auth/access-token');
const {
  deploymentAudience,
  prepareRefresh,
  refreshMacInput,
} = require('../dist/modules/sessions/refresh-credential');
const { profilePrivacyDefaults } = require('../dist/modules/users/users.profile.validation');
const User = require('../dist/modules/users/users.model');
const settings = applicationSettings();
const browser = { origin: settings.authentication.browser.origins[0], 'x-unicon-client': 'web' };
const response = (overrides = {}) => ({
  accessToken: 'synthetic-access',
  expiresIn: 900,
  scope: 'full',
  refreshToken: 'synthetic-refresh',
  idleExpiresAt: new Date(Date.now() + 60000),
  ...overrides,
});
function harness(
  complete,
  environment = 'test',
  browserSettings = settings.authentication.browser,
) {
  const app = express();
  app.use(requestContext);
  app.use(createBrowserCors(browserSettings));
  app.use(
    '/api/users',
    createOnboardingRouter({ service: { complete }, environment, browser: browserSettings }),
  );
  app.use(errorHandler);
  return app;
}
const post = (app, overrides = {}) =>
  dispatch(app, {
    method: 'POST',
    url: '/api/users/me/complete-onboarding',
    body: '{"firstName":"Synthetic"}',
    headers: {
      ...browser,
      authorization: 'Bearer synthetic-bearer',
      cookie: 'unicon-refresh-dev=synthetic-current',
    },
    ...overrides,
  });

test('onboarding HTTP delegates parsed input/raw proofs/trusted IP and returns full-only AccessResponse/cookie', async () => {
  const calls = [];
  const reply = await post(
    harness(async (...args) => {
      calls.push(args);
      return response({ private: 'sentinel' });
    }),
  );
  assert.deepEqual(calls, [
    [{ firstName: 'Synthetic' }, 'synthetic-bearer', 'synthetic-current', '127.0.0.1'],
  ]);
  assert.equal(reply.status, 200);
  assert.deepEqual(reply.body, {
    success: true,
    data: { accessToken: 'synthetic-access', expiresIn: 900, scope: 'full' },
  });
  assert.equal(reply.headers['cache-control'], 'private, no-store');
  const cookie = String(reply.headers['set-cookie']);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\//);
  assert.doesNotMatch(cookie, /Domain=/);
});

test('browser/parser/body/query/Bearer guards precede any completion call; preflight never mutates', async () => {
  let calls = 0;
  const app = harness(async () => {
    calls++;
    return response();
  });
  const base = { ...browser, authorization: 'Bearer synthetic' };
  for (const [headers, body, code] of [
    [{}, '{}', 'AUTH_ORIGIN_FORBIDDEN'],
    [{ ...base, 'x-unicon-client': 'native' }, '{}', 'AUTH_CLIENT_REQUIRED'],
    [{ ...base, origin: 'null' }, '{}', 'AUTH_ORIGIN_FORBIDDEN'],
    [{ ...base, 'content-type': 'text/plain' }, '{}', 'UNSUPPORTED_MEDIA_TYPE'],
    [base, '{', 'INVALID_JSON'],
    [base, '{"email":"synthetic@example.invalid"}', 'VALIDATION_ERROR'],
    [base, '{"firstName":"' + 'a'.repeat(8200) + '"}', 'PAYLOAD_TOO_LARGE'],
    [browser, '{}', 'AUTHENTICATION_REQUIRED'],
  ]) {
    const reply = await post(app, { headers, body });
    assert.equal(reply.body.code, code);
    assert.equal(reply.headers['set-cookie'], undefined);
  }
  const query = await post(app, { url: '/api/users/me/complete-onboarding?admin=true' });
  assert.equal(query.body.code, 'VALIDATION_ERROR');
  const duplicate = await post(app, {
    rawHeaders: [
      'Origin',
      browser.origin,
      'X-UniCon-Client',
      'web',
      'Content-Type',
      'application/json',
      'Authorization',
      'Bearer one',
      'Authorization',
      'Bearer two',
    ],
  });
  assert.equal(duplicate.body.code, 'ACCESS_TOKEN_MALFORMED');
  const preflight = await dispatch(app, {
    method: 'OPTIONS',
    url: '/api/users/me/complete-onboarding',
    headers: {
      origin: browser.origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type,authorization,x-unicon-client',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(calls, 0);
});

test('duplicate refresh cookies select no proof, and invalid output/known errors never mutate cookies', async () => {
  let supplied;
  const duplicate = await post(
    harness(async (_body, _bearer, refresh) => {
      supplied = refresh;
      throw new ApplicationError('REFRESH_TOKEN_INVALID');
    }),
    {
      headers: {
        ...browser,
        authorization: 'Bearer synthetic',
        cookie: 'unicon-refresh-dev=one; unicon-refresh-dev=two',
      },
    },
  );
  assert.equal(supplied, undefined);
  assert.equal(duplicate.status, 401);
  assert.equal(duplicate.headers['set-cookie'], undefined);
  for (const code of [
    'REFRESH_CONFLICT',
    'REFRESH_TOKEN_INVALID',
    'ACCESS_TOKEN_INVALID',
    'ACCESS_TOKEN_EXPIRED',
    'SESSION_EXPIRED',
    'ACCOUNT_INACTIVE',
    'AUTHENTICATION_UNAVAILABLE',
    'RATE_LIMIT_EXCEEDED',
  ]) {
    const reply = await post(
      harness(async () => {
        throw new ApplicationError(code, { retryAfterSeconds: 2 });
      }),
    );
    assert.equal(reply.body.code, code);
    assert.equal(reply.headers['set-cookie'], undefined);
    assert.equal(reply.body.data, undefined);
    if (code === 'RATE_LIMIT_EXCEEDED') assert.equal(String(reply.headers['retry-after']), '2');
  }
  for (const output of [{ scope: 'onboarding' }, { accessToken: '' }, { expiresIn: 901 }]) {
    const reply = await post(harness(async () => response(output)));
    assert.equal(reply.status, 503);
    assert.equal(reply.headers['set-cookie'], undefined);
  }
});

test('production completion uses the existing host-only Secure cookie and original transport configuration', async () => {
  const prod = applicationSettings({ NODE_ENV: 'production' });
  const reply = await post(
    harness(async () => response(), 'production', prod.authentication.browser),
    {
      headers: {
        origin: prod.authentication.browser.origins[0],
        'x-unicon-client': 'web',
        authorization: 'Bearer synthetic',
        cookie: '__Host-unicon-refresh=current',
      },
    },
  );
  assert.equal(reply.status, 200);
  const cookie = String(reply.headers['set-cookie']);
  assert.match(cookie, /^__Host-unicon-refresh=/);
  assert.match(cookie, /Secure/);
  assert.doesNotMatch(cookie, /Domain=/);
});

test('closed completion response cannot receive credentials after service settlement', async () => {
  const { Duplex } = require('node:stream'),
    { IncomingMessage, ServerResponse } = require('node:http');
  for (const fail of [false, true]) {
    let release, started;
    const pending = new Promise((r) => {
        release = r;
      }),
      entered = new Promise((r) => {
        started = r;
      });
    const app = harness(async () => {
      started();
      await pending;
      if (fail) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
      return response();
    });
    const socket = new Duplex({
      read() {},
      write(_data, _encoding, done) {
        done();
      },
    });
    Object.defineProperty(socket, 'remoteAddress', { value: '127.0.0.1' });
    const req = new IncomingMessage(socket);
    Object.assign(req, {
      method: 'POST',
      url: '/api/users/me/complete-onboarding',
      httpVersion: '1.1',
      httpVersionMajor: 1,
      httpVersionMinor: 1,
      headers: {
        ...browser,
        authorization: 'Bearer synthetic',
        'content-type': 'application/json',
        'content-length': '2',
      },
    });
    req.rawHeaders = Object.entries(req.headers).flat();
    req.once('end', () => {
      req.complete = true;
    });
    const res = new ServerResponse(req);
    res.assignSocket(socket);
    app(req, res);
    req.push('{}');
    req.push(null);
    await entered;
    const closed = new Promise((r) => res.once('close', r));
    res.destroy();
    await closed;
    release();
    await new Promise((r) => setImmediate(r));
    assert.equal(res.getHeader('Set-Cookie'), undefined);
    assert.equal(res.writableEnded, false);
    socket.destroy();
  }
});

test('MAC-authenticated refresh/Bearer Session and epoch binding happens before target I/O', async () => {
  const now = new Date('2035-01-01T00:00:00Z');
  let admissions = 0;
  const connection = {
    readyState: 0,
    get db() {
      throw new Error('Target I/O forbidden before proof binding');
    },
  };
  const rateLimits = {
    async reserve() {
      admissions++;
      return { allowed: true, reservedAt: now };
    },
  };
  const service = createOnboardingCompletion({
    connection,
    environment: 'test',
    settings: settings.authentication,
    jwtSecret: settings.JWT_SECRET,
    rateLimits,
    profile: {},
  });
  const tokens = createAccessTokens({
    secret: settings.JWT_SECRET,
    issuer: settings.authentication.access.issuer,
    audience: settings.authentication.access.audience,
    lifetimeSeconds: 900,
  });
  const identity = {
    userId: '000000000000000000000001',
    sessionId: '000000000000000000000002',
    purpose: 'onboarding',
    credentialVersion: 1,
    now,
    deadline: new Date(now.getTime() + 900000),
  };
  const bearer = tokens.issue(identity).accessToken;
  const audience = deploymentAudience('test', settings.authentication.access.audience);
  const sign = (id, epoch) => {
    const prepared = prepareRefresh(id, epoch, 0, settings.authentication.refreshKeys, audience);
    return `${prepared.body}.${crypto.createHmac('sha256', settings.authentication.refreshKeys.keys[0].secret).update(refreshMacInput(prepared.body, audience)).digest('base64url')}`;
  };
  await assert.rejects(
    service.complete({}, bearer, sign('000000000000000000000003', 1), '192.0.2.1'),
    { errorCode: 'REFRESH_TOKEN_INVALID' },
  );
  await assert.rejects(service.complete({}, bearer, sign(identity.sessionId, 2), '192.0.2.1'), {
    errorCode: 'REFRESH_TOKEN_INVALID',
  });
  const invalid = sign(identity.sessionId, 1).split('.');
  invalid[6] = Buffer.alloc(32, 9).toString('base64url');
  await assert.rejects(service.complete({}, bearer, invalid.join('.'), '192.0.2.1'), {
    errorCode: 'REFRESH_TOKEN_INVALID',
  });
  const full = tokens.issue({ ...identity, purpose: 'full' }).accessToken;
  await assert.rejects(service.complete({}, full, sign(identity.sessionId, 1), '192.0.2.1'), {
    errorCode: 'ACCESS_TOKEN_INVALID',
  });
  assert.equal(admissions, 3);
});

test('User extensions are absent on P5 identities and validate complete canonical persisted groups without subdocument IDs', () => {
  const base = {
    email: 'synthetic@college.invalid',
    institutionId: '000000000000000000000001',
    emailVerifiedAt: new Date('2030-01-01T00:00:00Z'),
  };
  const fresh = new User(base);
  assert.equal(fresh.education, undefined);
  assert.equal(fresh.privacy, undefined);
  assert.equal(fresh.validateSync(), undefined);
  const completed = new User({
    ...base,
    firstName: 'Synthetic',
    education: { program: null, semester: null, expectedGraduation: null },
    lifestyle: { homeCountry: null, city: null, housing: null, languages: null },
    privacy: profilePrivacyDefaults,
  });
  assert.equal(completed.validateSync(), undefined);
  assert.equal(completed.education.toObject()._id, undefined);
  for (const extension of [
    { education: { program: 'Only partial' } },
    { privacy: {} },
    {
      lifestyle: {
        homeCountry: null,
        city: null,
        housing: null,
        languages: ['English', 'english'],
      },
    },
    { birthday: '2001-02-29' },
  ])
    assert.ok(new User({ ...base, ...extension }).validateSync());
});
