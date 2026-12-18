/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves cleanup logout, authenticated targeting and commit/cookie boundaries in an owned replica set and HTTP harness.
 */
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { once } = require('node:events');
const express = require('express');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { authenticationEnvironment } = require('../support/authentication-config.cjs');
const { parseAuthenticationSettings } = require('../../dist/config/authentication');
const {
  createTransactionCoordinator,
} = require('../../dist/shared/database/transaction-coordinator');
const { createDatabaseClock } = require('../../dist/shared/database/database-clock');
const { operationalDefaults } = require('../../dist/shared/rate-limit/rate-limit.policies');
const { createRateLimitService } = require('../../dist/shared/rate-limit/rate-limit.service');
const {
  ensureRateLimitIndexes,
  stateCollectionName,
  quotaCollectionName,
} = require('../../dist/shared/rate-limit/rate-limit.model');
const { ensureSessionIndexes } = require('../../dist/modules/sessions/sessions.model');
const {
  ensureEmailIndexes,
  securityEventsCollection,
  deliveriesCollection,
} = require('../../dist/shared/email/email-delivery.model');
const { createSessionService } = require('../../dist/modules/sessions/sessions.service');
const { createRefreshService } = require('../../dist/modules/sessions/refresh.service');
const { createSessionAuthorization } = require('../../dist/modules/sessions/sessions.auth-facts');
const { createLogoutService } = require('../../dist/modules/auth/auth.logout.service');
const { createLogoutRouter } = require('../../dist/modules/auth/auth.logout.http');
const { createBrowserCors } = require('../../dist/middleware/browser-security');
const { requestContext } = require('../../dist/middleware/request-context');
const { errorHandler } = require('../../dist/middleware/error-handler');
const protocol = require('../../dist/modules/sessions/refresh-credential');
const User = require('../../dist/modules/users/users.model');
const context = useTestDatabase();
const jwtSecret = 'synthetic-logout-jwt-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const variables = authenticationEnvironment();
const settings = parseAuthenticationSettings(variables, 'test', jwtSecret);
const epoch = Date.parse('2035-01-01T00:00:00.000Z');
let clock = epoch;
const db = () => mongoose.connection.db;
const users = () => db().collection('users');
const sessions = () => db().collection('sessions', { promoteBuffers: true });
const transactions = createTransactionCoordinator({
  connection: mongoose.connection,
  settings: {
    maxTransactionAttempts: operationalDefaults.maxTransactionAttempts,
    maxCommitAttempts: operationalDefaults.maxCommitAttempts,
    maxTimeMs: operationalDefaults.maxTimeMs,
  },
});
const creation = createSessionService({
  connection: mongoose.connection,
  environment: 'test',
  settings,
  transactions: { ...transactions, ready: async () => {} },
  testClock: () => new Date(clock),
});
const logout = (overrides = {}) =>
  createLogoutService({
    connection: mongoose.connection,
    environment: 'test',
    keys: settings.refreshKeys,
    accessAudience: settings.access.audience,
    transactions,
    testClock: () => new Date(clock),
    ...overrides,
  });
let currentService, base, legacy, servers;
async function reset() {
  clock = epoch;
  for (const name of [
    'users',
    'sessions',
    stateCollectionName,
    quotaCollectionName,
    securityEventsCollection,
    deliveriesCollection,
  ])
    await db().collection(name).deleteMany({});
  currentService = logout();
}
async function pair(complete = true) {
  const user = {
    _id: new mongoose.Types.ObjectId(),
    email: `${new mongoose.Types.ObjectId()}@college.invalid`,
    status: 'active',
    admin: false,
    emailVerifiedAt: new Date(clock - 1000),
    institutionId: new mongoose.Types.ObjectId(),
    onboardingCompletedAt: complete ? new Date(clock - 500) : null,
  };
  await users().insertOne(user);
  const created = await creation.create({ userId: user._id.toHexString() });
  return {
    user,
    created,
    id: new mongoose.Types.ObjectId(created.id),
    token: created.refreshToken,
  };
}
const load = (fixture) => sessions().findOne({ _id: fixture.id });
const headers = { origin: settings.browser.origins[0], 'x-unicon-client': 'web' };
const cookieName = 'unicon-refresh-dev';
async function request(raw, extras = {}) {
  return fetch(`${base}/api/auth/logout`, {
    method: 'POST',
    headers: {
      ...headers,
      ...(raw === undefined ? {} : { cookie: `${cookieName}=${raw}` }),
      ...extras.headers,
    },
    signal: AbortSignal.timeout(10000),
    ...Object.fromEntries(Object.entries(extras).filter(([key]) => key !== 'headers')),
  });
}
const sign = (candidate, key = settings.refreshKeys.keys[0]) =>
  `${candidate.body}.${crypto
    .createHmac('sha256', key.secret)
    .update(
      protocol.refreshMacInput(
        candidate.body,
        protocol.deploymentAudience('test', settings.access.audience),
      ),
    )
    .digest('base64url')}`;
before(
  async () => {
    await context.ready;
    await User.createCollection();
    await User.createIndexes();
    await ensureSessionIndexes(mongoose.connection);
    const app = express();
    app.use(requestContext);
    app.use(createBrowserCors(settings.browser));
    app.use(
      '/api/auth',
      createLogoutRouter({
        service: { logout: (raw) => currentService.logout(raw) },
        environment: 'test',
        browser: settings.browser,
      }),
    );
    app.use(errorHandler);
    servers = [app, context.app].map((entry) => entry.listen(0, '127.0.0.1'));
    await Promise.all(servers.map((server) => once(server, 'listening')));
    [base, legacy] = servers.map((server) => `http://127.0.0.1:${server.address().port}`);
  },
  { timeout: 20000 },
);
after(async () => {
  for (const server of servers ?? []) {
    server.closeAllConnections();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  }
});

test('cleanup logout is independent of limiter/email infrastructure in both isolated and mounted composition', async () => {
  await reset();
  const fixture = await pair();
  const existing = (await db().listCollections().toArray()).map((entry) => entry.name);
  for (const name of [
    stateCollectionName,
    quotaCollectionName,
    securityEventsCollection,
    deliveriesCollection,
  ])
    assert.equal(existing.includes(name), false);
  const response = await request(fixture.token, {
    headers: { authorization: 'Bearer expired-or-malformed-access-is-irrelevant' },
  });
  assert.equal(response.status, 204);
  assert.ok(response.headers.get('set-cookie'));
  assert.equal((await load(fixture)).revocationReason, 'logout');
  const main = await fetch(`${legacy}/api/auth/logout`, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(3000),
  });
  assert.equal(main.status, 204);
  assert.match(main.headers.get('set-cookie'), /Expires=Thu, 01 Jan 1970/);
  const names = (await db().listCollections().toArray()).map((entry) => entry.name);
  for (const name of [
    stateCollectionName,
    quotaCollectionName,
    securityEventsCollection,
    deliveriesCollection,
  ])
    assert.equal(names.includes(name), false);
});
test('active/suspended/deleted full and onboarding Users can clean up only their credential-proven Session', async () => {
  for (const complete of [true, false])
    for (const status of ['active', 'suspended', 'deleted']) {
      await reset();
      const fixture = await pair(complete),
        other = await creation.create({ userId: fixture.user._id.toHexString() });
      await users().updateOne({ _id: fixture.user._id }, { $set: { status } });
      const response = await request(fixture.token);
      assert.equal(response.status, 204);
      assert.equal(await response.text(), '');
      const first = await load(fixture);
      assert.equal(first.revocationReason, 'logout');
      clock += 1000;
      assert.equal((await request(fixture.token)).status, 204);
      assert.deepEqual(await load(fixture), first);
      assert.equal(
        (await sessions().findOne({ _id: new mongoose.Types.ObjectId(other.id) })).revokedAt,
        null,
      );
      if (status === 'active') {
        const auth = createSessionAuthorization({
          connection: mongoose.connection,
          environment: 'test',
          activityUpdateSeconds: 300,
          testClock: () => new Date(clock),
        });
        await assert.rejects(
          auth.load({
            sub: fixture.user._id.toHexString(),
            sid: fixture.created.id,
            purpose: complete ? 'full' : 'onboarding',
            credentialVersion: 1,
          }),
          (error) => error.errorCode === 'SESSION_REVOKED',
        );
      }
    }
});
test('unknown/malformed required User facts and orphaned Session fail 503 without clearing or revocation', async () => {
  for (const patch of [
    { status: 'unknown' },
    { admin: 'true' },
    { emailVerifiedAt: 'invalid' },
    { institutionId: null },
    { onboardingCompletedAt: undefined },
    { orphan: true },
  ]) {
    await reset();
    const fixture = await pair();
    if (patch.orphan) await users().deleteOne({ _id: fixture.user._id });
    else if (Object.hasOwn(patch, 'onboardingCompletedAt'))
      await users().updateOne({ _id: fixture.user._id }, { $unset: { onboardingCompletedAt: '' } });
    else await users().updateOne({ _id: fixture.user._id }, { $set: patch });
    const response = await request(fixture.token);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal((await response.json()).code, 'AUTHENTICATION_UNAVAILABLE');
    assert.equal((await load(fixture)).revokedAt, null);
  }
});
test('duplicate refresh cookies never select a credential and ordinary missing/invalid credentials safely clear', async () => {
  await reset();
  const first = await pair(),
    second = await pair();
  for (const cookie of [
    `${cookieName}=${first.token}; ${cookieName}=${second.token}`,
    `${cookieName}=${first.token}; ${cookieName}=${first.token}`,
    `${cookieName}=invalid; ${cookieName}=${first.token}`,
  ]) {
    const response = await request(undefined, { headers: { cookie } });
    assert.equal(response.status, 204);
    assert.ok(response.headers.get('set-cookie'));
  }
  assert.equal((await load(first)).revokedAt, null);
  assert.equal((await load(second)).revokedAt, null);
  for (const value of [undefined, 'invalid']) assert.equal((await request(value)).status, 204);
});
test('malformed, bad-MAC, unknown-key and retention-expired credentials do not query target Sessions', async (context) => {
  await reset();
  const fixture = await pair();
  let targets = 0;
  const native = mongoose.mongo.Collection.prototype.aggregate;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'aggregate',
    function (...args) {
      if (this.collectionName === 'sessions') targets++;
      return native.apply(this, args);
    },
  );
  try {
    const parts = fixture.token.split('.');
    parts[6] = Buffer.alloc(32).toString('base64url');
    for (const value of [
      'invalid',
      parts.join('.'),
      fixture.token.replace(`.${settings.refreshKeys.activeKeyId}.`, '.unknown.'),
    ])
      assert.equal((await request(value)).status, 204);
    const retired = {
      activeKeyId: 'new',
      keys: [
        { ...settings.refreshKeys.keys[0], lastSignedAt: new Date(epoch).toISOString() },
        { id: 'new', secret: 'synthetic-new-refresh-key-bbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
      ],
    };
    currentService = logout({ keys: retired });
    clock = epoch + 35 * 86400000 + 1;
    assert.equal((await request(fixture.token)).status, 204);
    assert.equal(targets, 0);
  } finally {
    hook.mock.restore();
  }
  assert.equal((await load(fixture)).revokedAt, null);
});
// Deliberately synthetic: create a current old-key credential AFTER its configured lastSignedAt.
// A correctly operated key rollout would never issue it here. This isolates verifier retention
// from Session expiry; the normal creation helper still enforces the unchanged 30-day idle policy.
async function syntheticActiveRetiredKeyFixture() {
  const cutoff = epoch + 35 * 86400000;
  clock = cutoff - 86400000;
  const fixture = await pair();
  const keys = {
    activeKeyId: 'new',
    keys: [
      { ...settings.refreshKeys.keys[0], lastSignedAt: new Date(epoch).toISOString() },
      { id: 'new', secret: 'synthetic-new-refresh-key-bbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
    ],
  };
  return { fixture, cutoff, keys };
}
async function assertRetentionFixtureActive(fixture, cutoff) {
  const before = await load(fixture);
  assert.equal(before.scope, 'full');
  assert.equal(before.revokedAt, null);
  assert.equal(before.revocationReason, null);
  assert.equal(before.currentGeneration, 0);
  assert.equal(before.currentRefreshKeyId, settings.refreshKeys.activeKeyId);
  assert.equal(
    before.idleExpiresAt.getTime() - before.createdAt.getTime(),
    settings.policies.sessions.fullIdleSeconds * 1000,
  );
  assert.ok(before.idleExpiresAt.getTime() > cutoff + 1);
  const auth = createSessionAuthorization({
    connection: mongoose.connection,
    environment: 'test',
    activityUpdateSeconds: 300,
    testClock: () => new Date(clock),
  });
  await auth.load({
    sub: fixture.user._id.toHexString(),
    sid: fixture.created.id,
    purpose: 'full',
    credentialVersion: 1,
  });
  return before;
}
for (const offset of [-1, 0]) {
  test(`synthetic active old-key Session is revoked at verifier cutoff ${offset === -1 ? '-1ms' : 'exactly'}`, async () => {
    await reset();
    const { fixture, cutoff, keys } = await syntheticActiveRetiredKeyFixture();
    clock = cutoff + offset;
    const before = await assertRetentionFixtureActive(fixture, cutoff);
    currentService = logout({ keys });
    const response = await request(fixture.token);
    assert.equal(response.status, 204);
    assert.ok(response.headers.get('set-cookie'));
    const persisted = await load(fixture);
    assert.equal(persisted.revokedAt.getTime(), cutoff + offset);
    assert.equal(persisted.revocationReason, 'logout');
    assert.equal(persisted.mutationVersion, before.mutationVersion + 1);
    assert.deepEqual(persisted.currentTokenDigest, before.currentTokenDigest);
    assert.deepEqual(persisted.idleExpiresAt, before.idleExpiresAt);
  });
}
test('synthetic active old-key Session remains unrevoked at verifier cutoff +1ms', async () => {
  await reset();
  const { fixture, cutoff, keys } = await syntheticActiveRetiredKeyFixture();
  clock = cutoff + 1;
  const before = await assertRetentionFixtureActive(fixture, cutoff);
  currentService = logout({ keys });
  const response = await request(fixture.token);
  assert.equal(response.status, 204);
  assert.ok(response.headers.get('set-cookie'));
  assert.deepEqual(await load(fixture), before);
});
test('synthetic active old-key Session remains unrevoked when cutoff is crossed after initial authentication but before transactional proof', async () => {
  await reset();
  const { fixture, cutoff, keys } = await syntheticActiveRetiredKeyFixture();
  clock = cutoff - 1;
  const before = await assertRetentionFixtureActive(fixture, cutoff);
  const userVersion = (await users().findOne({ _id: fixture.user._id })).sessionMutationVersion;
  let transactionEntered = false;
  currentService = logout({
    keys,
    transactions: {
      withTransaction: (work) =>
        transactions.withTransaction(async (session) => {
          // This callback is reached only after initial MAC/retention authentication.
          if (!transactionEntered) {
            assert.equal(clock, cutoff - 1);
            clock = cutoff + 1;
            transactionEntered = true;
          }
          return work(session);
        }),
    },
  });
  const response = await request(fixture.token);
  assert.equal(response.status, 204);
  assert.ok(response.headers.get('set-cookie'));
  assert.equal(transactionEntered, true);
  assert.equal(clock, cutoff + 1);
  assert.deepEqual(await load(fixture), before);
  // The fenced rejection committed; it was not hidden by an aborted or skipped transaction.
  assert.equal(
    (await users().findOne({ _id: fixture.user._id })).sessionMutationVersion,
    userVersion + 1,
  );
});
test('clock rollback at locator, fenced reread or guarded mutation fails closed without clearing', async () => {
  for (const rollbackAt of [2, 4, 6]) {
    await reset();
    const fixture = await pair();
    let calls = 0;
    currentService = logout({
      testClock: () => {
        if (++calls === rollbackAt) clock--;
        return new Date(clock);
      },
    });
    const response = await request(fixture.token);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal((await load(fixture)).revokedAt, null);
  }
});
test('wrong current secret, future generation, previous epoch and known missing Session are safe no-ops', async () => {
  await reset();
  const fixture = await pair();
  const audience = protocol.deploymentAudience('test', settings.access.audience);
  for (const [id, epochValue, generation] of [
    [fixture.created.id, 1, 0],
    [fixture.created.id, 1, 1],
    [fixture.created.id, 2, 0],
    [new mongoose.Types.ObjectId().toHexString(), 1, 0],
  ]) {
    assert.equal(
      (
        await request(
          sign(protocol.prepareRefresh(id, epochValue, generation, settings.refreshKeys, audience)),
        )
      ).status,
      204,
    );
    assert.equal((await load(fixture)).revokedAt, null);
  }
});
test('expired Session is a confirmed no-op preserving history/deadlines', async () => {
  for (const complete of [true, false]) {
    await reset();
    const fixture = await pair(complete),
      before = await load(fixture);
    clock = before.idleExpiresAt.getTime();
    const response = await request(fixture.token);
    assert.equal(response.status, 204);
    assert.ok(response.headers.get('set-cookie'));
    assert.deepEqual(await load(fixture), before);
  }
});
test('concurrent logout preserves one initial revocation and returns safe idempotent outcomes', async () => {
  await reset();
  const fixture = await pair();
  const responses = await Promise.all(Array.from({ length: 4 }, () => request(fixture.token)));
  assert.equal(
    responses.every((response) => response.status === 204 && response.headers.get('set-cookie')),
    true,
  );
  assert.equal((await load(fixture)).mutationVersion, 2);
});
test('storage failure and unresolved successful commit never clear cookies; known ambiguity retries commit only', async (context) => {
  const nativeStart = mongoose.connection.startSession.bind(mongoose.connection);
  for (const mode of ['storage', 'once', 'unresolved']) {
    await reset();
    const fixture = await pair();
    let work = 0,
      commits = 0;
    currentService = logout({
      transactions: {
        withTransaction: (callback) =>
          transactions.withTransaction(async (session) => {
            work++;
            const value = await callback(session);
            if (mode === 'storage')
              throw new mongoose.mongo.MongoServerError({ code: 8, errmsg: 'synthetic rollback' });
            return value;
          }),
      },
    });
    const hook = context.mock.method(mongoose.connection, 'startSession', async (...args) => {
      const session = await nativeStart(...args),
        nativeCommit = session.commitTransaction.bind(session);
      session.commitTransaction = async () => {
        await nativeCommit();
        commits++;
        if (mode === 'unresolved' || (mode === 'once' && commits === 1)) {
          const error = new mongoose.mongo.MongoServerError({
            code: 91,
            errmsg: 'synthetic unknown commit',
          });
          error.addErrorLabel('UnknownTransactionCommitResult');
          throw error;
        }
      };
      return session;
    });
    try {
      const response = await request(fixture.token);
      assert.equal(response.status, mode === 'once' ? 204 : 503);
      assert.equal(Boolean(response.headers.get('set-cookie')), mode === 'once');
      assert.equal(work, 1);
      assert.equal(Boolean((await load(fixture)).revokedAt), mode !== 'storage');
      if (mode !== 'storage') assert.ok(commits >= 2);
    } finally {
      hook.mock.restore();
    }
  }
});
test('real HTTP body and CSRF checks reject before revocation/clearing; preflight is mutation free', async () => {
  await reset();
  const fixture = await pair();
  for (const type of [
    'application/json',
    'text/plain',
    'application/octet-stream',
    'application/xml',
  ]) {
    const response = await request(fixture.token, {
      headers: { 'content-type': type },
      body: '{}',
    });
    assert.equal(response.status, 400);
    assert.equal(response.headers.get('set-cookie'), null);
  }
  for (const origin of ['null', 'https://untrusted.unicon.example']) {
    const response = await request(fixture.token, { headers: { origin } });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('set-cookie'), null);
  }
  const preflight = await fetch(`${base}/api/auth/logout`, {
    method: 'OPTIONS',
    headers: {
      origin: headers.origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'x-unicon-client',
    },
    signal: AbortSignal.timeout(3000),
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('set-cookie'), null);
  assert.equal((await load(fixture)).revokedAt, null);
});
test('MongoDB authoritative clock works without an injected clock or any limiter clock state', async () => {
  await reset();
  clock = (
    await createDatabaseClock({ connection: mongoose.connection, environment: 'test' }).sample()
  ).getTime();
  const fixture = await pair();
  currentService = logout({ testClock: undefined });
  assert.equal((await request(fixture.token)).status, 204);
  assert.ok((await load(fixture)).revokedAt);
});
test('logout/refresh ordering preserves revocation and consumed logout never raises compromise or spends refresh quota', async () => {
  await reset();
  await ensureRateLimitIndexes(mongoose.connection);
  await ensureEmailIndexes(mongoose.connection);
  const rate = createRateLimitService({
    connection: mongoose.connection,
    environment: 'test',
    pseudonymKey: settings.rateLimitKey,
    testClock: () => new Date(clock),
  });
  const refresh = createRefreshService({
    connection: mongoose.connection,
    environment: 'test',
    settings,
    jwtSecret,
    rateLimits: rate,
    sendSecurityEvent: async () => {
      throw Error('No compromise delivery expected');
    },
    testClock: () => new Date(clock),
  });
  const first = await pair();
  await currentService.logout(first.token);
  await assert.rejects(
    refresh.refresh(first.token, '192.0.2.10'),
    (error) => error.errorCode === 'SESSION_REVOKED',
  );
  const second = await pair();
  await refresh.refresh(second.token, '192.0.2.10');
  const budgets = await db().collection(stateCollectionName).find().sort({ _id: 1 }).toArray();
  clock += 10000; // Consumed logout must remain harmless even beyond refresh's reuse grace.
  assert.equal((await request(second.token)).status, 204);
  assert.equal((await load(second)).revokedAt, null);
  assert.deepEqual(
    await db().collection(stateCollectionName).find().sort({ _id: 1 }).toArray(),
    budgets,
  );
  assert.equal(await db().collection(securityEventsCollection).countDocuments(), 0);
  assert.equal(await db().collection(deliveriesCollection).countDocuments(), 0);
});

test('rotation committed while logout waits for User fence makes stale logout a no-op on the successor', async (context) => {
  await reset();
  await ensureRateLimitIndexes(mongoose.connection);
  await ensureEmailIndexes(mongoose.connection);
  const fixture = await pair();
  const rate = createRateLimitService({
    connection: mongoose.connection,
    environment: 'test',
    pseudonymKey: settings.rateLimitKey,
    testClock: () => new Date(clock),
  });
  const refresh = createRefreshService({
    connection: mongoose.connection,
    environment: 'test',
    settings,
    jwtSecret,
    rateLimits: rate,
    sendSecurityEvent: async () => {},
    testClock: () => new Date(clock),
  });
  const native = mongoose.mongo.Collection.prototype.updateOne;
  let injected = false,
    successor;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'updateOne',
    async function (...args) {
      if (!injected && this.collectionName === 'users' && args[1]?.$inc?.sessionMutationVersion) {
        injected = true;
        successor = await refresh.refresh(fixture.token, '192.0.2.20');
      }
      return native.apply(this, args);
    },
  );
  try {
    assert.equal((await request(fixture.token)).status, 204);
  } finally {
    hook.mock.restore();
  }
  assert.equal(injected, true);
  assert.ok(successor.refreshToken);
  assert.equal((await load(fixture)).currentGeneration, 1);
  assert.equal((await load(fixture)).revokedAt, null);
  assert.equal(await db().collection(securityEventsCollection).countDocuments(), 0);
});
test('logout committed before refresh User fence denies the retried rotation without resurrection', async (context) => {
  await reset();
  await ensureRateLimitIndexes(mongoose.connection);
  await ensureEmailIndexes(mongoose.connection);
  const fixture = await pair();
  const rate = createRateLimitService({
    connection: mongoose.connection,
    environment: 'test',
    pseudonymKey: settings.rateLimitKey,
    testClock: () => new Date(clock),
  });
  const refresh = createRefreshService({
    connection: mongoose.connection,
    environment: 'test',
    settings,
    jwtSecret,
    rateLimits: rate,
    sendSecurityEvent: async () => {},
    testClock: () => new Date(clock),
  });
  const native = mongoose.mongo.Collection.prototype.updateOne;
  let injected = false;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'updateOne',
    async function (...args) {
      if (!injected && this.collectionName === 'users' && args[1]?.$inc?.sessionMutationVersion) {
        injected = true;
        await currentService.logout(fixture.token);
      }
      return native.apply(this, args);
    },
  );
  try {
    await assert.rejects(
      refresh.refresh(fixture.token, '192.0.2.20'),
      (error) => error.errorCode === 'SESSION_REVOKED',
    );
  } finally {
    hook.mock.restore();
  }
  assert.equal(injected, true);
  assert.equal((await load(fixture)).currentGeneration, 0);
  assert.equal((await load(fixture)).revocationReason, 'logout');
  assert.equal(await db().collection(securityEventsCollection).countDocuments(), 0);
});
