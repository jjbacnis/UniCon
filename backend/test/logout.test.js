/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests cleanup policy, duplicate-safe cookies and absent-body/error boundaries without sockets.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const express = require('express');
const crypto = require('node:crypto');
const { Types, mongo } = require('mongoose');
const { dispatch } = require('./support/http.cjs');
const { authenticationEnvironment } = require('./support/authentication-config.cjs');
const { parseAuthenticationSettings } = require('../dist/config/authentication');
const {
  createLogoutRouter,
  readLogoutCredential,
} = require('../dist/modules/auth/auth.logout.http');
const { createLogoutService } = require('../dist/modules/auth/auth.logout.service');
const { requireLogoutUser } = require('../dist/modules/users/users.logout-policy');
const { requireActiveAccount } = require('../dist/shared/authorization');
const { createDatabaseClock } = require('../dist/shared/database/database-clock');
const { createTransactionCoordinator } = require('../dist/shared/database/transaction-coordinator');
const { createBrowserCors } = require('../dist/middleware/browser-security');
const { errorHandler, bodyParserErrorHandler } = require('../dist/middleware/error-handler');
const { requestContext } = require('../dist/middleware/request-context');
const { ApplicationError } = require('../dist/shared/errors');
const {
  prepareRefresh,
  refreshMacInput,
  deploymentAudience,
} = require('../dist/modules/sessions/refresh-credential');
const settings = parseAuthenticationSettings(
  authenticationEnvironment(),
  'test',
  'synthetic-logout-jwt-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
);
const now = new Date('2035-01-01T00:00:00.000Z');
const name = 'unicon-refresh-dev';
const browserHeaders = { origin: settings.browser.origins[0], 'x-unicon-client': 'web' };
function harness(logout = async () => {}, production = false, parsed = false) {
  const app = express();
  const browser = production
    ? {
        ...settings.browser,
        apiOrigin: 'https://api.unicon.example',
        origins: ['https://app.unicon.example'],
      }
    : settings.browser;
  app.use(requestContext);
  app.use(createBrowserCors(browser));
  if (parsed) app.use(express.json());
  app.use(
    '/api/auth',
    createLogoutRouter({
      service: { logout },
      environment: production ? 'production' : 'test',
      browser,
    }),
  );
  app.use(bodyParserErrorHandler);
  app.use(errorHandler);
  return app;
}
test('cookie reader never selects first/last duplicate across joined or separate headers and bounds raw input', () => {
  const read = (value, rawHeaders = []) =>
    readLogoutCredential({ headers: { cookie: value }, rawHeaders }, name);
  assert.equal(read(`${name}=candidate`), 'candidate');
  for (const value of [
    `${name}=first; ${name}=last`,
    `${name}=same; ${name}=same`,
    `${name}; ${name}=valid`,
    `${name}=`,
    `${name}=${'x'.repeat(257)}`,
    'x'.repeat(16385),
  ])
    assert.equal(read(value), undefined);
  assert.equal(read('ignored', ['Cookie', `${name}=first`, 'Cookie', `${name}=last`]), undefined);
  assert.equal(read(`unrelated=x; ${name}=valid`), 'valid');
});
test('cleanup User policy accepts known statuses without weakening ordinary account eligibility', () => {
  const facts = {
    _id: new Types.ObjectId(),
    email: 'synthetic@college.invalid',
    status: 'active',
    admin: false,
    emailVerifiedAt: now,
    institutionId: new Types.ObjectId(),
    onboardingCompletedAt: null,
  };
  for (const status of ['active', 'suspended', 'deleted']) {
    assert.equal(requireLogoutUser({ ...facts, status }, now), undefined);
    if (status !== 'active')
      assert.throws(() => requireActiveAccount({ ...facts, id: facts._id.toHexString(), status }));
  }
  for (const patch of [
    { status: 'unknown' },
    { admin: 'true' },
    { email: 'Wrong@college.invalid' },
    { emailVerifiedAt: undefined },
    { onboardingCompletedAt: undefined },
    { institutionId: 'invalid' },
  ])
    assert.throws(
      () => requireLogoutUser({ ...facts, ...patch }, now),
      (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
    );
});
test('logout Origin/client/body/query guards precede business work and reject unsupported-media body bypasses', async () => {
  let calls = 0;
  const app = harness(async () => {
    calls++;
  });
  const cases = [
    { headers: {} },
    { headers: { origin: browserHeaders.origin } },
    ...[
      'application/json',
      'text/plain',
      'application/xml',
      'application/x-www-form-urlencoded',
      'application/octet-stream',
    ].map((type) => ({ headers: { ...browserHeaders, 'content-type': type }, body: '{}' })),
    {
      headers: { ...browserHeaders, 'content-length': '0', 'content-type': 'text/plain' },
      body: 'hidden',
    },
    { headers: { ...browserHeaders, 'transfer-encoding': 'chunked' } },
    { headers: browserHeaders, url: '/api/auth/logout?unexpected=1' },
  ];
  for (const entry of cases) {
    const response = await dispatch(app, { method: 'POST', url: '/api/auth/logout', ...entry });
    assert.ok([400, 403].includes(response.status));
    assert.equal(response.headers['set-cookie'], undefined);
    assert.equal(response.headers['cache-control'], 'private, no-store');
  }
  assert.equal(calls, 0);
  const parsed = harness(
    async () => {
      calls++;
    },
    false,
    true,
  );
  const response = await dispatch(parsed, {
    method: 'POST',
    url: '/api/auth/logout',
    headers: browserHeaders,
    body: '{}',
  });
  assert.equal(response.status, 400);
  assert.equal(calls, 0);
});
test('success clears only configured cookie after resolved service; duplicates are passed as invalid with no chosen credential', async () => {
  const credentials = [];
  const app = harness(async (raw) => {
    credentials.push(raw);
  });
  for (const cookie of [undefined, `${name}=first; ${name}=second`]) {
    const response = await dispatch(app, {
      method: 'POST',
      url: '/api/auth/logout',
      headers: { ...browserHeaders, 'content-type': 'text/plain', ...(cookie ? { cookie } : {}) },
    });
    assert.equal(response.status, 204);
    assert.match(
      String(response.headers['set-cookie']),
      /unicon-refresh-dev=; Path=\/; Expires=.*HttpOnly; SameSite=Strict/,
    );
    assert.equal(response.body, undefined);
  }
  assert.deepEqual(credentials, [undefined, undefined]);
  const production = await dispatch(
    harness(async () => {}, true),
    {
      method: 'POST',
      url: '/api/auth/logout',
      headers: { ...browserHeaders, origin: 'https://app.unicon.example' },
    },
  );
  assert.match(String(production.headers['set-cookie']), /^__Host-unicon-refresh=;/);
  assert.match(String(production.headers['set-cookie']), /; Secure;/);
  assert.doesNotMatch(String(production.headers['set-cookie']), /Domain=|Max-Age=/);
});
test('storage/uncertain service failure produces safe error without cookie clearing', async () => {
  const response = await dispatch(
    harness(async () => {
      throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
    }),
    { method: 'POST', url: '/api/auth/logout', headers: browserHeaders },
  );
  assert.equal(response.status, 503);
  assert.equal(response.headers['set-cookie'], undefined);
  assert.equal(response.body.code, 'AUTHENTICATION_UNAVAILABLE');
});
test('logout MAC validation precedes Session lookup and malformed/unknown credentials need no storage', async () => {
  let timeSamples = 0;
  const connection = {
    readyState: 1,
    db: {
      aggregate: () => {
        timeSamples++;
        return { toArray: async () => [{ now }] };
      },
      collection: () => {
        throw Error('Target lookup must not occur');
      },
    },
  };
  const service = createLogoutService({
    connection,
    environment: 'test',
    keys: settings.refreshKeys,
    accessAudience: settings.access.audience,
    transactions: {},
  });
  const audience = deploymentAudience('test', settings.access.audience);
  const candidate = prepareRefresh(
    new Types.ObjectId().toHexString(),
    1,
    0,
    settings.refreshKeys,
    audience,
  );
  const badMac = Buffer.alloc(32).toString('base64url');
  await service.logout(`${candidate.body}.${badMac}`);
  assert.equal(timeSamples, 1);
  const unknown = candidate.body.replace(`.${candidate.keyId}.`, '.unknown.');
  await service.logout(`${unknown}.${badMac}`);
  await service.logout(undefined);
  await service.logout('invalid');
  assert.equal(timeSamples, 1);
  const key = settings.refreshKeys.keys[0];
  const valid = `${candidate.body}.${crypto.createHmac('sha256', key.secret).update(refreshMacInput(candidate.body, audience)).digest('base64url')}`;
  await assert.rejects(
    service.logout(valid),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
});
test('database clock uses collectionless Mongo time and fails on invalid time or production override', async () => {
  let pipeline;
  const clock = createDatabaseClock({
    connection: {
      readyState: 1,
      db: {
        aggregate: (value) => {
          pipeline = value;
          return { toArray: async () => [{ now }] };
        },
      },
    },
    environment: 'test',
  });
  assert.equal(await clock.sample(), now);
  assert.deepEqual(pipeline, [{ $documents: [{}] }, { $project: { _id: 0, now: '$$NOW' } }]);
  assert.throws(() =>
    createDatabaseClock({ connection: {}, environment: 'production', testClock: () => now }),
  );
  await assert.rejects(
    createDatabaseClock({
      connection: { readyState: 1, db: {} },
      environment: 'test',
      testClock: () => new Date(NaN),
    }).sample(),
  );
});
test('shared coordinator repeats only ambiguous commit and never replays its callback on unresolved commit', async () => {
  for (const unresolved of [false, true]) {
    let work = 0,
      commits = 0,
      active = false;
    const session = {
      startTransaction() {
        active = true;
      },
      inTransaction: () => active,
      async commitTransaction() {
        active = false;
        commits++;
        if (unresolved || commits === 1) {
          const error = new mongo.MongoServerError({
            code: 91,
            errmsg: 'synthetic uncertain commit',
          });
          error.addErrorLabel('UnknownTransactionCommitResult');
          throw error;
        }
      },
      async abortTransaction() {
        active = false;
      },
      async endSession() {},
    };
    const coordinator = createTransactionCoordinator({
      connection: { startSession: async () => session },
      settings: { maxTransactionAttempts: 2, maxCommitAttempts: 3, maxTimeMs: 5000 },
    });
    const operation = coordinator.withTransaction(async () => {
      work++;
      return 'safe';
    });
    if (unresolved)
      await assert.rejects(operation, (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE');
    else assert.equal(await operation, 'safe');
    assert.equal(work, 1);
    assert.ok(commits >= 2);
  }
});
