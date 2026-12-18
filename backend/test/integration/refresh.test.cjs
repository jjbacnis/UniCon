/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves authenticated refresh rotation, complete grace evidence and commit-gated containment in an owned replica set.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { authenticationEnvironment } = require('../support/authentication-config.cjs');
const { parseAuthenticationSettings } = require('../../dist/config/authentication');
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
const securityModule = require('../../dist/shared/email/security-events');
const { createSessionService } = require('../../dist/modules/sessions/sessions.service');
const { createRefreshService } = require('../../dist/modules/sessions/refresh.service');
const { createSessionAuthorization } = require('../../dist/modules/sessions/sessions.auth-facts');
const { createAccessTokens } = require('../../dist/modules/auth/access-token');
const {
  deploymentAudience,
  parseRefreshCredential,
  prepareRefresh,
  refreshMacInput,
} = require('../../dist/modules/sessions/refresh-credential');
const { lockUserForSessionMutation } = require('../../dist/modules/users/users.session-fence');
const User = require('../../dist/modules/users/users.model');
const context = useTestDatabase();
const jwtSecret = 'synthetic-refresh-jwt-key-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
const baseVariables = authenticationEnvironment({
  AUTH_POLICIES_JSON: JSON.stringify({
    gcra: { refreshSession: { requests: 6, periodSeconds: 60, burst: 7 } },
  }),
});
const settings = parseAuthenticationSettings(baseVariables, 'test', jwtSecret);
const epoch = Date.parse('2035-01-01T00:00:00.000Z');
let clock = epoch;
const db = () => mongoose.connection.db;
const sessions = () => db().collection('sessions', { promoteBuffers: true });
const users = () => db().collection('users');
const events = () => db().collection(securityEventsCollection);
const rate = createRateLimitService({
  connection: mongoose.connection,
  environment: 'test',
  pseudonymKey: settings.rateLimitKey,
  testClock: () => new Date(clock),
});
const creation = createSessionService({
  connection: mongoose.connection,
  environment: 'test',
  settings,
  transactions: rate,
  testClock: () => new Date(clock),
});
const audience = deploymentAudience('test', settings.access.audience);
const key = settings.refreshKeys.keys[0];
const ip = '192.0.2.10';
function service(overrides = {}) {
  return createRefreshService({
    connection: mongoose.connection,
    environment: 'test',
    settings,
    jwtSecret,
    rateLimits: rate,
    sendSecurityEvent: async () => {},
    testClock: () => new Date(clock),
    ...overrides,
  });
}
async function reset() {
  clock = epoch;
  for (const name of [
    'sessions',
    'users',
    securityEventsCollection,
    deliveriesCollection,
    stateCollectionName,
    quotaCollectionName,
  ])
    await db().collection(name).deleteMany({});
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
  const created = await creation.create({
    userId: user._id.toHexString(),
    browser: 'Synthetic Browser',
    os: 'Synthetic OS',
  });
  return {
    user,
    created,
    token: created.refreshToken,
    id: new mongoose.Types.ObjectId(created.id),
  };
}
const load = (fixture) => sessions().findOne({ _id: fixture.id });
const sign = (candidate, secret = key.secret) =>
  `${candidate.body}.${crypto.createHmac('sha256', secret).update(refreshMacInput(candidate.body, audience)).digest('base64url')}`;
const fieldInvariant = (row) => ({
  id: row._id,
  userId: row.userId,
  name: row.name,
  createdAt: row.createdAt,
  managementAllowedAt: row.managementAllowedAt,
  credentialVersion: row.credentialVersion,
  scope: row.scope,
  lastActiveAt: row.lastActiveAt,
});
function unknown() {
  const error = new mongoose.mongo.MongoServerError({
    code: 91,
    errmsg: 'synthetic ambiguous commit',
  });
  error.addErrorLabel('UnknownTransactionCommitResult');
  return error;
}
before(
  async () => {
    await context.ready;
    await User.createCollection();
    await User.createIndexes();
    await ensureRateLimitIndexes(mongoose.connection);
    await ensureSessionIndexes(mongoose.connection);
    await ensureEmailIndexes(mongoose.connection);
    assert.equal(
      (await events().listIndexes().toArray()).find(
        (entry) => entry.name === 'security_session_kind_unique',
      ).unique,
      true,
    );
  },
  { timeout: 20000 },
);

test('first credential rotates once with matching Access epoch and unchanged identity/cooldown; onboarding never extends', async () => {
  for (const complete of [true, false]) {
    await reset();
    const fixture = await pair(complete),
      before = await load(fixture);
    clock += 1000;
    const result = await service().refresh(fixture.token, ip),
      after = await load(fixture);
    assert.notEqual(result.refreshToken, fixture.token);
    assert.equal(after.currentGeneration, 1);
    assert.deepEqual(fieldInvariant(after), fieldInvariant(before));
    assert.equal(after.lastRotatedAt.getTime(), clock);
    assert.equal(after.recentConsumptions[0].consumedAt.getTime(), clock);
    assert.equal(
      after.idleExpiresAt.getTime(),
      complete ? clock + 30 * 86400000 : before.idleExpiresAt.getTime(),
    );
    assert.deepEqual(after.recentConsumptions[0].tokenDigest, before.currentTokenDigest);
    const access = createAccessTokens({
      secret: jwtSecret,
      issuer: settings.access.issuer,
      audience: settings.access.audience,
      lifetimeSeconds: 900,
    }).verify(result.accessToken);
    assert.equal(access.credentialVersion, 1);
    assert.equal(access.purpose, complete ? 'full' : 'onboarding');
    assert.equal(await events().countDocuments(), 0);
    assert.equal(await sessions().countDocuments(), 1);
  }
});
test('concurrent submissions produce one committed successor, only grace conflicts for losers', async () => {
  await reset();
  const fixture = await pair();
  const results = await Promise.allSettled(
    Array.from({ length: 4 }, () => service().refresh(fixture.token, ip)),
  );
  assert.equal(results.filter((item) => item.status === 'fulfilled').length, 1);
  assert.ok(
    results
      .filter((item) => item.status === 'rejected')
      .every((item) => item.reason.errorCode === 'REFRESH_CONFLICT'),
  );
  const row = await load(fixture);
  assert.equal(row.currentGeneration, 1);
  assert.equal(row.recentConsumptions.length, 1);
  assert.equal(row.revokedAt, null);
});
test('several live consumptions preserve individual inclusive grace; later admitted reuse revokes only affected Session once', async () => {
  await reset();
  const fixture = await pair(),
    other = await creation.create({ userId: fixture.user._id.toHexString() });
  const sends = [];
  const refresh = service({
    sendSecurityEvent: async (id) => {
      assert.ok((await load(fixture)).revokedAt);
      sends.push(id);
      throw new Error('synthetic mail unavailable');
    },
  });
  const first = await refresh.refresh(fixture.token, ip);
  clock += 1000;
  const second = await refresh.refresh(first.refreshToken, ip);
  clock += 1000;
  await refresh.refresh(second.refreshToken, ip);
  clock = epoch + 5000;
  await assert.rejects(
    refresh.refresh(fixture.token, ip),
    (error) => error.errorCode === 'REFRESH_CONFLICT',
  );
  clock = epoch + 5001;
  await assert.rejects(
    refresh.refresh(fixture.token, ip),
    (error) => error.errorCode === 'REFRESH_TOKEN_INVALID',
  );
  const row = await load(fixture);
  assert.ok(row.revokedAt);
  assert.equal(await events().countDocuments(), 1);
  assert.equal(sends.length, 1);
  assert.equal(
    (await sessions().findOne({ _id: new mongoose.Types.ObjectId(other.id) })).revokedAt,
    null,
  );
  await assert.rejects(
    refresh.refresh(second.refreshToken, ip),
    (error) => error.errorCode === 'SESSION_REVOKED',
  );
  assert.equal(await events().countDocuments(), 1);
  assert.equal(sends.length, 1);
  const authorization = createSessionAuthorization({
    connection: mongoose.connection,
    environment: 'test',
    activityUpdateSeconds: 300,
    testClock: () => new Date(clock),
  });
  await assert.rejects(
    authorization.load({
      sub: fixture.user._id.toHexString(),
      sid: fixture.created.id,
      purpose: 'full',
      credentialVersion: 1,
    }),
    (error) => error.errorCode === 'SESSION_REVOKED',
  );
});
test('current digest mismatch, future sequence and previous epoch never revoke or create successors', async () => {
  await reset();
  const fixture = await pair(),
    refresh = service();
  for (const candidate of [
    prepareRefresh(fixture.created.id, 1, 0, settings.refreshKeys, audience),
    prepareRefresh(fixture.created.id, 1, 1, settings.refreshKeys, audience),
    prepareRefresh(fixture.created.id, 2, 0, settings.refreshKeys, audience),
  ]) {
    await assert.rejects(
      refresh.refresh(sign(candidate), ip),
      (error) => error.errorCode === 'REFRESH_TOKEN_INVALID',
    );
  }
  await sessions().updateOne({ _id: fixture.id }, { $set: { credentialVersion: 2 } });
  await assert.rejects(
    refresh.refresh(fixture.token, ip),
    (error) => error.errorCode === 'REFRESH_TOKEN_INVALID',
  );
  assert.equal((await load(fixture)).revokedAt, null);
  assert.equal((await load(fixture)).currentGeneration, 0);
  assert.equal(await events().countDocuments(), 0);
});
test('invalid MAC/unknown or removed key cannot look up the target Session', async (context) => {
  await reset();
  const fixture = await pair();
  let targets = 0;
  const original = mongoose.mongo.Collection.prototype.aggregate;
  const mock = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'aggregate',
    function (...args) {
      if (this.collectionName === 'sessions') targets++;
      return original.apply(this, args);
    },
  );
  try {
    const fields = fixture.token.split('.');
    fields[6] = Buffer.alloc(32, 7).toString('base64url');
    await assert.rejects(
      service().refresh(fields.join('.'), ip),
      (error) => error.errorCode === 'REFRESH_TOKEN_INVALID',
    );
    fields[1] = 'unknown';
    await assert.rejects(service().refresh(fields.join('.'), ip));
    const removed = {
      ...settings,
      refreshKeys: {
        activeKeyId: 'new',
        keys: [{ id: 'new', secret: 'synthetic-new-key-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' }],
      },
    };
    await assert.rejects(service({ settings: removed }).refresh(fixture.token, ip));
    assert.equal(targets, 0);
  } finally {
    mock.mock.restore();
  }
  assert.equal((await load(fixture)).revokedAt, null);
});
test('ring capacity rejects before consumption; outside-ring retained-key historical forgery has the accepted targeted DoS limitation', async () => {
  await reset();
  const fixture = await pair();
  clock += 10000;
  const candidate = prepareRefresh(fixture.created.id, 1, 9, settings.refreshKeys, audience);
  await sessions().updateOne(
    { _id: fixture.id },
    {
      $set: {
        currentGeneration: 9,
        currentTokenDigest: candidate.digest,
        lastRotatedAt: new Date(clock),
        lastRefreshedAt: new Date(clock),
        recentConsumptions: Array.from({ length: 8 }, (_, i) => ({
          generation: i + 1,
          tokenDigest: Buffer.alloc(32, i + 1),
          consumedAt: new Date(clock),
        })),
      },
    },
  );
  await assert.rejects(
    service().refresh(sign(candidate), ip),
    (error) => error.errorCode === 'RATE_LIMIT_EXCEEDED' && error.retryAfterSeconds === 6,
  );
  assert.equal((await load(fixture)).currentGeneration, 9);
  assert.equal((await load(fixture)).recentConsumptions.length, 8);
  const inRing = prepareRefresh(fixture.created.id, 1, 8, settings.refreshKeys, audience);
  await assert.rejects(
    service().refresh(sign(inRing), ip),
    (error) => error.errorCode === 'REFRESH_TOKEN_INVALID',
  );
  assert.equal((await load(fixture)).revokedAt, null);
  const outside = prepareRefresh(fixture.created.id, 1, 0, settings.refreshKeys, audience);
  await assert.rejects(
    service().refresh(sign(outside), ip),
    (error) => error.errorCode === 'REFRESH_TOKEN_INVALID',
  );
  assert.ok((await load(fixture)).revokedAt);
  assert.equal(await events().countDocuments(), 1);
});
test('rotation migrates to the current signer; staged keys do not become local signers and retired key recognition is bounded', async () => {
  await reset();
  const fixture = await pair();
  const newer = parseAuthenticationSettings(
    {
      ...baseVariables,
      REFRESH_KEYS_JSON: JSON.stringify({
        activeKeyId: 'new',
        keys: [
          { id: key.id, secret: key.secret, lastSignedAt: new Date(clock).toISOString() },
          { id: 'new', secret: 'synthetic-new-key-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
        ],
      }),
    },
    'test',
    jwtSecret,
  );
  const result = await service({ settings: newer }).refresh(fixture.token, ip);
  assert.equal(parseRefreshCredential(result.refreshToken).keyId, 'new');
  assert.equal((await load(fixture)).currentRefreshKeyId, 'new');
  clock = epoch + 35 * 86400000 + 1;
  await assert.rejects(
    service({ settings: newer }).refresh(fixture.token, ip),
    (error) => error.errorCode === 'REFRESH_TOKEN_INVALID',
  );
  assert.equal((await load(fixture)).revokedAt, null);
});
test('expiry/revocation/suspension races and generation exhaustion cannot revive a Session', async () => {
  for (const change of ['expired', 'revoked', 'suspended', 'exhausted']) {
    await reset();
    const fixture = await pair();
    let raw = fixture.token;
    if (change === 'expired') clock += 30 * 86400000;
    if (change === 'revoked')
      await sessions().updateOne(
        { _id: fixture.id },
        { $set: { revokedAt: new Date(clock), revocationReason: 'synthetic' } },
      );
    if (change === 'suspended')
      await rate.withTransaction(async (session) => {
        await lockUserForSessionMutation({
          connection: mongoose.connection,
          session,
          userId: fixture.user._id,
          environment: 'test',
          testTime: new Date(clock),
        });
        await users().updateOne(
          { _id: fixture.user._id },
          { $set: { status: 'suspended' } },
          { session },
        );
      });
    if (change === 'exhausted') {
      const pending = prepareRefresh(
        fixture.created.id,
        1,
        0xffffffff,
        settings.refreshKeys,
        audience,
      );
      raw = sign(pending);
      await sessions().updateOne(
        { _id: fixture.id },
        {
          $set: {
            currentGeneration: 0xffffffff,
            currentTokenDigest: pending.digest,
            lastRotatedAt: new Date(clock),
            lastRefreshedAt: new Date(clock),
          },
        },
      );
    }
    await assert.rejects(service().refresh(raw, ip));
    assert.equal(await sessions().countDocuments(), 1);
    if (change === 'revoked') assert.ok((await load(fixture)).revokedAt);
    assert.equal(await events().countDocuments(), 0);
  }
});
test('guarded mutation time, not earlier reservation time, is recorded; expiry during paused write rolls back consumption', async () => {
  await reset();
  const fixture = await pair();
  let calls = 0;
  const advancing = () => {
    calls++;
    if (calls === 4) clock += 100;
    return new Date(clock);
  };
  await service({ testClock: advancing }).refresh(fixture.token, ip);
  assert.equal((await load(fixture)).recentConsumptions[0].consumedAt.getTime(), epoch + 100);
  await reset();
  const expiring = await pair(false);
  calls = 0;
  const crossing = () => {
    calls++;
    if (calls === 4) clock = epoch + 86400000;
    return new Date(clock);
  };
  await assert.rejects(
    service({ testClock: crossing }).refresh(expiring.token, ip),
    (error) => error.errorCode === 'SESSION_EXPIRED',
  );
  assert.equal((await load(expiring)).currentGeneration, 0);
});
test('clock rollback fails without falsely revoking an old credential', async () => {
  await reset();
  const fixture = await pair();
  await service().refresh(fixture.token, ip);
  clock--;
  await assert.rejects(
    service().refresh(fixture.token, ip),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
  assert.equal((await load(fixture)).revokedAt, null);
  assert.equal(await events().countDocuments(), 0);
});
test('event persistence failure rolls back compromise revocation; mail ledger readiness does not block containment', async (context) => {
  await reset();
  const fixture = await pair();
  await service().refresh(fixture.token, ip);
  clock += 10000;
  const original = securityModule.createSecurityEventWriter;
  const mock = context.mock.method(securityModule, 'createSecurityEventWriter', (options) => {
    const writer = original(options);
    return {
      ...writer,
      record: async (...args) => {
        await writer.record(...args);
        throw new Error('synthetic event rollback');
      },
    };
  });
  try {
    await assert.rejects(service().refresh(fixture.token, ip));
    assert.equal((await load(fixture)).revokedAt, null);
    assert.equal(await events().countDocuments(), 0);
  } finally {
    mock.mock.restore();
  }
  await db().collection(deliveriesCollection).drop();
  try {
    await assert.rejects(
      service().refresh(fixture.token, ip),
      (error) => error.errorCode === 'REFRESH_TOKEN_INVALID',
    );
    assert.ok((await load(fixture)).revokedAt);
    assert.equal(await events().countDocuments(), 1);
  } finally {
    await ensureEmailIndexes(mongoose.connection);
  }
});
test('unknown commit signs only after confirmed outcome; unresolved successful DB commit never signs successor', async (context) => {
  const nativeStart = mongoose.connection.startSession.bind(mongoose.connection);
  for (const unresolved of [false, true]) {
    await reset();
    const fixture = await pair();
    let commits = 0,
      successorMacs = 0,
      confirmed = false;
    const nativeHmac = crypto.createHmac;
    const hmacMock = context.mock.method(crypto, 'createHmac', (...args) => {
      const hmac = nativeHmac(...args),
        update = hmac.update;
      hmac.update = function (data, ...rest) {
        if (
          typeof data === 'string' &&
          data.startsWith('UniCon/refresh/r1\0') &&
          data.split('\0').at(-1).split('.')[4] === '1'
        ) {
          assert.equal(confirmed, true);
          successorMacs++;
        }
        return update.call(this, data, ...rest);
      };
      return hmac;
    });
    const startMock = context.mock.method(mongoose.connection, 'startSession', async (...args) => {
      const session = await nativeStart(...args),
        commit = session.commitTransaction.bind(session);
      let rotation = false;
      session.commitTransaction = async () => {
        if (session.inTransaction()) {
          const row = await sessions().findOne({ _id: fixture.id }, { session });
          rotation = rotation || row?.currentGeneration === 1;
        }
        await commit();
        if (rotation) {
          commits++;
          if (unresolved || commits === 1) throw unknown();
          confirmed = true;
        }
      };
      return session;
    });
    try {
      if (unresolved)
        await assert.rejects(
          service().refresh(fixture.token, ip),
          (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
        );
      else assert.ok((await service().refresh(fixture.token, ip)).refreshToken);
      assert.equal(successorMacs, unresolved ? 0 : 1);
      assert.ok(commits >= 2);
      assert.equal((await load(fixture)).currentGeneration, 1);
    } finally {
      startMock.mock.restore();
      hmacMock.mock.restore();
    }
  }
});
test('post-commit failure/lost response retain the slot and consumed credential never recovers the successor', async () => {
  await reset();
  const fixture = await pair();
  let count = 0;
  await assert.rejects(
    service({ testMonotonicClock: () => (count++ === 0 ? 0 : 30001) }).refresh(fixture.token, ip),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
  assert.equal((await load(fixture)).currentGeneration, 1);
  assert.equal((await load(fixture)).revokedAt, null);
  await assert.rejects(
    service().refresh(fixture.token, ip),
    (error) => error.errorCode === 'REFRESH_CONFLICT',
  );
  assert.equal(await sessions().countDocuments(), 1);
});

test('revocation/suspension committed between snapshot admission and User fence wins without resurrection', async (context) => {
  for (const kind of ['revoked', 'suspended']) {
    await reset();
    const fixture = await pair();
    const native = mongoose.mongo.Collection.prototype.updateOne;
    let injected = false;
    const hook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'updateOne',
      async function (...args) {
        if (!injected && this.collectionName === 'users' && args[1]?.$inc?.sessionMutationVersion) {
          injected = true;
          await rate.withTransaction(async (session) => {
            await lockUserForSessionMutation({
              connection: mongoose.connection,
              session,
              userId: fixture.user._id,
              environment: 'test',
              testTime: new Date(clock),
            });
            if (kind === 'suspended')
              await users().updateOne(
                { _id: fixture.user._id },
                { $set: { status: 'suspended' } },
                { session },
              );
            else {
              const {
                revokeSessionInTransaction,
              } = require('../../dist/modules/sessions/session-revocation');
              await revokeSessionInTransaction({
                connection: mongoose.connection,
                session,
                userId: fixture.user._id,
                sessionId: fixture.id,
                reason: 'userRevoked',
                observedAt: new Date(clock),
                environment: 'test',
                testClock: () => new Date(clock),
              });
            }
          });
        }
        return native.apply(this, args);
      },
    );
    try {
      await assert.rejects(
        service().refresh(fixture.token, ip),
        (error) =>
          error.errorCode === (kind === 'revoked' ? 'SESSION_REVOKED' : 'ACCOUNT_INACTIVE'),
      );
      assert.equal(injected, true);
      assert.equal((await load(fixture)).currentGeneration, 0);
      assert.equal(await events().countDocuments(), 0);
      assert.equal(await sessions().countDocuments(), 1);
    } finally {
      hook.mock.restore();
    }
  }
});

test('concurrent rename/activity survives rotation retry; previous epoch cannot revoke an elevated Session', async (context) => {
  await reset();
  const fixture = await pair();
  clock += 600000;
  const native = mongoose.mongo.Collection.prototype.findOneAndUpdate;
  let injected = false;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'findOneAndUpdate',
    async function (...args) {
      if (!injected && this.collectionName === 'sessions' && Array.isArray(args[1])) {
        injected = true;
        await sessions().updateOne(
          { _id: fixture.id },
          { $set: { name: 'Renamed during rotation', lastActiveAt: new Date(clock) } },
        );
      }
      return native.apply(this, args);
    },
  );
  let result;
  try {
    result = await service().refresh(fixture.token, ip);
  } finally {
    hook.mock.restore();
  }
  const row = await load(fixture);
  assert.equal(injected, true);
  assert.equal(row.name, 'Renamed during rotation');
  assert.equal(row.lastActiveAt.getTime(), clock);
  assert.equal(row.currentGeneration, 1);
  // Synthetic P6 transition only; real elevation orchestration remains P6.
  const elevated = prepareRefresh(fixture.created.id, 2, 0, settings.refreshKeys, audience);
  await sessions().updateOne(
    { _id: fixture.id },
    {
      $set: {
        credentialVersion: 2,
        currentGeneration: 0,
        currentTokenDigest: elevated.digest,
        recentConsumptions: [],
      },
    },
  );
  clock += 10000;
  await assert.rejects(
    service().refresh(result.refreshToken, ip),
    (error) => error.errorCode === 'REFRESH_TOKEN_INVALID',
  );
  assert.equal((await load(fixture)).revokedAt, null);
  assert.equal(await events().countDocuments(), 0);
});

test('rolled-back rotation candidate is replaced; concurrent historical reuse deduplicates containment', async (context) => {
  await reset();
  const fixture = await pair();
  const native = mongoose.mongo.Collection.prototype.findOneAndUpdate;
  let losingDigest;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'findOneAndUpdate',
    async function (...args) {
      const result = await native.apply(this, args);
      if (!losingDigest && this.collectionName === 'sessions' && Array.isArray(args[1]) && result) {
        losingDigest = Buffer.from(result.currentTokenDigest);
        const error = new mongoose.mongo.MongoServerError({
          code: 112,
          errmsg: 'synthetic aborted rotation',
        });
        error.addErrorLabel('TransientTransactionError');
        throw error;
      }
      return result;
    },
  );
  try {
    await service().refresh(fixture.token, ip);
  } finally {
    hook.mock.restore();
  }
  const row = await load(fixture);
  assert.ok(losingDigest);
  assert.notDeepEqual(row.currentTokenDigest, losingDigest);
  assert.equal(row.currentGeneration, 1);
  assert.equal(row.recentConsumptions.length, 1);
  clock += 10000;
  let deliveries = 0;
  const refresh = service({
    sendSecurityEvent: async () => {
      deliveries++;
    },
  });
  const results = await Promise.allSettled(
    Array.from({ length: 3 }, () => refresh.refresh(fixture.token, ip)),
  );
  assert.equal(
    results.every((result) => result.status === 'rejected'),
    true,
  );
  assert.equal((await load(fixture)).currentGeneration, 1);
  assert.ok((await load(fixture)).revokedAt);
  assert.equal(await events().countDocuments(), 1);
  assert.equal(deliveries, 1);
});

test('default burst two charges conflict admission; exhausted Session policy neither rotates nor bypasses containment', async () => {
  await reset();
  const fixture = await pair();
  const defaults = parseAuthenticationSettings(authenticationEnvironment(), 'test', jwtSecret);
  const refresh = service({ settings: defaults });
  await refresh.refresh(fixture.token, ip);
  await assert.rejects(
    refresh.refresh(fixture.token, ip),
    (error) => error.errorCode === 'REFRESH_CONFLICT',
  );
  await assert.rejects(
    refresh.refresh(fixture.token, ip),
    (error) => error.errorCode === 'RATE_LIMIT_EXCEEDED' && error.retryAfterSeconds > 0,
  );
  clock += 5001;
  await assert.rejects(
    refresh.refresh(fixture.token, ip),
    (error) => error.errorCode === 'RATE_LIMIT_EXCEEDED',
  );
  assert.equal((await load(fixture)).currentGeneration, 1);
  assert.equal((await load(fixture)).revokedAt, null);
  assert.equal(await events().countDocuments(), 0);
  clock = epoch + 10000;
  await assert.rejects(
    refresh.refresh(fixture.token, ip),
    (error) => error.errorCode === 'REFRESH_TOKEN_INVALID',
  );
  assert.ok((await load(fixture)).revokedAt);
  assert.equal(await events().countDocuments(), 1);
});

test('2,000 sequential rotations keep one constant-size Session and no token history while an old retained-key credential still proves reuse', async () => {
  await reset();
  const fixture = await pair();
  const refresh = service();
  const original = await load(fixture);
  let storedBytes;
  let raw = fixture.token;
  for (let generation = 1; generation <= 2000; generation++) {
    clock += 10000;
    raw = (await refresh.refresh(raw, ip)).refreshToken;
    const row = await load(fixture);
    assert.equal(row.currentGeneration, generation);
    assert.equal(row.recentConsumptions.length, 1);
    const size = mongoose.mongo.BSON.calculateObjectSize(row);
    storedBytes ??= size;
    assert.equal(size, storedBytes);
    assert.equal(parseRefreshCredential(raw).generation, generation);
    assert.ok(row.recentConsumptions.length <= settings.policies.sessions.graceRingCapacity);
    assert.deepEqual(fieldInvariant(row), fieldInvariant(original));
    const persisted = JSON.stringify(row);
    assert.ok(!persisted.includes(raw));
    assert.ok(!persisted.includes(raw.split('.')[5]));
  }
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal(await events().countDocuments(), 0);
  assert.equal((await db().listCollections({ name: 'refreshTokens' }).toArray()).length, 0);
  clock += 10000;
  await assert.rejects(
    refresh.refresh(fixture.token, ip),
    (error) => error.errorCode === 'REFRESH_TOKEN_INVALID',
  );
  assert.ok((await load(fixture)).revokedAt);
});

test('inactive User refusals spend inner admission; integrity failures still roll back the reservation and fence', async () => {
  for (const status of ['suspended', 'deleted', 'corrupt']) {
    await reset();
    const fixture = await pair();
    const before = (await users().findOne({ _id: fixture.user._id })).sessionMutationVersion;
    await users().updateOne(
      { _id: fixture.user._id },
      { $set: status === 'corrupt' ? { emailVerifiedAt: 'invalid' } : { status } },
    );
    const defaults = parseAuthenticationSettings(authenticationEnvironment(), 'test', jwtSecret);
    const refresh = service({ settings: defaults });
    const { createRateLimitKeys } = require('../../dist/shared/rate-limit/rate-limit.keys');
    const {
      createAuthenticationRateLimitPolicies,
    } = require('../../dist/shared/rate-limit/rate-limit.policies');
    const keys = createRateLimitKeys(defaults.rateLimitKey, 'test');
    const policy = createAuthenticationRateLimitPolicies(defaults.policies).refreshSession;
    const stateId = keys.key(policy.id, { kind: 'session', value: fixture.created.id });
    for (let attempt = 0; attempt < 2; attempt++)
      await assert.rejects(
        refresh.refresh(fixture.token, ip),
        (error) =>
          error.errorCode ===
          (status === 'corrupt' ? 'AUTHENTICATION_UNAVAILABLE' : 'ACCOUNT_INACTIVE'),
      );
    const state = await db().collection(stateCollectionName).findOne({ _id: stateId });
    const after = (await users().findOne({ _id: fixture.user._id })).sessionMutationVersion;
    if (status === 'corrupt') {
      assert.equal(state, null);
      assert.equal(after, before);
    } else {
      assert.ok(state);
      assert.equal(after, before + 2);
      await assert.rejects(
        refresh.refresh(fixture.token, ip),
        (error) => error.errorCode === 'RATE_LIMIT_EXCEEDED',
      );
    }
    assert.equal((await load(fixture)).currentGeneration, 0);
    assert.equal((await load(fixture)).revokedAt, null);
    assert.equal(await events().countDocuments(), 0);
    const ipId = keys.key(createAuthenticationRateLimitPolicies(defaults.policies).refreshIp.id, {
      kind: 'ip',
      value: ip,
    });
    assert.ok(await db().collection(stateCollectionName).findOne({ _id: ipId }));
  }
});

test('verification key expiring after admission commits inner spending without rotation or compromise revocation', async () => {
  await reset();
  const fixture = await pair();
  const newer = parseAuthenticationSettings(
    {
      ...baseVariables,
      REFRESH_KEYS_JSON: JSON.stringify({
        activeKeyId: 'new',
        keys: [
          { id: key.id, secret: key.secret, lastSignedAt: new Date(epoch).toISOString() },
          { id: 'new', secret: 'synthetic-new-key-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
        ],
      }),
    },
    'test',
    jwtSecret,
  );
  clock = epoch + 29 * 86400000;
  await service({ settings: newer }).refresh(fixture.token, ip);
  clock = epoch + 35 * 86400000 - 1;
  const before = (await users().findOne({ _id: fixture.user._id })).sessionMutationVersion;
  let calls = 0;
  await assert.rejects(
    service({
      settings: newer,
      testClock: () => {
        if (++calls === 2) clock += 2;
        return new Date(clock);
      },
    }).refresh(fixture.token, ip),
    (error) => error.errorCode === 'REFRESH_TOKEN_INVALID',
  );
  assert.equal(
    (await users().findOne({ _id: fixture.user._id })).sessionMutationVersion,
    before + 1,
  );
  assert.equal((await load(fixture)).currentGeneration, 1);
  assert.equal((await load(fixture)).revokedAt, null);
  assert.equal(await events().countDocuments(), 0);
  const { createRateLimitKeys } = require('../../dist/shared/rate-limit/rate-limit.keys');
  const {
    createAuthenticationRateLimitPolicies,
  } = require('../../dist/shared/rate-limit/rate-limit.policies');
  const stateId = createRateLimitKeys(newer.rateLimitKey, 'test').key(
    createAuthenticationRateLimitPolicies(newer.policies).refreshSession.id,
    { kind: 'session', value: fixture.created.id },
  );
  const state = await db().collection(stateCollectionName).findOne({ _id: stateId });
  assert.ok(state.lastObservedAt.getTime() >= epoch + 35 * 86400000 - 1);
});

test('majority proof and subsequent authorization/JWT work share the full issuance bound', async (context) => {
  const jwt = require('jsonwebtoken');
  for (const phase of ['majority', 'account', 'jwt']) {
    await reset();
    const fixture = await pair();
    let monotonic = 0,
      injected = false,
      jwtCalls = 0;
    const nativeRead = mongoose.mongo.Collection.prototype.findOne;
    const readHook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'findOne',
      async function (...args) {
        const result = await nativeRead.apply(this, args);
        if (
          !injected &&
          ((phase === 'majority' && args[1]?.readConcern?.level === 'majority') ||
            (phase === 'account' &&
              this.collectionName === 'users' &&
              args[1]?.projection?.onboardingCompletedAt &&
              !args[1]?.projection?.emailVerifiedAt))
        ) {
          injected = true;
          monotonic = 30001;
        }
        return result;
      },
    );
    const nativeSign = jwt.sign;
    const signHook = context.mock.method(jwt, 'sign', (...args) => {
      jwtCalls++;
      const result = nativeSign(...args);
      if (phase === 'jwt') {
        injected = true;
        monotonic = 30001;
      }
      return result;
    });
    try {
      await assert.rejects(
        service({ testMonotonicClock: () => monotonic }).refresh(fixture.token, ip),
        (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
      );
      assert.equal(injected, true);
      assert.equal(jwtCalls, phase === 'jwt' ? 1 : 0);
      assert.equal((await load(fixture)).currentGeneration, 1);
      assert.equal((await load(fixture)).revokedAt, null);
      assert.equal(await sessions().countDocuments(), 1);
      assert.equal(await events().countDocuments(), 0);
    } finally {
      readHook.mock.restore();
      signHook.mock.restore();
    }
  }
});

test('slow post-commit account read cannot return expired onboarding credentials and shortens full expiresIn without a future iat', async (context) => {
  for (const complete of [false, true]) {
    await reset();
    const fixture = await pair(complete);
    clock = epoch + 86400000 - 1000;
    let monotonic = 0,
      injected = false;
    const nativeRead = mongoose.mongo.Collection.prototype.findOne;
    const hook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'findOne',
      async function (...args) {
        const result = await nativeRead.apply(this, args);
        if (
          !injected &&
          this.collectionName === 'users' &&
          args[1]?.projection?.onboardingCompletedAt &&
          !args[1]?.projection?.emailVerifiedAt
        ) {
          injected = true;
          clock += 1500;
          monotonic += 1500;
        }
        return result;
      },
    );
    try {
      const operation = service({ testMonotonicClock: () => monotonic }).refresh(fixture.token, ip);
      if (!complete)
        await assert.rejects(operation, (error) => error.errorCode === 'SESSION_EXPIRED');
      else {
        const result = await operation;
        const claims = createAccessTokens({
          secret: jwtSecret,
          issuer: settings.access.issuer,
          audience: settings.access.audience,
          lifetimeSeconds: 900,
        }).verify(result.accessToken);
        assert.ok(result.expiresIn > 0);
        assert.ok(result.expiresIn <= Math.floor((claims.exp * 1000 - clock) / 1000));
        assert.ok(claims.iat <= Math.floor((clock - 1500) / 1000));
      }
      assert.equal(injected, true);
      assert.equal((await load(fixture)).currentGeneration, 1);
      assert.equal((await load(fixture)).revokedAt, null);
    } finally {
      hook.mock.restore();
    }
  }
});

test('post-commit revocation/suspension/scope/epoch changes observed after majority proof deny final credentials', async (context) => {
  const jwt = require('jsonwebtoken');
  for (const change of ['revoked', 'suspended', 'scope', 'epoch']) {
    await reset();
    const fixture = await pair();
    let injected = false,
      jwtCalls = 0;
    const nativeRead = mongoose.mongo.Collection.prototype.findOne;
    const readHook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'findOne',
      async function (...args) {
        const result = await nativeRead.apply(this, args);
        if (
          !injected &&
          this.collectionName === 'sessions' &&
          args[1]?.readConcern?.level === 'majority'
        ) {
          injected = true;
          await rate.withTransaction(async (session) => {
            await lockUserForSessionMutation({
              connection: mongoose.connection,
              session,
              userId: fixture.user._id,
              environment: 'test',
              testTime: new Date(clock),
            });
            if (change === 'suspended')
              await users().updateOne(
                { _id: fixture.user._id },
                { $set: { status: 'suspended' } },
                { session },
              );
            else if (change === 'revoked') {
              const {
                revokeSessionInTransaction,
              } = require('../../dist/modules/sessions/session-revocation');
              await revokeSessionInTransaction({
                connection: mongoose.connection,
                session,
                userId: fixture.user._id,
                sessionId: fixture.id,
                reason: 'userRevoked',
                observedAt: new Date(clock),
                environment: 'test',
                testClock: () => new Date(clock),
              });
            } else
              await sessions().updateOne(
                { _id: fixture.id },
                {
                  $set:
                    change === 'epoch'
                      ? { credentialVersion: 2 }
                      : {
                          scope: 'onboarding',
                          onboardingExpiresAt: new Date(epoch + 86400000),
                          idleExpiresAt: new Date(epoch + 86400000),
                        },
                  $inc: { mutationVersion: 1 },
                },
                { session },
              );
          });
        }
        return result;
      },
    );
    const nativeSign = jwt.sign;
    const signHook = context.mock.method(jwt, 'sign', (...args) => {
      jwtCalls++;
      return nativeSign(...args);
    });
    try {
      const expected =
        change === 'revoked'
          ? 'SESSION_REVOKED'
          : change === 'suspended'
            ? 'ACCOUNT_INACTIVE'
            : 'ACCESS_TOKEN_INVALID';
      await assert.rejects(
        service().refresh(fixture.token, ip),
        (error) => error.errorCode === expected,
      );
      assert.equal(injected, true);
      assert.equal(jwtCalls, 0);
      assert.equal((await load(fixture)).currentGeneration, 1);
      assert.equal(await sessions().countDocuments(), 1);
    } finally {
      readHook.mock.restore();
      signHook.mock.restore();
    }
  }
});

test('onboarding expiry during JWT signing is caught by the final return guard without undoing rotation', async (context) => {
  await reset();
  const fixture = await pair(false);
  clock = epoch + 86400000 - 1000;
  let monotonic = 0,
    signed = false;
  const jwt = require('jsonwebtoken');
  const nativeSign = jwt.sign;
  const hook = context.mock.method(jwt, 'sign', (...args) => {
    const result = nativeSign(...args);
    signed = true;
    clock += 1000;
    monotonic += 1000;
    return result;
  });
  try {
    await assert.rejects(
      service({ testMonotonicClock: () => monotonic }).refresh(fixture.token, ip),
      (error) => error.errorCode === 'SESSION_EXPIRED',
    );
    assert.equal(signed, true);
    assert.equal((await load(fixture)).currentGeneration, 1);
    assert.equal((await load(fixture)).revokedAt, null);
    assert.equal(await sessions().countDocuments(), 1);
  } finally {
    hook.mock.restore();
  }
});
