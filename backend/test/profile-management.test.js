/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves Bearer-only profile transport boundaries and independent raw-token verification.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const { createProfileRouter } = require('../dist/modules/users/users.profile.http');
const { createProfileManagement } = require('../dist/modules/users/users.profile.service');
const { createAccessTokens } = require('../dist/modules/auth/access-token');
const { errorHandler } = require('../dist/middleware/error-handler');
const { requestContext } = require('../dist/middleware/request-context');
const { ApplicationError } = require('../dist/shared/errors');
const { dispatch } = require('./support/http.cjs');
const { createBrowserCors } = require('../dist/middleware/browser-security');
const { applicationSettings } = require('./support/authentication-config.cjs');
function harness(patch) {
  const app = express();
  app.use(requestContext);
  app.use(createBrowserCors(applicationSettings().authentication.browser));
  app.use('/api/users', createProfileRouter({ service: { patch } }));
  app.use(errorHandler);
  return app;
}
const send = (app, overrides = {}) =>
  dispatch(app, {
    method: 'PATCH',
    url: '/api/users/me',
    headers: { authorization: 'Bearer raw-token' },
    body: '{"bio":"  Synthetic  "}',
    ...overrides,
  });
test('profile HTTP passes normalized fields and raw Bearer without requiring browser/cookie context', async () => {
  const calls = [];
  const app = harness(async (...args) => {
    calls.push(args);
    return { id: 'synthetic' };
  });
  for (const extra of [
    {},
    { origin: 'null' },
    { cookie: 'unicon-refresh-dev=x; unicon-refresh-dev=y' },
  ]) {
    const reply = await send(app, { headers: { authorization: 'Bearer raw-token', ...extra } });
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.body, { success: true, data: { id: 'synthetic' } });
    assert.equal(reply.headers['set-cookie'], undefined);
    assert.equal(reply.headers['cache-control'], 'private, no-store');
  }
  assert.deepEqual(calls, Array(3).fill([{ bio: 'Synthetic' }, 'raw-token']));
});
test('profile parser/schema/envelope/Bearer failures never delegate or mutate cookies', async () => {
  let calls = 0;
  const app = harness(async () => {
    calls++;
  });
  for (const [options, code] of [
    [{ headers: {} }, 'AUTHENTICATION_REQUIRED'],
    [{ headers: { authorization: 'Basic x' } }, 'ACCESS_TOKEN_MALFORMED'],
    [{ headers: { 'content-type': 'text/plain' } }, 'UNSUPPORTED_MEDIA_TYPE'],
    [{ body: '{' }, 'INVALID_JSON'],
    [{ body: '{}' }, 'VALIDATION_ERROR'],
    [{ body: '{"admin":true}' }, 'VALIDATION_ERROR'],
    [{ body: '{"education.program":"x"}' }, 'VALIDATION_ERROR'],
    [{ body: '{"privacy":{"fields":{}}}' }, 'VALIDATION_ERROR'],
    [{ url: '/api/users/me?x=1' }, 'VALIDATION_ERROR'],
    [{ body: JSON.stringify({ bio: 'x'.repeat(9000) }) }, 'PAYLOAD_TOO_LARGE'],
    [
      { headers: { 'content-type': 'application/json; charset=iso-8859-1' } },
      'UNSUPPORTED_BODY_ENCODING',
    ],
  ]) {
    const reply = await send(app, options);
    assert.equal(reply.body.code, code, JSON.stringify(reply.body));
    assert.equal(reply.headers['set-cookie'], undefined);
    assert.equal(reply.headers['cache-control'], 'private, no-store');
  }
  assert.equal(calls, 0);
});
test('profile preflight does no work and committed-service errors never mutate cookies', async () => {
  let calls = 0;
  const app = harness(async () => {
    calls++;
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  });
  const reply = await dispatch(app, {
    method: 'OPTIONS',
    url: '/api/users/me',
    headers: {
      origin: 'http://localhost:5173',
      'access-control-request-method': 'PATCH',
      'access-control-request-headers': 'Authorization, Content-Type',
    },
  });
  assert.equal(reply.status, 204);
  assert.equal(calls, 0);
  const failed = await send(app);
  assert.equal(failed.status, 503);
  assert.equal(failed.headers['set-cookie'], undefined);
});
test('profile service cryptographically verifies raw tokens before any transaction or database work', async () => {
  const tokens = createAccessTokens({
    secret: 'synthetic-profile-unit-key-xxxxxxxxxxxxxxxxxxxxxxxxxxxx',
    issuer: 'test',
    audience: 'test',
    lifetimeSeconds: 900,
  });
  let calls = 0;
  const service = createProfileManagement({
    connection: {},
    environment: 'test',
    tokens,
    transactions: {
      withTransaction: () => {
        calls++;
        assert.fail('untrusted authority');
      },
    },
  });
  for (const raw of [
    undefined,
    { sub: '000000000000000000000001', purpose: 'full' },
    'synthetic',
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.eA',
  ])
    await assert.rejects(service.patch({ bio: 'Synthetic' }, raw), (error) =>
      /ACCESS_TOKEN/.test(error.errorCode),
    );
  assert.equal(calls, 0);
});
