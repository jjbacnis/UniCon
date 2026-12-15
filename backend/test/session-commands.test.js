/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests shared authorization semantics and unmounted Bearer HTTP boundaries without network or databases.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const { Types } = require('mongoose');
const { dispatch } = require('./support/http.cjs');
const { authenticationEnvironment } = require('./support/authentication-config.cjs');
const { parseAuthenticationSettings } = require('../dist/config/authentication');
const { createSessionCommandsRouter } = require('../dist/modules/sessions/session-commands.http');
const { createSessionCommands } = require('../dist/modules/sessions/session-commands.service');
const { createAccessTokens } = require('../dist/modules/auth/access-token');
const { validateSessionAccount } = require('../dist/modules/users/users.auth-facts');
const {
  parseSessionAuthorization,
  requireSessionAccountScope,
} = require('../dist/modules/sessions/sessions.auth-facts');
const { ApplicationError } = require('../dist/shared/errors');
const { errorHandler } = require('../dist/middleware/error-handler');
const { requestContext } = require('../dist/middleware/request-context');
const { revokeSessionInTransaction } = require('../dist/modules/sessions/session-revocation');
const settings = parseAuthenticationSettings(
  authenticationEnvironment(),
  'test',
  'synthetic-command-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
);
const sid = new Types.ObjectId().toHexString(),
  uid = new Types.ObjectId().toHexString();
function harness(service) {
  const app = express();
  app.use(requestContext);
  app.use(
    '/api/sessions',
    createSessionCommandsRouter({ service, environment: 'test', browser: settings.browser }),
  );
  app.use(errorHandler);
  return app;
}
test('raw claimed identity cannot bypass Access cryptography or cause any current-state lookup', async () => {
  const tokens = createAccessTokens({
    secret: 'synthetic-command-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ...settings.access,
    lifetimeSeconds: 900,
  });
  const service = createSessionCommands({
    connection: {
      db: {
        collection() {
          throw Error('No query expected');
        },
      },
    },
    environment: 'test',
    tokens,
    transactions: {},
    keys: settings.refreshKeys,
    accessAudience: settings.access.audience,
    maxActiveSessions: 20,
  });
  for (const accessToken of [{ sub: uid, sid, purpose: 'full', credentialVersion: 1 }, 'invalid'])
    await assert.rejects(
      service.revoke({ accessToken, targetId: sid }),
      (error) => error.errorCode === 'ACCESS_TOKEN_MALFORMED',
    );
});
test('Bearer HTTP commands do not require browser context; only trusted context offers lazy cookie input', async () => {
  const seen = [];
  const app = harness({
    revoke: async (input) => {
      seen.push(input);
      return { clearCookie: false };
    },
    revokeOthers: async () => {},
  });
  for (const headers of [
    {},
    { origin: 'https://untrusted.unicon.example', 'x-unicon-client': 'web' },
    { origin: settings.browser.origins[0] },
  ]) {
    const response = await dispatch(app, {
      method: 'DELETE',
      url: `/api/sessions/${sid}`,
      headers: { ...headers, authorization: 'Bearer fixture' },
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers['set-cookie'], undefined);
    assert.equal(seen.at(-1).readSelfCookie, undefined);
    assert.equal(response.headers['cache-control'], 'private, no-store');
  }
  await dispatch(app, {
    method: 'DELETE',
    url: `/api/sessions/${sid}`,
    headers: {
      authorization: 'Bearer fixture',
      origin: settings.browser.origins[0],
      'x-unicon-client': 'web',
    },
  });
  assert.equal(typeof seen.at(-1).readSelfCookie, 'function');
});
test('strict absent-body and envelope checks precede service execution across media types', async () => {
  let calls = 0;
  const app = harness({
    revoke: async () => {
      calls++;
      return { clearCookie: false };
    },
    revokeOthers: async () => {
      calls++;
    },
  });
  for (const method of ['DELETE', 'POST'])
    for (const type of ['application/json', 'text/plain', 'application/octet-stream']) {
      const response = await dispatch(app, {
        method,
        url: method === 'DELETE' ? `/api/sessions/${sid}` : '/api/sessions/revoke-others',
        body: '{}',
        headers: { authorization: 'Bearer fixture', 'content-type': type },
      });
      assert.equal(response.status, 400);
      assert.equal(response.headers['set-cookie'], undefined);
    }
  assert.equal(
    (
      await dispatch(app, {
        method: 'DELETE',
        url: `/api/sessions/${sid}?unexpected=1`,
        headers: { authorization: 'Bearer fixture' },
      })
    ).status,
    400,
  );
  assert.equal(calls, 0);
});
test('clearing follows only confirmed self instruction; service errors produce no cookie write', async () => {
  const headers = {
    authorization: 'Bearer fixture',
    origin: settings.browser.origins[0],
    'x-unicon-client': 'web',
  };
  const success = await dispatch(
    harness({ revoke: async () => ({ clearCookie: true }), revokeOthers: async () => {} }),
    { method: 'DELETE', url: `/api/sessions/${sid}`, headers },
  );
  const noContext = await dispatch(
    harness({ revoke: async () => ({ clearCookie: true }), revokeOthers: async () => {} }),
    { method: 'DELETE', url: `/api/sessions/${sid}`, headers: { authorization: 'Bearer fixture' } },
  );
  assert.equal(noContext.status, 204);
  assert.equal(noContext.headers['set-cookie'], undefined);
  assert.equal(success.status, 204);
  assert.ok(success.headers['set-cookie']);
  const failure = await dispatch(
    harness({
      revoke: async () => {
        throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
      },
      revokeOthers: async () => {},
    }),
    { method: 'DELETE', url: `/api/sessions/${sid}`, headers },
  );
  assert.equal(failure.status, 503);
  assert.equal(failure.headers['set-cookie'], undefined);
});
test('shared account/Session validators retain ordinary inactive, epoch and onboarding denials', () => {
  const now = new Date('2035-01-01T00:00:00.000Z'),
    id = new Types.ObjectId(uid);
  for (const status of ['suspended', 'deleted'])
    assert.throws(() =>
      validateSessionAccount(
        {
          _id: id,
          email: 'fixture@college.invalid',
          status,
          admin: false,
          onboardingCompletedAt: now,
        },
        id,
        now,
      ),
    );
  assert.throws(
    () => requireSessionAccountScope({ scope: 'full' }, { onboardingCompletedAt: null }),
    (error) => error.errorCode === 'ONBOARDING_REQUIRED',
  );
  const row = {
    _id: new Types.ObjectId(sid),
    userId: id,
    scope: 'onboarding',
    credentialVersion: 2,
    createdAt: new Date(now - 1000),
    lastActiveAt: now,
    idleExpiresAt: new Date(+now + 1000),
    onboardingExpiresAt: new Date(+now + 1000),
    managementAllowedAt: now,
    revokedAt: null,
    observedAt: now,
  };
  assert.throws(
    () =>
      parseSessionAuthorization(row, {
        sub: uid,
        sid,
        purpose: 'onboarding',
        credentialVersion: 1,
      }),
    (error) => error.errorCode === 'ACCESS_TOKEN_INVALID',
  );
});
test('self operation deadline is part of the actual guarded Session mutation, without changing other callers', async () => {
  const now = new Date('2035-01-01T00:00:00.000Z'),
    deadline = new Date(+now + 1000);
  const row = {
    _id: new Types.ObjectId(sid),
    userId: new Types.ObjectId(uid),
    scope: 'full',
    credentialVersion: 1,
    mutationVersion: 1,
    createdAt: new Date(now - 1000),
    idleExpiresAt: new Date(+now + 86400000),
    onboardingExpiresAt: null,
    revokedAt: null,
    revocationReason: null,
    observedAt: now,
  };
  let predicate;
  await revokeSessionInTransaction({
    connection: {
      readyState: 1,
      db: {
        collection: () => ({
          aggregate: () => ({ toArray: async () => [row] }),
          findOneAndUpdate: async (filter) => {
            predicate = filter;
            return { _id: row._id, revokedAt: now };
          },
        }),
      },
    },
    session: { inTransaction: () => true },
    userId: row.userId,
    sessionId: row._id,
    reason: 'userRevoked',
    observedAt: now,
    environment: 'production',
    authorizationDeadline: deadline,
  });
  assert.ok(
    predicate.$expr.$and.some((entry) => entry.$gt?.[0] === deadline && entry.$gt?.[1] === '$$NOW'),
  );
});
