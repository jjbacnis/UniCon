/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves current Bearer authority, atomic membership revocation and optional cookie clearing in an owned replica set.
 */
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { once } = require('node:events');
const express = require('express');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { authenticationEnvironment } = require('../support/authentication-config.cjs');
const { parseAuthenticationSettings } = require('../../dist/config/authentication');
const {
  createTransactionCoordinator,
} = require('../../dist/shared/database/transaction-coordinator');
const { operationalDefaults } = require('../../dist/shared/rate-limit/rate-limit.policies');
const { createSessionCommands } = require('../../dist/modules/sessions/session-commands.service');
const {
  createSessionCommandsRouter,
} = require('../../dist/modules/sessions/session-commands.http');
const { createSessionService } = require('../../dist/modules/sessions/sessions.service');
const { createSessionAuthorization } = require('../../dist/modules/sessions/sessions.auth-facts');
const { ensureSessionIndexes } = require('../../dist/modules/sessions/sessions.model');
const { createAccessTokens } = require('../../dist/modules/auth/access-token');
const { createBrowserCors } = require('../../dist/middleware/browser-security');
const { requestContext } = require('../../dist/middleware/request-context');
const { errorHandler } = require('../../dist/middleware/error-handler');
const { lockUserForSessionMutation } = require('../../dist/modules/users/users.session-fence');
const {
  securityEventsCollection,
  deliveriesCollection,
  ensureEmailIndexes,
} = require('../../dist/shared/email/email-delivery.model');
const { ensureRateLimitIndexes } = require('../../dist/shared/rate-limit/rate-limit.model');
const { createRateLimitService } = require('../../dist/shared/rate-limit/rate-limit.service');
const { createRefreshService } = require('../../dist/modules/sessions/refresh.service');
const User = require('../../dist/modules/users/users.model');
const context = useTestDatabase();
const jwtSecret = 'synthetic-session-command-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const settings = parseAuthenticationSettings(authenticationEnvironment(), 'test', jwtSecret);
const epoch = Date.parse('2035-01-01T00:00:00.000Z');
let clock = epoch,
  service,
  base,
  servers;
const db = () => mongoose.connection.db;
const sessions = () => db().collection('sessions', { promoteBuffers: true });
const users = () => db().collection('users');
const txSettings = {
  maxTransactionAttempts: operationalDefaults.maxTransactionAttempts,
  maxCommitAttempts: operationalDefaults.maxCommitAttempts,
  maxTimeMs: operationalDefaults.maxTimeMs,
};
const transactions = createTransactionCoordinator({
  connection: mongoose.connection,
  settings: txSettings,
});
const tokens = createAccessTokens({ secret: jwtSecret, ...settings.access, lifetimeSeconds: 900 });
const creation = createSessionService({
  connection: mongoose.connection,
  environment: 'test',
  settings,
  transactions: { ...transactions, ready: async () => {} },
  testClock: () => new Date(clock),
});
const commands = (overrides = {}) =>
  createSessionCommands({
    connection: mongoose.connection,
    environment: 'test',
    tokens,
    transactions,
    keys: settings.refreshKeys,
    accessAudience: settings.access.audience,
    maxActiveSessions: settings.policies.sessions.maxActive,
    testClock: () => new Date(clock),
    ...overrides,
  });
const load = (entry) => sessions().findOne({ _id: new mongoose.Types.ObjectId(entry.created.id) });
async function reset() {
  clock = epoch;
  await users().deleteMany({});
  await sessions().deleteMany({});
  service = commands();
}
async function makeUser(complete = true) {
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
  return user;
}
async function create(user) {
  return creation.create({ userId: user._id.toHexString() });
}
async function access(user, created) {
  const row = await sessions().findOne({ _id: new mongoose.Types.ObjectId(created.id) });
  return tokens.issue({
    userId: user._id.toHexString(),
    sessionId: created.id,
    purpose: row.scope,
    credentialVersion: row.credentialVersion,
    now: new Date(clock),
    deadline: row.idleExpiresAt,
  }).accessToken;
}
async function actor(complete = true, mature = true) {
  clock = complete && mature ? epoch - 2 * 86400000 : epoch;
  const user = await makeUser(complete),
    created = await create(user);
  clock = epoch;
  return { user, created, accessToken: await access(user, created) };
}
const browser = { origin: settings.browser.origins[0], 'x-unicon-client': 'web' };
async function request(entry, target, options = {}) {
  const { headers = {}, ...rest } = options;
  return fetch(`${base}/api/sessions/${target === undefined ? 'revoke-others' : target}`, {
    method: target === undefined ? 'POST' : 'DELETE',
    headers: { authorization: `Bearer ${entry.accessToken}`, ...headers },
    signal: AbortSignal.timeout(10000),
    ...rest,
  });
}
async function rejected(response, code) {
  assert.equal(response.status >= 400, true);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal((await response.json()).code, code);
}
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
      '/api/sessions',
      createSessionCommandsRouter({
        service: {
          revoke: (input) => service.revoke(input),
          revokeOthers: (raw) => service.revokeOthers(raw),
        },
        environment: 'test',
        browser: settings.browser,
      }),
    );
    app.use(errorHandler);
    servers = [app].map((entry) => entry.listen(0, '127.0.0.1'));
    await Promise.all(servers.map((server) => once(server, 'listening')));
    base = `http://127.0.0.1:${servers[0].address().port}`;
  },
  { timeout: 20000 },
);
after(async () => {
  for (const server of servers ?? []) {
    server.closeAllConnections();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  }
});

test('self revoke works for onboarding/full without cookie or cooldown; repeated Bearer self revoke is denied', async () => {
  for (const complete of [false, true]) {
    await reset();
    const entry = await actor(complete, false);
    const response = await request(entry, entry.created.id);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const row = await load(entry);
    assert.equal(row.revocationReason, 'userRevoked');
    assert.equal(row.mutationVersion, 2);
    await rejected(await request(entry, entry.created.id), 'SESSION_REVOKED');
    const auth = createSessionAuthorization({
      connection: mongoose.connection,
      environment: 'test',
      activityUpdateSeconds: 300,
      testClock: () => new Date(clock),
    });
    await assert.rejects(
      auth.load({
        sub: entry.user._id.toHexString(),
        sid: entry.created.id,
        purpose: complete ? 'full' : 'onboarding',
        credentialVersion: 1,
      }),
      (error) => error.errorCode === 'SESSION_REVOKED',
    );
  }
});
test('other permissions precede unknown/foreign/terminal lookup and admin cannot bypass onboarding or cooldown', async () => {
  for (const complete of [false, true]) {
    await reset();
    const entry = await actor(complete, false),
      owned = await create(entry.user),
      foreignUser = await makeUser(),
      foreign = await create(foreignUser);
    await users().updateOne({ _id: entry.user._id }, { $set: { admin: true } });
    await sessions().updateOne(
      { _id: new mongoose.Types.ObjectId(owned.id) },
      { $set: { revokedAt: new Date(clock), revocationReason: 'logout' } },
    );
    for (const id of [owned.id, foreign.id, new mongoose.Types.ObjectId().toHexString()])
      await rejected(await request(entry, id), 'SESSION_MANAGEMENT_RESTRICTED');
    await rejected(await request(entry), 'SESSION_MANAGEMENT_RESTRICTED');
    assert.equal((await load(entry)).revokedAt, null);
  }
});
test('eligible other revoke treats unknown/foreign identically and owned terminal rows as unchanged no-ops', async () => {
  await reset();
  const entry = await actor(),
    target = await create(entry.user),
    foreignUser = await makeUser(),
    foreign = await create(foreignUser);
  for (const id of [foreign.id, new mongoose.Types.ObjectId().toHexString()])
    await rejected(await request(entry, id), 'SESSION_NOT_FOUND');
  assert.equal((await request(entry, target.id)).status, 204);
  const first = await sessions().findOne({ _id: new mongoose.Types.ObjectId(target.id) });
  clock += 1000;
  assert.equal((await request(entry, target.id)).status, 204);
  assert.deepEqual(await sessions().findOne({ _id: first._id }), first);
  assert.equal((await load(entry)).revokedAt, null);
});
test('DB current account/epoch/scope and JWT expiry deny stale Bearer commands, unlike cleanup logout policy', async () => {
  for (const kind of ['suspended', 'deleted', 'epoch', 'scope', 'onboarding', 'jwt']) {
    await reset();
    const entry = await actor(),
      target = await create(entry.user);
    if (kind === 'suspended' || kind === 'deleted')
      await users().updateOne({ _id: entry.user._id }, { $set: { status: kind } });
    if (kind === 'epoch')
      await sessions().updateOne(
        { _id: new mongoose.Types.ObjectId(entry.created.id) },
        { $set: { credentialVersion: 2 } },
      );
    if (kind === 'scope')
      await sessions().updateOne(
        { _id: new mongoose.Types.ObjectId(entry.created.id) },
        {
          $set: {
            scope: 'onboarding',
            onboardingExpiresAt: new Date(clock + 86400000),
            idleExpiresAt: new Date(clock + 86400000),
          },
        },
      );
    if (kind === 'onboarding')
      await users().updateOne({ _id: entry.user._id }, { $set: { onboardingCompletedAt: null } });
    if (kind === 'jwt') clock += 900000;
    const code = {
      suspended: 'ACCOUNT_INACTIVE',
      deleted: 'ACCOUNT_UNAVAILABLE',
      epoch: 'ACCESS_TOKEN_INVALID',
      scope: 'ACCESS_TOKEN_INVALID',
      onboarding: 'ONBOARDING_REQUIRED',
      jwt: 'ACCESS_TOKEN_EXPIRED',
    }[kind];
    await rejected(await request(entry, target.id), code);
    assert.equal(
      (await sessions().findOne({ _id: new mongoose.Types.ObjectId(target.id) })).revokedAt,
      null,
    );
  }
});
test('management cooldown exact boundary is evaluated from current DB time', async () => {
  for (const offset of [-1, 0]) {
    await reset();
    const entry = await actor(true, false),
      target = await create(entry.user);
    clock = epoch + 86400000 + offset;
    entry.accessToken = await access(entry.user, entry.created);
    const response = await request(entry, target.id);
    if (offset < 0) await rejected(response, 'SESSION_MANAGEMENT_RESTRICTED');
    else assert.equal(response.status, 204);
  }
});
test('cookie clearing requires trusted browser context and current proof; invalid/duplicate/foreign cookies never block self revoke', async () => {
  for (const kind of [
    'matching',
    'missing',
    'invalid',
    'duplicate',
    'foreign',
    'noOrigin',
    'untrusted',
    'noClient',
  ]) {
    await reset();
    const entry = await actor(true, false);
    const supplied = { ...browser, cookie: `unicon-refresh-dev=${entry.created.refreshToken}` };
    if (kind === 'missing') delete supplied.cookie;
    if (kind === 'invalid') supplied.cookie = 'unicon-refresh-dev=invalid';
    if (kind === 'duplicate')
      supplied.cookie += `; unicon-refresh-dev=${entry.created.refreshToken}`;
    if (kind === 'foreign') {
      const other = await actor(true, false);
      supplied.cookie = `unicon-refresh-dev=${other.created.refreshToken}`;
    }
    if (kind === 'noOrigin') delete supplied.origin;
    if (kind === 'untrusted') supplied.origin = 'https://untrusted.unicon.example';
    if (kind === 'noClient') delete supplied['x-unicon-client'];
    const response = await request(entry, entry.created.id, { headers: supplied });
    assert.equal(response.status, 204);
    assert.equal(Boolean(response.headers.get('set-cookie')), kind === 'matching');
    assert.equal((await load(entry)).revocationReason, 'userRevoked');
  }
});
test('other/bulk never invokes cookie reader or fetches refresh credentials', async (context) => {
  await reset();
  const entry = await actor(),
    target = await create(entry.user);
  const native = mongoose.mongo.Collection.prototype.findOne;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'findOne',
    function (...args) {
      if (this.collectionName === 'sessions') throw Error('Unexpected refresh read');
      return native.apply(this, args);
    },
  );
  try {
    assert.deepEqual(
      await service.revoke({
        accessToken: entry.accessToken,
        targetId: target.id,
        readSelfCookie: () => {
          throw Error('Cookie reader must not run');
        },
      }),
      { clearCookie: false },
    );
    assert.deepEqual(await service.revokeOthers(entry.accessToken), { clearCookie: false });
  } finally {
    hook.mock.restore();
  }
});
test('revoke-others changes all eligible targets atomically and preserves current/foreign/terminal Sessions', async () => {
  await reset();
  const entry = await actor(),
    a = await create(entry.user),
    b = await create(entry.user),
    terminal = await create(entry.user),
    foreign = await actor();
  await sessions().updateOne(
    { _id: new mongoose.Types.ObjectId(terminal.id) },
    { $set: { revokedAt: new Date(clock), revocationReason: 'logout' } },
  );
  const beforeCaller = await load(entry),
    beforeTerminal = await sessions().findOne({ _id: new mongoose.Types.ObjectId(terminal.id) });
  assert.equal((await request(entry)).status, 204);
  for (const target of [a, b])
    assert.equal(
      (await sessions().findOne({ _id: new mongoose.Types.ObjectId(target.id) })).revocationReason,
      'revokeOthers',
    );
  assert.deepEqual(await load(entry), beforeCaller);
  assert.deepEqual(await sessions().findOne({ _id: beforeTerminal._id }), beforeTerminal);
  assert.equal((await load(foreign)).revokedAt, null);
  assert.equal(await db().collection(securityEventsCollection).countDocuments(), 0);
  assert.equal(await db().collection(deliveriesCollection).countDocuments(), 0);
});
test('hard-limit violation fails closed without silently revoking a truncated subset', async () => {
  await reset();
  const entry = await actor();
  const template = await load(entry);
  // Explicit corruption fixture: bypass creation only in the owned test DB to prove invariant rejection.
  await sessions().insertMany(
    Array.from({ length: 20 }, () => ({ ...template, _id: new mongoose.Types.ObjectId() })),
  );
  await rejected(await request(entry), 'AUTHENTICATION_UNAVAILABLE');
  assert.equal(await sessions().countDocuments({ revokedAt: null }), 21);
});
test('bulk integrity failure on a later target rolls back earlier revocations and User fence', async () => {
  await reset();
  const entry = await actor(),
    first = await create(entry.user),
    corrupt = await create(entry.user);
  const before = (await users().findOne({ _id: entry.user._id })).sessionMutationVersion;
  await sessions().updateOne(
    { _id: new mongoose.Types.ObjectId(corrupt.id) },
    { $set: { mutationVersion: 'corrupt' } },
  );
  await rejected(await request(entry), 'AUTHENTICATION_UNAVAILABLE');
  assert.equal(
    (await sessions().findOne({ _id: new mongoose.Types.ObjectId(first.id) })).revokedAt,
    null,
  );
  assert.equal((await users().findOne({ _id: entry.user._id })).sessionMutationVersion, before);
});

test('owned expired target is a no-op after current caller checks, preserving original expiration/history', async () => {
  await reset();
  clock = epoch - 31 * 86400000;
  const user = await makeUser(),
    target = await create(user);
  clock = epoch - 2 * 86400000;
  const created = await create(user);
  clock = epoch;
  const entry = { user, created, accessToken: await access(user, created) };
  const before = await sessions().findOne({ _id: new mongoose.Types.ObjectId(target.id) });
  assert.equal((await request(entry, target.id)).status, 204);
  assert.deepEqual(await sessions().findOne({ _id: before._id }), before);
});
test('other and bulk expiry at final caller recheck rolls back every target mutation', async (context) => {
  for (const operation of ['single', 'bulk'])
    for (const expiry of ['jwt', 'session']) {
      await reset();
      let entry;
      if (expiry === 'session') {
        clock = epoch - 30 * 86400000 + 1000;
        const user = await makeUser(),
          created = await create(user);
        clock = epoch;
        entry = { user, created, accessToken: await access(user, created) };
      } else entry = await actor();
      const target = await create(entry.user),
        extra = await create(entry.user);
      let injected = false;
      const native = mongoose.mongo.Collection.prototype.findOneAndUpdate;
      const hook = context.mock.method(
        mongoose.mongo.Collection.prototype,
        'findOneAndUpdate',
        async function (...args) {
          const result = await native.apply(this, args);
          if (
            !injected &&
            this.collectionName === 'sessions' &&
            args[0]._id.toHexString() !== entry.created.id &&
            result
          ) {
            injected = true;
            clock += expiry === 'jwt' ? 900000 : 1000;
          }
          return result;
        },
      );
      const beforeFence = (await users().findOne({ _id: entry.user._id })).sessionMutationVersion;
      try {
        await rejected(
          await request(entry, operation === 'single' ? target.id : undefined),
          expiry === 'jwt' ? 'ACCESS_TOKEN_EXPIRED' : 'SESSION_EXPIRED',
        );
      } finally {
        hook.mock.restore();
      }
      assert.equal(injected, true);
      for (const targetEntry of [target, extra])
        assert.equal(
          (await sessions().findOne({ _id: new mongoose.Types.ObjectId(targetEntry.id) }))
            .revokedAt,
          null,
        );
      assert.equal(
        (await users().findOne({ _id: entry.user._id })).sessionMutationVersion,
        beforeFence,
      );
    }
});
test('self JWT deadline is enforced at guarded mutation; expiry after a valid own revoke does not demand active state again', async (context) => {
  for (const phase of ['beforeWrite', 'afterWrite']) {
    await reset();
    const entry = await actor(true, false),
      claims = tokens.verify(entry.accessToken);
    const native = mongoose.mongo.Collection.prototype.findOneAndUpdate;
    let injected = false;
    const hook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'findOneAndUpdate',
      async function (...args) {
        if (!injected && this.collectionName === 'sessions') {
          injected = true;
          if (phase === 'beforeWrite') {
            clock = claims.exp * 1000;
            return native.apply(this, args);
          }
          const result = await native.apply(this, args);
          clock = claims.exp * 1000;
          return result;
        }
        return native.apply(this, args);
      },
    );
    // Test clock is captured in the update pipeline, so inject expiry immediately before the helper constructs it.
    let samples = 0;
    if (phase === 'beforeWrite')
      service = commands({
        testClock: () => {
          if (++samples === 4) clock = claims.exp * 1000;
          return new Date(clock);
        },
      });
    try {
      const response = await request(entry, entry.created.id);
      if (phase === 'beforeWrite') {
        await rejected(response, 'ACCESS_TOKEN_EXPIRED');
        assert.equal((await load(entry)).revokedAt, null);
      } else {
        assert.equal(response.status, 204);
        assert.ok((await load(entry)).revokedAt.getTime() < claims.exp * 1000);
      }
    } finally {
      hook.mock.restore();
    }
  }
});
test('target expiring during bulk is a terminal no-op without changing its dates while other targets revoke', async () => {
  await reset();
  clock = epoch - 30 * 86400000 + 1000;
  const user = await makeUser(),
    expiring = await create(user);
  clock = epoch - 2 * 86400000;
  const created = await create(user);
  clock = epoch;
  const entry = { user, created, accessToken: await access(user, created) },
    other = await create(user);
  const before = await sessions().findOne({ _id: new mongoose.Types.ObjectId(expiring.id) });
  // Advance on the helper's next time sample, before building its read/write expressions.
  let samples = 0;
  service = commands({
    testClock: () => {
      if (++samples === 3) clock += 1000;
      return new Date(clock);
    },
  });
  assert.equal((await request(entry)).status, 204);
  assert.deepEqual(await sessions().findOne({ _id: before._id }), before);
  assert.equal(
    (await sessions().findOne({ _id: new mongoose.Types.ObjectId(other.id) })).revocationReason,
    'revokeOthers',
  );
});
test('creation serialized before revoke-others is included; creation serialized afterward survives', async (context) => {
  for (const order of ['creationFirst', 'revokeFirst']) {
    await reset();
    const entry = await actor(),
      old = await create(entry.user);
    const native = mongoose.mongo.Collection.prototype.updateOne;
    let injected = false,
      newSession;
    const hook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'updateOne',
      async function (...args) {
        if (!injected && this.collectionName === 'users' && args[1]?.$inc?.sessionMutationVersion) {
          injected = true;
          if (order === 'creationFirst') newSession = await create(entry.user);
          else await service.revokeOthers(entry.accessToken);
        }
        return native.apply(this, args);
      },
    );
    try {
      if (order === 'creationFirst') await service.revokeOthers(entry.accessToken);
      else newSession = await create(entry.user);
    } finally {
      hook.mock.restore();
    }
    assert.equal(injected, true);
    assert.equal(
      Boolean(
        (await sessions().findOne({ _id: new mongoose.Types.ObjectId(newSession.id) })).revokedAt,
      ),
      order === 'creationFirst',
    );
    assert.equal(
      (await sessions().findOne({ _id: new mongoose.Types.ObjectId(old.id) })).revocationReason,
      'revokeOthers',
    );
    assert.equal((await load(entry)).revokedAt, null);
  }
});
test('suspension or epoch elevation committed before User fence invalidates stale command authority', async (context) => {
  for (const change of ['suspended', 'epoch']) {
    await reset();
    const entry = await actor(),
      target = await create(entry.user);
    const native = mongoose.mongo.Collection.prototype.updateOne;
    let injected = false;
    const hook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'updateOne',
      async function (...args) {
        if (!injected && this.collectionName === 'users' && args[1]?.$inc?.sessionMutationVersion) {
          injected = true;
          await transactions.withTransaction(async (session) => {
            await lockUserForSessionMutation({
              connection: mongoose.connection,
              session,
              userId: entry.user._id,
              environment: 'test',
              testTime: new Date(clock),
            });
            if (change === 'suspended')
              await users().updateOne(
                { _id: entry.user._id },
                { $set: { status: 'suspended' } },
                { session },
              );
            else
              await sessions().updateOne(
                { _id: new mongoose.Types.ObjectId(entry.created.id) },
                { $set: { credentialVersion: 2 }, $inc: { mutationVersion: 1 } },
                { session },
              );
          });
        }
        return native.apply(this, args);
      },
    );
    try {
      await rejected(
        await request(entry, target.id),
        change === 'suspended' ? 'ACCOUNT_INACTIVE' : 'ACCESS_TOKEN_INVALID',
      );
    } finally {
      hook.mock.restore();
    }
    assert.equal(
      (await sessions().findOne({ _id: new mongoose.Types.ObjectId(target.id) })).revokedAt,
      null,
    );
  }
});
test('storage failure and unresolved commit do not clear cookies or mask partial bulk work', async (context) => {
  const nativeStart = mongoose.connection.startSession.bind(mongoose.connection);
  for (const mode of ['storage', 'once', 'unresolved']) {
    await reset();
    const entry = await actor(true, false);
    let work = 0,
      commits = 0;
    service = commands({
      transactions: {
        withTransaction: (callback) =>
          transactions.withTransaction(async (session) => {
            work++;
            const result = await callback(session);
            if (mode === 'storage')
              throw new mongoose.mongo.MongoServerError({ code: 8, errmsg: 'synthetic rollback' });
            return result;
          }),
      },
    });
    const hook = context.mock.method(mongoose.connection, 'startSession', async (...args) => {
      const session = await nativeStart(...args),
        commit = session.commitTransaction.bind(session);
      session.commitTransaction = async () => {
        await commit();
        commits++;
        if (mode === 'unresolved' || (mode === 'once' && commits === 1)) {
          const error = new mongoose.mongo.MongoServerError({
            code: 91,
            errmsg: 'synthetic ambiguity',
          });
          error.addErrorLabel('UnknownTransactionCommitResult');
          throw error;
        }
      };
      return session;
    });
    try {
      const response = await request(entry, entry.created.id, {
        headers: { ...browser, cookie: `unicon-refresh-dev=${entry.created.refreshToken}` },
      });
      if (mode === 'once') {
        assert.equal(response.status, 204);
        assert.ok(response.headers.get('set-cookie'));
      } else await rejected(response, 'AUTHENTICATION_UNAVAILABLE');
      assert.equal(work, 1);
      assert.equal(Boolean((await load(entry)).revokedAt), mode !== 'storage');
    } finally {
      hook.mock.restore();
    }
  }
});
test('consumed cookie cannot clear but cannot block a valid same-epoch Bearer self revoke', async () => {
  await reset();
  await ensureRateLimitIndexes(mongoose.connection);
  await ensureEmailIndexes(mongoose.connection);
  const entry = await actor(true, false);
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
      throw Error('Unexpected alert');
    },
    testClock: () => new Date(clock),
  });
  await refresh.refresh(entry.created.refreshToken, '192.0.2.30');
  clock += 10000;
  const response = await request(entry, entry.created.id, {
    headers: { ...browser, cookie: `unicon-refresh-dev=${entry.created.refreshToken}` },
  });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal((await load(entry)).revocationReason, 'userRevoked');
  assert.equal(await db().collection(securityEventsCollection).countDocuments(), 0);
  assert.equal(await db().collection(deliveriesCollection).countDocuments(), 0);
});
test('strict absent body and malformed envelope reject before Bearer commands across unsupported media', async () => {
  await reset();
  const entry = await actor(),
    target = await create(entry.user);
  for (const type of ['application/json', 'text/plain', 'application/xml']) {
    const response = await request(entry, target.id, {
      headers: { 'content-type': type },
      body: '{}',
    });
    await rejected(response, 'VALIDATION_ERROR');
  }
  await rejected(await request(entry, `${target.id}?unexpected=1`), 'VALIDATION_ERROR');
  assert.equal(
    (await sessions().findOne({ _id: new mongoose.Types.ObjectId(target.id) })).revokedAt,
    null,
  );
});

test('self matching cookie proof preserves inclusive retired-key retention without gating Bearer revocation', async () => {
  for (const offset of [-1, 0, 1]) {
    await reset();
    const cutoff = epoch + 35 * 86400000;
    // Explicitly synthetic late old-key issuance isolates retention while preserving real 30-day Session expiry.
    clock = cutoff - 86400000;
    const user = await makeUser(),
      created = await create(user);
    clock = cutoff + offset;
    const entry = { user, created, accessToken: await access(user, created) };
    assert.ok((await load(entry)).idleExpiresAt.getTime() > clock);
    service = commands({
      keys: {
        activeKeyId: 'new',
        keys: [
          { ...settings.refreshKeys.keys[0], lastSignedAt: new Date(epoch).toISOString() },
          { id: 'new', secret: 'synthetic-new-key-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
        ],
      },
    });
    const response = await request(entry, created.id, {
      headers: { ...browser, cookie: `unicon-refresh-dev=${created.refreshToken}` },
    });
    assert.equal(response.status, 204);
    assert.equal(Boolean(response.headers.get('set-cookie')), offset <= 0);
    assert.equal((await load(entry)).revokedAt.getTime(), cutoff + offset);
    assert.equal((await load(entry)).revocationReason, 'userRevoked');
  }
});
test('previous-epoch cookie cannot clear or prevent self revoke authorized by current-epoch JWT', async () => {
  await reset();
  const entry = await actor(true, false);
  const protocol = require('../../dist/modules/sessions/refresh-credential');
  const pending = protocol.prepareRefresh(
    entry.created.id,
    2,
    0,
    settings.refreshKeys,
    protocol.deploymentAudience('test', settings.access.audience),
  );
  // Synthetic P6 epoch transition foundation only, not a new onboarding command.
  await sessions().updateOne(
    { _id: new mongoose.Types.ObjectId(entry.created.id) },
    {
      $set: { credentialVersion: 2, currentTokenDigest: pending.digest },
      $inc: { mutationVersion: 1 },
    },
  );
  entry.accessToken = await access(entry.user, entry.created);
  const response = await request(entry, entry.created.id, {
    headers: { ...browser, cookie: `unicon-refresh-dev=${entry.created.refreshToken}` },
  });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal((await load(entry)).revocationReason, 'userRevoked');
});
test('Bearer self revoke remains generation-independent across both concurrent refresh orderings', async (context) => {
  for (const order of ['refreshFirst', 'revokeFirst']) {
    await reset();
    await ensureRateLimitIndexes(mongoose.connection);
    await ensureEmailIndexes(mongoose.connection);
    const entry = await actor(true, false);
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
        throw Error('Unexpected compromise alert');
      },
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
          if (order === 'refreshFirst')
            await refresh.refresh(entry.created.refreshToken, '192.0.2.31');
          else await service.revoke({ accessToken: entry.accessToken, targetId: entry.created.id });
        }
        return native.apply(this, args);
      },
    );
    try {
      if (order === 'refreshFirst') {
        const response = await request(entry, entry.created.id, {
          headers: { ...browser, cookie: `unicon-refresh-dev=${entry.created.refreshToken}` },
        });
        assert.equal(response.status, 204);
        assert.equal(response.headers.get('set-cookie'), null);
      } else
        await assert.rejects(
          refresh.refresh(entry.created.refreshToken, '192.0.2.31'),
          (error) => error.errorCode === 'SESSION_REVOKED',
        );
    } finally {
      hook.mock.restore();
    }
    assert.equal(injected, true);
    assert.equal((await load(entry)).revocationReason, 'userRevoked');
    assert.equal((await load(entry)).currentGeneration, order === 'refreshFirst' ? 1 : 0);
    assert.equal(await db().collection(securityEventsCollection).countDocuments(), 0);
  }
});

test('storage error after a provisional bulk write rolls back the whole membership change', async (context) => {
  await reset();
  const entry = await actor(),
    first = await create(entry.user),
    second = await create(entry.user);
  const beforeFence = (await users().findOne({ _id: entry.user._id })).sessionMutationVersion;
  const native = mongoose.mongo.Collection.prototype.findOneAndUpdate;
  let wrote = false;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'findOneAndUpdate',
    async function (...args) {
      const result = await native.apply(this, args);
      if (!wrote && this.collectionName === 'sessions' && result) {
        wrote = true;
        throw new mongoose.mongo.MongoServerError({
          code: 8,
          errmsg: 'synthetic storage failure after provisional mutation',
        });
      }
      return result;
    },
  );
  try {
    await rejected(await request(entry), 'AUTHENTICATION_UNAVAILABLE');
  } finally {
    hook.mock.restore();
  }
  assert.equal(wrote, true);
  for (const target of [first, second]) {
    const row = await sessions().findOne({ _id: new mongoose.Types.ObjectId(target.id) });
    assert.equal(row.revokedAt, null);
    assert.equal(row.mutationVersion, 1);
  }
  assert.equal(
    (await users().findOne({ _id: entry.user._id })).sessionMutationVersion,
    beforeFence,
  );
});
test('transactional command authorization and self guarded deadline use real MongoDB time without a test override', async () => {
  await reset();
  const { createDatabaseClock } = require('../../dist/shared/database/database-clock');
  const now = await createDatabaseClock({
    connection: mongoose.connection,
    environment: 'test',
  }).sample();
  clock = now.getTime() - 2 * 86400000;
  const user = await makeUser(),
    created = await create(user);
  clock = now.getTime();
  const entry = { user, created, accessToken: await access(user, created) };
  service = commands({ testClock: undefined });
  const response = await request(entry, created.id);
  assert.equal(response.status, 204);
  assert.ok((await load(entry)).revokedAt >= now);
  assert.equal((await load(entry)).revocationReason, 'userRevoked');
});

test('DB observations include actual mutation time and terminal reads across targets and final caller revalidation without testClock', async (context) => {
  for (const phase of ['betweenTargets', 'singleFinal', 'bulkFinal', 'terminalFinal']) {
    await reset();
    const { createDatabaseClock } = require('../../dist/shared/database/database-clock');
    const now = await createDatabaseClock({
      connection: mongoose.connection,
      environment: 'test',
    }).sample();
    clock = now.getTime() - 2 * 86400000;
    const user = await makeUser(),
      created = await create(user),
      first = await create(user);
    if (phase === 'betweenTargets') await create(user);
    if (phase === 'terminalFinal')
      await sessions().updateOne(
        { _id: new mongoose.Types.ObjectId(first.id) },
        { $set: { revokedAt: new Date(clock + 1000), revocationReason: 'logout' } },
      );
    // Keep JWT iat before every synthetic observation. Production deadlines and key policy are unchanged.
    clock = now.getTime() - 10000;
    const entry = { user, created, accessToken: await access(user, created) };
    service = commands({ testClock: undefined });
    const before = await sessions().find({ userId: user._id }).sort({ _id: 1 }).toArray();
    const beforeFence = (await users().findOne({ _id: user._id })).sessionMutationVersion;
    const aggregate = mongoose.mongo.Collection.prototype.aggregate;
    const mutate = mongoose.mongo.Collection.prototype.findOneAndUpdate;
    let writes = 0,
      targetReads = 0;
    const readHook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'aggregate',
      function (pipeline, ...args) {
        if (['users', 'sessions'].includes(this.collectionName)) {
          const observation = pipeline.find((stage) => stage.$set?.observedAt);
          if (observation) {
            // Exercise production DB-result observation, not injected testClock callbacks.
            assert.equal(observation.$set.observedAt, '$$NOW');
            const terminalRead =
              phase === 'terminalFinal' && pipeline[0].$match?._id?.toHexString() === first.id;
            if (this.collectionName === 'sessions' && pipeline[0].$match?.userId) targetReads++;
            pipeline = pipeline.map((stage) =>
              stage === observation
                ? { $set: { observedAt: terminalRead ? '$$NOW' : { $subtract: ['$$NOW', 2000] } } }
                : stage,
            );
          }
        }
        return aggregate.call(this, pipeline, ...args);
      },
    );
    const writeHook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'findOneAndUpdate',
      async function (...args) {
        const result = await mutate.apply(this, args);
        if (this.collectionName === 'sessions' && result) {
          // Untouched mutation pipeline: actual timestamp is real MongoDB $$NOW.
          assert.equal(args[1][0].$set.revokedAt, '$$NOW');
          assert.ok(result.revokedAt >= now);
          writes++;
        }
        return result;
      },
    );
    try {
      await rejected(
        await request(
          entry,
          phase === 'singleFinal' || phase === 'terminalFinal' ? first.id : undefined,
        ),
        'AUTHENTICATION_UNAVAILABLE',
      );
    } finally {
      readHook.mock.restore();
      writeHook.mock.restore();
    }
    assert.equal(writes, phase === 'terminalFinal' ? 0 : 1);
    assert.equal(targetReads, phase === 'betweenTargets' ? 2 : 1);
    assert.deepEqual(
      await sessions().find({ userId: user._id }).sort({ _id: 1 }).toArray(),
      before,
    );
    assert.equal((await users().findOne({ _id: user._id })).sessionMutationVersion, beforeFence);
  }
});
