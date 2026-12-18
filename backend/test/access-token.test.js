/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves strict P5 JWT validation, narrow authorization projections and middleware isolation without sockets.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const jwt = require('jsonwebtoken');
const express = require('express');
const { Types } = require('mongoose');
const { createAccessTokens } = require('../dist/modules/auth/access-token');
const {
  createSessionAuthorization,
  sessionAuthProjection,
  applicableSessionDeadline,
} = require('../dist/modules/sessions/sessions.auth-facts');
const { sessionAccountProjection } = require('../dist/modules/users/users.auth-facts');
const { createSessionAuthenticate } = require('../dist/middleware/session-authenticate');
const {
  requireFullSession,
  requireOtherSessionManagement,
} = require('../dist/middleware/session-scope');
const requireAdmin = require('../dist/middleware/require-admin');
const { errorHandler } = require('../dist/middleware/error-handler');
const { dispatch } = require('./support/http.cjs');
const secret = 'synthetic-access-only-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const config = { secret, issuer: 'unicon:test', audience: 'unicon:web:test', lifetimeSeconds: 900 };
const now = new Date('2035-01-01T12:00:00.500Z'),
  seconds = Math.floor(now.getTime() / 1000);
const userId = '000000000000000000000001',
  sid = '000000000000000000000002';
const claims = (patch = {}) => ({
  sub: userId,
  sid,
  purpose: 'full',
  credentialVersion: 1,
  iss: config.issuer,
  aud: config.audience,
  iat: seconds,
  exp: seconds + 900,
  ...patch,
});
const signed = (payload, key = secret, options = {}) =>
  jwt.sign(payload, key, { algorithm: 'HS256', ...options });
const tokens = createAccessTokens(config);
function current(scope = 'full', admin = false) {
  return {
    actor: { id: userId, email: 'synthetic@college.invalid', status: 'active', admin },
    now,
    session: {
      id: sid,
      userId,
      scope,
      credentialVersion: 1,
      observedAt: now,
      createdAt: new Date(now.getTime() - 86400001),
      lastActiveAt: now,
      idleExpiresAt: new Date(now.getTime() + 86400000),
      onboardingExpiresAt: null,
      managementAllowedAt: new Date(now.getTime() - 1),
      revokedAt: null,
    },
  };
}
function harness(snapshot = current()) {
  let loads = 0,
    touches = 0;
  const auth = {
    load: async () => {
      loads++;
      return snapshot;
    },
    touch: async () => {
      touches++;
    },
  };
  const app = express();
  app.use(createSessionAuthenticate(tokens, auth));
  app.get('/me', (req, res) =>
    res.json({ success: true, data: { id: req.actor.id, scope: req.authSession.scope } }),
  );
  app.get('/resource', requireFullSession, (_req, res) => res.json({ success: true }));
  app.get('/admin', requireFullSession, requireAdmin, (_req, res) => res.json({ success: true }));
  app.get('/manage', requireOtherSessionManagement, (_req, res) => res.json({ success: true }));
  app.use(errorHandler);
  return { app, counts: () => ({ loads, touches }) };
}
test('issuer emits only exact claims, HS256 and bounded integer expiration/expiresIn', () => {
  const issued = tokens.issue({
    userId,
    sessionId: sid,
    purpose: 'full',
    credentialVersion: 1,
    now,
    deadline: new Date(now.getTime() + 86400000),
  });
  assert.equal(issued.expiresIn, 899);
  const atEpoch = tokens.issue({
    userId,
    sessionId: sid,
    purpose: 'full',
    credentialVersion: 1,
    now: new Date(0),
    deadline: new Date(900000),
  });
  assert.equal(tokens.verify(atEpoch.accessToken).iat, 0);
  const decoded = tokens.verify(issued.accessToken);
  assert.deepEqual(decoded, claims());
  assert.equal(jwt.decode(issued.accessToken, { complete: true }).header.alg, 'HS256');
  const short = tokens.issue({
    userId,
    sessionId: sid,
    purpose: 'onboarding',
    credentialVersion: 2,
    now,
    deadline: new Date(now.getTime() + 10500),
  });
  assert.equal(short.expiresIn, 10);
  assert.equal(tokens.verify(short.accessToken).exp, seconds + 11);
  assert.throws(
    () =>
      tokens.issue({
        userId,
        sessionId: sid,
        purpose: 'full',
        credentialVersion: 1,
        now,
        deadline: new Date(now.getTime() + 100),
      }),
    (error) => error.errorCode === 'SESSION_EXPIRED',
  );
});
test('mandatory claims, unknown mutable/legacy claims and types are strict without coercion', () => {
  for (const field of Object.keys(claims())) {
    const body = claims();
    delete body[field];
    if (field === 'iat') {
      assert.throws(() => tokens.verify(signed(body, secret, { noTimestamp: true })));
    } else assert.throws(() => tokens.verify(signed(body)));
  }
  for (const patch of [
    { admin: true },
    { status: 'active' },
    { email: 'synthetic@college.invalid' },
    { id: userId },
    { nbf: seconds },
    { credentialVersion: '1' },
    { credentialVersion: 0 },
    { credentialVersion: 0x100000000 },
    { purpose: 'admin' },
    { sub: 'A'.repeat(24) },
    { sid: 'unknown' },
    { iat: -1 },
    { iat: 1.5 },
  ])
    assert.throws(() => tokens.verify(signed(claims(patch))));
});
test('signature, HS256, exact issuer/audience and maximum lifetime are enforced even on signed tokens', () => {
  for (const token of [
    signed(claims(), 'synthetic-wrong-secret'),
    signed(claims(), secret, { algorithm: 'HS384' }),
    signed(claims({ iss: 'wrong' })),
    signed(claims({ aud: 'wrong' })),
    signed(claims({ exp: seconds + 901 })),
    signed(claims({ exp: seconds })),
  ])
    assert.throws(
      () => tokens.verify(token),
      (error) => error.errorCode === 'ACCESS_TOKEN_INVALID',
    );
  assert.throws(() =>
    tokens.verify(signed(claims(), secret, { header: { kid: 'untrusted-key' } })),
  );
});
test('malformed/noncanonical data is distinct from a verified expired token and future iat has no leeway', () => {
  for (const token of [
    'not-a-token',
    'a.b.c',
    'x'.repeat(8193),
    signed(claims()) + '=',
    signed(claims()) + '\n',
  ])
    assert.throws(
      () => tokens.verify(token),
      (error) => error.errorCode === 'ACCESS_TOKEN_MALFORMED',
    );
  const expired = tokens.verify(signed(claims({ iat: seconds - 901, exp: seconds - 1 })));
  assert.throws(
    () => tokens.assertTime(expired, now),
    (error) => error.errorCode === 'ACCESS_TOKEN_EXPIRED',
  );
  assert.throws(
    () =>
      tokens.verify(
        signed(claims({ iat: seconds - 901, exp: seconds - 1 }), 'synthetic-wrong-key'),
      ),
    (error) => error.errorCode === 'ACCESS_TOKEN_INVALID',
  );
  assert.throws(
    () =>
      tokens.assertTime(
        tokens.verify(signed(claims({ iat: seconds + 1, exp: seconds + 900 }))),
        now,
      ),
    (error) => error.errorCode === 'ACCESS_TOKEN_INVALID',
  );
  tokens.assertTime(tokens.verify(signed(claims())), now);
});
test('full retained onboarding deadline is historical and does not shorten Access JWT issuance', () => {
  assert.throws(() => applicableSessionDeadline(current('onboarding').session));
  const snapshot = current();
  snapshot.session.onboardingExpiresAt = new Date(now.getTime() - 1);
  assert.equal(
    applicableSessionDeadline(snapshot.session).getTime(),
    snapshot.session.idleExpiresAt.getTime(),
  );
  assert.equal(
    tokens.issue({
      userId,
      sessionId: sid,
      purpose: 'full',
      credentialVersion: 1,
      now,
      deadline: applicableSessionDeadline(snapshot.session),
    }).expiresIn,
    899,
  );
});
test('invalid/missing/expired/future credentials never publish context or touch activity', async () => {
  for (const [authorization, code] of [
    [undefined, 'AUTHENTICATION_REQUIRED'],
    ['Bearer malformed', 'ACCESS_TOKEN_MALFORMED'],
    [`Bearer ${signed(claims(), 'wrong-secret')}`, 'ACCESS_TOKEN_INVALID'],
    [`Bearer ${signed(claims({ iat: seconds - 901, exp: seconds - 1 }))}`, 'ACCESS_TOKEN_EXPIRED'],
    [`Bearer ${signed(claims({ iat: seconds + 1 }))}`, 'ACCESS_TOKEN_INVALID'],
  ]) {
    const fixture = harness();
    const result = await dispatch(fixture.app, {
      url: '/me',
      headers: authorization ? { authorization } : {},
    });
    assert.equal(result.body.code, code);
    assert.equal(fixture.counts().touches, 0);
    if (
      code === 'AUTHENTICATION_REQUIRED' ||
      code === 'ACCESS_TOKEN_MALFORMED' ||
      authorization.includes('malformed')
    )
      assert.equal(fixture.counts().loads, 0);
  }
});
test('scope/admin/cooldown gates use matching current contexts and never legacy JWT permissions', async () => {
  const restricted = harness(current('onboarding', true));
  const headers = { authorization: `Bearer ${signed(claims({ purpose: 'onboarding' }))}` };
  assert.equal((await dispatch(restricted.app, { url: '/me', headers })).status, 200);
  for (const url of ['/resource', '/admin'])
    assert.equal(
      (await dispatch(restricted.app, { url, headers })).body.code,
      'ONBOARDING_REQUIRED',
    );
  assert.equal(
    (await dispatch(restricted.app, { url: '/manage', headers })).body.code,
    'SESSION_MANAGEMENT_RESTRICTED',
  );
  const full = harness(current('full', false)),
    bearer = { authorization: `Bearer ${signed(claims())}` };
  assert.equal(
    (await dispatch(full.app, { url: '/admin', headers: bearer })).body.code,
    'ADMIN_REQUIRED',
  );
  assert.equal((await dispatch(full.app, { url: '/manage', headers: bearer })).status, 200);
  const app = express();
  app.get('/bad-wiring', requireFullSession);
  app.use(errorHandler);
  assert.equal((await dispatch(app, { url: '/bad-wiring' })).body.code, 'INTERNAL_ERROR');
});
test('current-facts loader projects only authorization fields, loads once and skips not-due activity', async () => {
  const snapshot = current();
  let sessionReads = 0,
    userReads = 0,
    writes = 0;
  const row = {
    _id: new Types.ObjectId(sid),
    userId: new Types.ObjectId(userId),
    scope: 'full',
    credentialVersion: 1,
    createdAt: snapshot.session.createdAt,
    lastActiveAt: now,
    idleExpiresAt: snapshot.session.idleExpiresAt,
    onboardingExpiresAt: new Date(now.getTime() - 1),
    managementAllowedAt: snapshot.session.managementAllowedAt,
    revokedAt: null,
    observedAt: now,
  };
  const connection = {
    readyState: 1,
    db: {
      collection(name) {
        return name === 'sessions'
          ? {
              listIndexes: () => ({
                toArray: async () => [
                  { name: '_id_', key: { _id: 1 } },
                  {
                    name: 'session_user_active',
                    key: { userId: 1, revokedAt: 1, idleExpiresAt: 1 },
                  },
                  { name: 'session_user_created', key: { userId: 1, createdAt: 1 } },
                ],
              }),
              aggregate: (pipeline) => {
                sessionReads++;
                assert.deepEqual(pipeline[1].$project, sessionAuthProjection);
                return { toArray: async () => [row] };
              },
              updateOne: async () => {
                writes++;
                return { modifiedCount: 1 };
              },
            }
          : {
              findOne: async (_query, options) => {
                userReads++;
                assert.deepEqual(options.projection, sessionAccountProjection);
                return {
                  _id: new Types.ObjectId(userId),
                  email: 'synthetic@college.invalid',
                  status: 'active',
                  admin: false,
                  onboardingCompletedAt: new Date(1),
                };
              },
            };
      },
    },
  };
  const auth = createSessionAuthorization({
    connection,
    environment: 'test',
    activityUpdateSeconds: 300,
    testClock: () => now,
  });
  const state = await auth.load(claims());
  assert.equal(await auth.touch(state, claims()), false);
  assert.equal(sessionReads, 1);
  assert.equal(userReads, 1);
  assert.equal(writes, 0);
  connection.db.collection = () => {
    throw new Error('sensitive driver sentinel');
  };
  await assert.rejects(
    auth.load(claims()),
    (error) =>
      error.errorCode === 'AUTHENTICATION_UNAVAILABLE' && !error.message.includes('sentinel'),
  );
  for (const field of [
    'currentTokenDigest',
    'currentRefreshKeyId',
    'recentConsumptions',
    'lastRotatedAt',
    'lastRefreshedAt',
  ])
    assert.equal(field in sessionAuthProjection, false);
  for (const field of [
    'hashed_password',
    'qrToken',
    'firstName',
    'lastName',
    'avatarUrl',
    'sessionMutationVersion',
  ])
    assert.equal(field in sessionAccountProjection, false);
});
test('factory configuration is injected/import-safe and test clocks cannot reach production', () => {
  assert.throws(() => createAccessTokens({ ...config, lifetimeSeconds: 901 }));
  assert.throws(() => createAccessTokens({ ...config, secret: 'short' }));
  assert.ok(
    createSessionAuthorization({ connection: {}, environment: 'test', activityUpdateSeconds: 300 }),
  );
  assert.throws(() =>
    createSessionAuthorization({
      connection: {},
      environment: 'production',
      activityUpdateSeconds: 300,
      testClock: () => now,
    }),
  );
});
