/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies private consistent Session read models and narrowly guarded naming in an owned replica set.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { authenticationEnvironment } = require('../support/authentication-config.cjs');
const { parseAuthenticationSettings } = require('../../dist/config/authentication');
const {
  createTransactionCoordinator,
} = require('../../dist/shared/database/transaction-coordinator');
const { operationalDefaults } = require('../../dist/shared/rate-limit/rate-limit.policies');
const {
  createSessionManagement,
} = require('../../dist/modules/sessions/sessions.management.service');
const { createSessionService } = require('../../dist/modules/sessions/sessions.service');
const { ensureSessionIndexes } = require('../../dist/modules/sessions/sessions.model');
const { createAccessTokens } = require('../../dist/modules/auth/access-token');
const User = require('../../dist/modules/users/users.model');
const context = useTestDatabase();
const jwtSecret = 'synthetic-management-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const settings = parseAuthenticationSettings(authenticationEnvironment(), 'test', jwtSecret);
const epoch = Date.parse('2035-01-01T00:00:00.000Z');
let clock = epoch;
const db = () => mongoose.connection.db;
const sessions = () => db().collection('sessions');
const users = () => db().collection('users');
const transactions = createTransactionCoordinator({
  connection: mongoose.connection,
  settings: {
    maxTransactionAttempts: operationalDefaults.maxTransactionAttempts,
    maxCommitAttempts: operationalDefaults.maxCommitAttempts,
    maxTimeMs: operationalDefaults.maxTimeMs,
  },
});
const tokens = createAccessTokens({ secret: jwtSecret, ...settings.access, lifetimeSeconds: 900 });
const creation = createSessionService({
  connection: mongoose.connection,
  environment: 'test',
  settings,
  transactions: { ...transactions, ready: async () => {} },
  testClock: () => new Date(clock),
});
const management = (overrides = {}) =>
  createSessionManagement({
    connection: mongoose.connection,
    environment: 'test',
    tokens,
    transactions,
    maxActiveSessions: 20,
    testClock: () => new Date(clock),
    ...overrides,
  });
async function reset() {
  clock = epoch;
  await users().deleteMany({});
  await sessions().deleteMany({});
}
async function user(complete = true) {
  const row = {
    _id: new mongoose.Types.ObjectId(),
    email: `${new mongoose.Types.ObjectId()}@college.invalid`,
    status: 'active',
    admin: false,
    emailVerifiedAt: new Date(clock - 1000),
    institutionId: new mongoose.Types.ObjectId(),
    onboardingCompletedAt: complete ? new Date(clock - 500) : null,
  };
  await users().insertOne(row);
  return row;
}
const create = (owner) => creation.create({ userId: owner._id.toHexString() });
const load = (created) => sessions().findOne({ _id: new mongoose.Types.ObjectId(created.id) });
async function access(owner, created) {
  const row = await load(created);
  return tokens.issue({
    userId: owner._id.toHexString(),
    sessionId: created.id,
    purpose: row.scope,
    credentialVersion: row.credentialVersion,
    now: new Date(clock),
    deadline: row.idleExpiresAt,
  }).accessToken;
}
async function actor(complete = true, mature = true) {
  clock = mature ? epoch - 2 * 86400000 : epoch;
  const owner = await user(complete),
    created = await create(owner);
  clock = epoch;
  return { owner, created, token: await access(owner, created) };
}
const code = (expected) => (error) => error.errorCode === expected;
before(
  async () => {
    await context.ready;
    await User.createCollection();
    await User.createIndexes();
    await ensureSessionIndexes(mongoose.connection);
  },
  { timeout: 20000 },
);

test('list returns exact own active DTOs in createdAt/id descending order without any writes', async () => {
  await reset();
  const entry = await actor(),
    second = await create(entry.owner),
    third = await create(entry.owner);
  const foreign = await user();
  await create(foreign);
  const terminal = await create(entry.owner);
  await sessions().updateOne(
    { _id: new mongoose.Types.ObjectId(terminal.id) },
    { $set: { revokedAt: new Date(clock), revocationReason: 'logout' } },
  );
  const expired = await create(entry.owner);
  await sessions().updateOne(
    { _id: new mongoose.Types.ObjectId(expired.id) },
    { $set: { createdAt: new Date(clock - 10000), idleExpiresAt: new Date(clock) } },
  );
  // Historical onboarding deadline must not constrain a full Session.
  await sessions().updateOne(
    { _id: new mongoose.Types.ObjectId(entry.created.id) },
    { $set: { onboardingExpiresAt: new Date(epoch - 86400000) } },
  );
  const before = await sessions().find({}).toArray(),
    owners = await users().find({}).toArray();
  let samples = 0;
  const result = await management({
    testClock: () => {
      samples++;
      return new Date(clock);
    },
  }).list(entry.token);
  assert.equal(samples, 1);
  assert.equal(result.activeCount, 3);
  assert.equal(result.activeCount, result.sessions.length);
  assert.equal(result.limit, 20);
  assert.equal(result.currentSessionId, entry.created.id);
  assert.equal(result.canManageOtherSessions, true);
  const tied = [second.id, third.id].sort().reverse();
  assert.deepEqual(
    result.sessions.map((row) => row.id),
    [...tied, entry.created.id],
  );
  assert.deepEqual(
    Object.keys(result).sort(),
    [
      'limit',
      'activeCount',
      'currentSessionId',
      'managementAllowedAt',
      'canManageOtherSessions',
      'sessions',
    ].sort(),
  );
  for (const row of result.sessions) {
    assert.deepEqual(
      Object.keys(row).sort(),
      ['id', 'name', 'browser', 'os', 'createdAt', 'lastActiveAt'].sort(),
    );
    assert.equal(row.name, null);
    assert.equal(row.browser, 'Unknown browser');
    assert.match(row.createdAt, /Z$/);
  }
  assert.deepEqual(await sessions().find({}).toArray(), before);
  assert.deepEqual(await users().find({}).toArray(), owners);
});
test('list permissions share onboarding, subsequent cooldown and exact boundary rules', async () => {
  for (const complete of [false, true]) {
    await reset();
    const entry = await actor(complete, false);
    assert.equal((await management().list(entry.token)).canManageOtherSessions, false);
    if (complete) {
      clock += 86400000 - 1;
      entry.token = await access(entry.owner, entry.created);
      assert.equal((await management().list(entry.token)).canManageOtherSessions, false);
      clock++;
      assert.equal((await management().list(entry.token)).canManageOtherSessions, true);
    }
  }
});
test('read snapshot keeps account, membership, count and names consistent across concurrent mutations', async (context) => {
  await reset();
  const entry = await actor(),
    target = await create(entry.owner);
  const native = mongoose.mongo.Collection.prototype.countDocuments;
  let injected = false;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'countDocuments',
    async function (...args) {
      if (!injected && this.collectionName === 'sessions') {
        injected = true;
        await users().updateOne({ _id: entry.owner._id }, { $set: { status: 'suspended' } });
        await sessions().updateOne(
          { _id: new mongoose.Types.ObjectId(target.id) },
          {
            $set: {
              name: 'Changed after snapshot',
              revokedAt: new Date(clock),
              revocationReason: 'logout',
            },
          },
        );
      }
      return native.apply(this, args);
    },
  );
  try {
    const result = await management().list(entry.token);
    assert.equal(result.activeCount, 2);
    assert.equal(result.sessions.find((row) => row.id === target.id).name, null);
  } finally {
    hook.mock.restore();
  }
  assert.equal(injected, true);
  await assert.rejects(management().list(entry.token), code('ACCOUNT_INACTIVE'));
});
test('list fails closed on hard-limit, count mismatch, missing current membership and corrupt metadata', async (context) => {
  for (const mode of ['limit', 'mismatch', 'missingCurrent', 'metadata']) {
    await reset();
    const entry = await actor();
    if (mode === 'limit') {
      const row = await load(entry.created);
      await sessions().insertMany(
        Array.from({ length: 20 }, () => ({ ...row, _id: new mongoose.Types.ObjectId() })),
      );
    }
    if (mode === 'metadata')
      await sessions().updateOne(
        { _id: new mongoose.Types.ObjectId(entry.created.id) },
        { $set: { browser: 'bad\nmetadata' } },
      );
    const native = mongoose.mongo.Collection.prototype.find;
    const count = mongoose.mongo.Collection.prototype.countDocuments;
    const hook =
      mode === 'missingCurrent'
        ? context.mock.method(mongoose.mongo.Collection.prototype, 'find', function (...args) {
            const cursor = native.apply(this, args);
            if (this.collectionName === 'sessions') {
              const toArray = cursor.toArray.bind(cursor);
              cursor.toArray = async () =>
                (await toArray()).map((row) => ({ ...row, _id: new mongoose.Types.ObjectId() }));
            }
            return cursor;
          })
        : mode === 'mismatch'
          ? context.mock.method(
              mongoose.mongo.Collection.prototype,
              'countDocuments',
              function (...args) {
                return this.collectionName === 'sessions'
                  ? Promise.resolve(2)
                  : count.apply(this, args);
              },
            )
          : undefined;
    try {
      await assert.rejects(management().list(entry.token), code('AUTHENTICATION_UNAVAILABLE'));
    } finally {
      hook?.mock.restore();
    }
  }
});
test('list retains current account, Session, epoch and JWT eligibility checks', async () => {
  for (const kind of ['status', 'revoked', 'expired', 'epoch', 'jwt']) {
    await reset();
    const entry = await actor();
    if (kind === 'status')
      await users().updateOne({ _id: entry.owner._id }, { $set: { status: 'deleted' } });
    if (kind === 'revoked')
      await sessions().updateOne(
        { _id: new mongoose.Types.ObjectId(entry.created.id) },
        { $set: { revokedAt: new Date(clock), revocationReason: 'logout' } },
      );
    if (kind === 'expired') clock = (await load(entry.created)).idleExpiresAt.getTime();
    if (kind === 'epoch')
      await sessions().updateOne(
        { _id: new mongoose.Types.ObjectId(entry.created.id) },
        { $inc: { credentialVersion: 1 } },
      );
    if (kind === 'jwt') clock += 900000;
    await assert.rejects(
      management().list(entry.token),
      code(
        {
          status: 'ACCOUNT_UNAVAILABLE',
          revoked: 'SESSION_REVOKED',
          expired: 'SESSION_EXPIRED',
          epoch: 'ACCESS_TOKEN_INVALID',
          jwt: 'ACCESS_TOKEN_EXPIRED',
        }[kind],
      ),
    );
  }
});

test('rename self works for full/onboarding without cooldown, supports null and identical name, and changes name only', async () => {
  for (const complete of [false, true]) {
    await reset();
    const entry = await actor(complete, false);
    const before = await load(entry.created);
    for (const name of [
      '  Laptop  ',
      'Laptop',
      '$currentTokenDigest',
      '<b>Device</b>',
      null,
      null,
    ]) {
      const result = await management().rename({
        accessToken: entry.token,
        targetId: entry.created.id,
        name,
      });
      assert.equal(result.name, typeof name === 'string' ? name.trim() : null);
      const after = await load(entry.created);
      assert.deepEqual({ ...after, name: before.name }, before);
    }
  }
});
test('rename permission precedence and uniform unknown/foreign/terminal targets preserve history', async () => {
  await reset();
  const entry = await actor(true, false),
    target = await create(entry.owner),
    foreignUser = await user(),
    foreign = await create(foreignUser);
  const expired = await create(entry.owner);
  await sessions().updateOne(
    { _id: new mongoose.Types.ObjectId(expired.id) },
    { $set: { createdAt: new Date(clock - 10000), idleExpiresAt: new Date(clock) } },
  );
  const revoked = await create(entry.owner);
  await sessions().updateOne(
    { _id: new mongoose.Types.ObjectId(revoked.id) },
    { $set: { revokedAt: new Date(clock), revocationReason: 'logout' } },
  );
  const ids = [
    target.id,
    foreign.id,
    expired.id,
    revoked.id,
    new mongoose.Types.ObjectId().toHexString(),
  ];
  for (const targetId of ids)
    await assert.rejects(
      management().rename({ accessToken: entry.token, targetId, name: 'Denied' }),
      code('SESSION_MANAGEMENT_RESTRICTED'),
    );
  clock += 86400000;
  entry.token = await access(entry.owner, entry.created);
  assert.equal(
    (await management().rename({ accessToken: entry.token, targetId: target.id, name: 'Allowed' }))
      .name,
    'Allowed',
  );
  const before = await sessions().find({}).toArray();
  for (const targetId of ids.slice(1))
    await assert.rejects(
      management().rename({ accessToken: entry.token, targetId, name: 'Denied' }),
      code('SESSION_NOT_FOUND'),
    );
  assert.deepEqual(await sessions().find({}).toArray(), before);
});
test('rename guarded target expiry and final caller JWT expiry roll back name and User fence', async () => {
  for (const phase of ['targetWrite', 'finalCaller']) {
    await reset();
    const entry = await actor(),
      target = await create(entry.owner);
    if (phase === 'targetWrite')
      await sessions().updateOne(
        { _id: new mongoose.Types.ObjectId(target.id) },
        { $set: { idleExpiresAt: new Date(clock + 1000) } },
      );
    const before = await load(target),
      beforeFence = (await users().findOne({ _id: entry.owner._id })).sessionMutationVersion;
    let samples = 0;
    const service = management({
      testClock: () => {
        samples++;
        if (samples === (phase === 'targetWrite' ? 4 : 5))
          clock += phase === 'targetWrite' ? 1000 : 900000;
        return new Date(clock);
      },
    });
    await assert.rejects(
      service.rename({ accessToken: entry.token, targetId: target.id, name: 'Never commit' }),
      code(phase === 'targetWrite' ? 'SESSION_NOT_FOUND' : 'ACCESS_TOKEN_EXPIRED'),
    );
    assert.deepEqual(await load(target), before);
    assert.equal(
      (await users().findOne({ _id: entry.owner._id })).sessionMutationVersion,
      beforeFence,
    );
  }
});
test('rename production mutation projection reports authoritative time and preserves literal name', async () => {
  await reset();
  const { createDatabaseClock } = require('../../dist/shared/database/database-clock');
  const now = await createDatabaseClock({
    connection: mongoose.connection,
    environment: 'test',
  }).sample();
  clock = now.getTime() - 2 * 86400000;
  const owner = await user(),
    created = await create(owner);
  clock = now.getTime();
  const token = await access(owner, created),
    before = await load(created);
  assert.equal(
    (
      await management({ testClock: undefined }).rename({
        accessToken: token,
        targetId: created.id,
        name: '$scope',
      })
    ).name,
    '$scope',
  );
  assert.deepEqual({ ...(await load(created)), name: before.name }, before);
});

test('rename shares transactional account/scope/epoch rules without cleanup exceptions or admin overrides', async (context) => {
  for (const kind of ['suspended', 'deleted', 'malformed', 'epoch', 'scope', 'onboardingOther']) {
    await reset();
    const entry = await actor(kind !== 'onboardingOther', kind !== 'onboardingOther'),
      target = await create(entry.owner);
    if (kind === 'onboardingOther')
      await users().updateOne({ _id: entry.owner._id }, { $set: { admin: true } });
    const native = mongoose.mongo.Collection.prototype.updateOne;
    let injected = false;
    const hook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'updateOne',
      async function (...args) {
        if (!injected && this.collectionName === 'users' && args[1]?.$inc?.sessionMutationVersion) {
          injected = true;
          if (['suspended', 'deleted'].includes(kind))
            await users().updateOne({ _id: entry.owner._id }, { $set: { status: kind } });
          if (kind === 'malformed')
            await users().updateOne(
              { _id: entry.owner._id },
              { $set: { onboardingCompletedAt: 'bad' } },
            );
          if (['epoch', 'scope'].includes(kind)) {
            const {
              lockUserForSessionMutation,
            } = require('../../dist/modules/users/users.session-fence');
            await transactions.withTransaction(async (session) => {
              await lockUserForSessionMutation({
                connection: mongoose.connection,
                session,
                userId: entry.owner._id,
                environment: 'test',
                testTime: new Date(clock),
              });
              await sessions().updateOne(
                { _id: new mongoose.Types.ObjectId(entry.created.id) },
                kind === 'epoch'
                  ? { $inc: { credentialVersion: 1 } }
                  : { $set: { scope: 'onboarding' } },
                { session },
              );
            });
          }
        }
        return native.apply(this, args);
      },
    );
    try {
      await assert.rejects(
        management().rename({ accessToken: entry.token, targetId: target.id, name: 'Denied' }),
        code(
          {
            suspended: 'ACCOUNT_INACTIVE',
            deleted: 'ACCOUNT_UNAVAILABLE',
            malformed: 'AUTHENTICATION_UNAVAILABLE',
            epoch: 'ACCESS_TOKEN_INVALID',
            scope: 'ACCESS_TOKEN_INVALID',
            onboardingOther: 'SESSION_MANAGEMENT_RESTRICTED',
          }[kind],
        ),
      );
    } finally {
      hook.mock.restore();
    }
    assert.equal((await load(target)).name, null);
  }
});
test('rename and revocation serialize in both fence orderings without restoring terminal state', async (context) => {
  const { createSessionCommands } = require('../../dist/modules/sessions/session-commands.service');
  for (const order of ['renameFirst', 'revokeFirst']) {
    await reset();
    const entry = await actor();
    const commands = createSessionCommands({
      connection: mongoose.connection,
      environment: 'test',
      tokens,
      transactions,
      keys: settings.refreshKeys,
      accessAudience: settings.access.audience,
      maxActiveSessions: 20,
      testClock: () => new Date(clock),
    });
    const service = management();
    const native = mongoose.mongo.Collection.prototype.updateOne;
    let injected = false;
    const rename = () =>
      service.rename({ accessToken: entry.token, targetId: entry.created.id, name: 'Device' });
    const revoke = () => commands.revoke({ accessToken: entry.token, targetId: entry.created.id });
    const hook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'updateOne',
      async function (...args) {
        if (!injected && this.collectionName === 'users' && args[1]?.$inc?.sessionMutationVersion) {
          injected = true;
          if (order === 'renameFirst') await rename();
          else await revoke();
        }
        return native.apply(this, args);
      },
    );
    try {
      if (order === 'renameFirst') await revoke();
      else await assert.rejects(rename(), code('SESSION_REVOKED'));
    } finally {
      hook.mock.restore();
    }
    const after = await load(entry.created);
    assert.equal(after.name, order === 'renameFirst' ? 'Device' : null);
    assert.equal(after.revocationReason, 'userRevoked');
  }
});
test('rename retries concurrent activity updates and preserves current activity and every credential field', async (context) => {
  await reset();
  const entry = await actor(),
    before = await load(entry.created);
  const native = mongoose.mongo.Collection.prototype.findOneAndUpdate;
  let injected = false;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'findOneAndUpdate',
    async function (...args) {
      if (!injected && this.collectionName === 'sessions') {
        injected = true;
        await sessions().updateOne(
          { _id: before._id },
          { $set: { lastActiveAt: new Date(clock) } },
        );
      }
      return native.apply(this, args);
    },
  );
  try {
    await management().rename({
      accessToken: entry.token,
      targetId: entry.created.id,
      name: 'Updated',
    });
  } finally {
    hook.mock.restore();
  }
  assert.equal(injected, true);
  assert.deepEqual(await load(entry.created), {
    ...before,
    name: 'Updated',
    lastActiveAt: new Date(clock),
  });
});
test('rename rollback and ambiguous commits never report success or replay unknown business work', async (context) => {
  const start = mongoose.connection.startSession.bind(mongoose.connection);
  for (const mode of ['storage', 'once', 'unresolved']) {
    await reset();
    const entry = await actor();
    let work = 0,
      commits = 0;
    const service = management({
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
      const session = await start(...args),
        commit = session.commitTransaction.bind(session);
      session.commitTransaction = async () => {
        await commit();
        commits++;
        if (mode === 'unresolved' || (mode === 'once' && commits === 1)) {
          const error = new mongoose.mongo.MongoServerError({
            code: 91,
            errmsg: 'synthetic commit ambiguity',
          });
          error.addErrorLabel('UnknownTransactionCommitResult');
          throw error;
        }
      };
      return session;
    });
    try {
      const rename = service.rename({
        accessToken: entry.token,
        targetId: entry.created.id,
        name: 'Committed',
      });
      if (mode === 'once') assert.equal((await rename).name, 'Committed');
      else await assert.rejects(rename, code('AUTHENTICATION_UNAVAILABLE'));
    } finally {
      hook.mock.restore();
    }
    assert.equal(work, 1);
    assert.equal((await load(entry.created)).name, mode === 'storage' ? null : 'Committed');
  }
});
test('rename observes real mutation DB time before final caller validation without testClock', async (context) => {
  await reset();
  const { createDatabaseClock } = require('../../dist/shared/database/database-clock');
  const now = await createDatabaseClock({
    connection: mongoose.connection,
    environment: 'test',
  }).sample();
  clock = now.getTime() - 2 * 86400000;
  const owner = await user(),
    created = await create(owner);
  clock = now.getTime() - 10000;
  const token = await access(owner, created),
    before = await load(created);
  const fence = (await users().findOne({ _id: owner._id })).sessionMutationVersion;
  const aggregate = mongoose.mongo.Collection.prototype.aggregate;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'aggregate',
    function (pipeline, ...args) {
      if (['users', 'sessions'].includes(this.collectionName))
        pipeline = pipeline.map((stage) =>
          stage.$set?.observedAt === '$$NOW'
            ? { $set: { observedAt: { $subtract: ['$$NOW', 2000] } } }
            : stage,
        );
      return aggregate.call(this, pipeline, ...args);
    },
  );
  try {
    await assert.rejects(
      management({ testClock: undefined }).rename({
        accessToken: token,
        targetId: created.id,
        name: 'Rollback',
      }),
      code('AUTHENTICATION_UNAVAILABLE'),
    );
  } finally {
    hook.mock.restore();
  }
  assert.deepEqual(await load(created), before);
  assert.equal((await users().findOne({ _id: owner._id })).sessionMutationVersion, fence);
});

test('list supports all 20 active Sessions and first-registration management after synthetic scope elevation', async () => {
  await reset();
  const entry = await actor();
  for (let index = 1; index < 20; index++) await create(entry.owner);
  const result = await management().list(entry.token);
  assert.equal(result.activeCount, 20);
  assert.equal(result.sessions.length, 20);
  await reset();
  const owner = await user(false);
  await users().deleteOne({ _id: owner._id });
  const first = await creation.withCreation((context) =>
    context.create({ userId: owner._id.toHexString() }, async (session) => {
      await users().insertOne(owner, { session });
    }),
  );
  const created = first.created;
  assert.equal(created.isNewAccount, true);
  const initial = await load(created),
    oldToken = await access(owner, created);
  assert.equal((await management().list(oldToken)).canManageOtherSessions, false);
  clock += 1000;
  // Synthetic P6 transition fixture only: completion itself is outside 06E.3.
  await users().updateOne({ _id: owner._id }, { $set: { onboardingCompletedAt: new Date(clock) } });
  await sessions().updateOne(
    { _id: initial._id },
    {
      $set: { scope: 'full', credentialVersion: 2, idleExpiresAt: new Date(clock + 30 * 86400000) },
    },
  );
  const elevated = await management().list(await access(owner, created));
  assert.equal(elevated.activeCount, 1);
  assert.equal(elevated.canManageOtherSessions, true);
  assert.equal(elevated.managementAllowedAt, initial.managementAllowedAt.toISOString());
  assert.equal(elevated.sessions[0].createdAt, initial.createdAt.toISOString());
  await assert.rejects(management().list(oldToken), code('ACCESS_TOKEN_INVALID'));
});
test('rename and refresh preserve each other across both User-fence orderings', async (context) => {
  const { ensureRateLimitIndexes } = require('../../dist/shared/rate-limit/rate-limit.model');
  const { ensureEmailIndexes } = require('../../dist/shared/email/email-delivery.model');
  const { createRateLimitService } = require('../../dist/shared/rate-limit/rate-limit.service');
  const { createRefreshService } = require('../../dist/modules/sessions/refresh.service');
  await ensureRateLimitIndexes(mongoose.connection);
  await ensureEmailIndexes(mongoose.connection);
  for (const order of ['renameFirst', 'refreshFirst']) {
    await reset();
    const entry = await actor(true, false),
      before = await load(entry.created);
    const refresh = createRefreshService({
      connection: mongoose.connection,
      environment: 'test',
      settings,
      jwtSecret,
      rateLimits: createRateLimitService({
        connection: mongoose.connection,
        environment: 'test',
        pseudonymKey: settings.rateLimitKey,
        testClock: () => new Date(clock),
      }),
      sendSecurityEvent: async () => {
        throw Error('Unexpected security alert');
      },
      testClock: () => new Date(clock),
    });
    const native = mongoose.mongo.Collection.prototype.updateOne;
    let injected = false;
    const rename = () =>
      management().rename({
        accessToken: entry.token,
        targetId: entry.created.id,
        name: 'My device',
      });
    const rotate = () => refresh.refresh(entry.created.refreshToken, '192.0.2.65');
    const hook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'updateOne',
      async function (...args) {
        if (!injected && this.collectionName === 'users' && args[1]?.$inc?.sessionMutationVersion) {
          injected = true;
          if (order === 'renameFirst') await rename();
          else await rotate();
        }
        return native.apply(this, args);
      },
    );
    try {
      if (order === 'renameFirst') await rotate();
      else await rename();
    } finally {
      hook.mock.restore();
    }
    assert.equal(injected, true);
    const after = await load(entry.created);
    assert.equal(after.name, 'My device');
    assert.equal(after.currentGeneration, 1);
    assert.equal(after.recentConsumptions.length, 1);
    assert.equal(after.credentialVersion, before.credentialVersion);
    assert.deepEqual(after.createdAt, before.createdAt);
    assert.deepEqual(after.managementAllowedAt, before.managementAllowedAt);
    assert.equal(after.revokedAt, null);
    assert.equal(await db().collection('authSecurityEvents').countDocuments({}), 0);
  }
});
test('unmounted Session read/name HTTP composition returns exact DTOs and retains existing revoke behavior', async () => {
  const express = require('express');
  const { dispatch } = require('../support/http.cjs');
  const { requestContext } = require('../../dist/middleware/request-context');
  const { errorHandler } = require('../../dist/middleware/error-handler');
  const {
    createSessionManagementRouter,
  } = require('../../dist/modules/sessions/sessions.management.http');
  const {
    createSessionCommandsRouter,
  } = require('../../dist/modules/sessions/session-commands.http');
  const { createSessionCommands } = require('../../dist/modules/sessions/session-commands.service');
  await reset();
  const entry = await actor();
  const app = express();
  app.use(requestContext);
  app.use('/api/sessions', createSessionManagementRouter({ service: management() }));
  app.use(
    '/api/sessions',
    createSessionCommandsRouter({
      service: createSessionCommands({
        connection: mongoose.connection,
        environment: 'test',
        tokens,
        transactions,
        keys: settings.refreshKeys,
        accessAudience: settings.access.audience,
        maxActiveSessions: 20,
        testClock: () => new Date(clock),
      }),
      environment: 'test',
      browser: settings.browser,
    }),
  );
  app.use(errorHandler);
  const headers = {
    authorization: `Bearer ${entry.token}`,
    origin: 'https://untrusted.invalid',
    cookie: 'unicon-refresh-dev=invalid',
  };
  const list = await dispatch(app, { url: '/api/sessions', headers });
  assert.equal(list.status, 200);
  assert.equal(list.body.success, true);
  assert.equal(list.body.data.activeCount, 1);
  const renamed = await dispatch(app, {
    method: 'PATCH',
    url: `/api/sessions/${entry.created.id}`,
    headers,
    body: '{"name":"Device"}',
  });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.data.name, 'Device');
  assert.deepEqual(
    Object.keys(renamed.body.data).sort(),
    ['id', 'name', 'browser', 'os', 'createdAt', 'lastActiveAt'].sort(),
  );
  for (const response of [list, renamed]) {
    assert.equal(response.headers['cache-control'], 'private, no-store');
    assert.equal(response.headers['set-cookie'], undefined);
  }
  const revoked = await dispatch(app, {
    method: 'DELETE',
    url: `/api/sessions/${entry.created.id}`,
    headers,
  });
  assert.equal(revoked.status, 204);
  assert.equal(revoked.headers['set-cookie'], undefined);
  assert.equal(
    (await dispatch(app, { url: '/api/sessions', headers })).body.code,
    'SESSION_REVOKED',
  );
});
