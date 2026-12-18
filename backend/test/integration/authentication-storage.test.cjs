/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Runs structural apply/readiness only on the unchanged guarded run-owned replica set, never real operator targets.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { applyAuthenticationIndexes } = require('../../dist/operator/auth-indexes');
const {
  authenticationStorageInventory: inventory,
  verifyAuthenticationStorage,
} = require('../../dist/shared/database/authentication-storage');
const {
  ensureRateLimitIndexes,
  verifyRateLimitIndexes,
} = require('../../dist/shared/rate-limit/rate-limit.model');
const {
  ensureOtpIndexes,
  verifyOtpIndexes,
} = require('../../dist/modules/auth/otp-challenge.model');
const {
  ensureSessionIndexes,
  verifySessionIndexes,
} = require('../../dist/modules/sessions/sessions.model');
const {
  ensureEmailIndexes,
  verifyEmailIndexes,
} = require('../../dist/shared/email/email-delivery.model');
const Event = require('../../dist/modules/events/events.model');
const EventHistory = require('../../dist/modules/event-history/event-history.model');
const context = useTestDatabase(),
  connection = mongoose.connection;
const db = () => connection.db;
const indexes = (name) => db().collection(name).listIndexes().toArray();
async function reset() {
  await context.ready;
  for (const name of inventory.map((item) => item.name)) {
    const existing = await db().listCollections({ name }).hasNext();
    if (existing) await db().dropCollection(name);
  }
}
async function metadata() {
  const rows = await db()
    .listCollections({ name: { $in: inventory.map((item) => item.name) } })
    .toArray();
  rows.sort((a, b) => a.name.localeCompare(b.name));
  const result = [];
  for (const row of rows)
    result.push({
      metadata: row,
      indexes: await indexes(row.name),
      documents: await db().collection(row.name).find({}).toArray(),
    });
  return result;
}
const unavailable = (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE';
before(async () => {
  await context.ready;
  assert.equal(Event.collection.name, 'events');
  assert.equal(EventHistory.collection.name, 'eventhistories');
  assert.deepEqual(Event.schema.indexes(), []);
  assert.deepEqual(EventHistory.schema.indexes(), []);
});

test('empty storage is prepared and fully verified without inserting documents; repeated apply preserves metadata', async () => {
  await reset();
  assert.deepEqual(await applyAuthenticationIndexes(connection), { status: 'ready' });
  await verifyAuthenticationStorage(connection);
  const first = await metadata();
  assert.equal(first.length, inventory.length);
  for (const row of first) assert.equal(row.documents.length, 0);
  assert.equal((await indexes('users')).find((item) => item.name === 'email_1').unique, true);
  for (const name of ['events', 'eventhistories'])
    assert.deepEqual(
      (await indexes(name)).map((item) => item.name),
      ['_id_'],
    );
  assert.deepEqual(await applyAuthenticationIndexes(connection), { status: 'ready' });
  assert.deepEqual(await metadata(), first);
  await verifyRateLimitIndexes(connection);
  await verifyOtpIndexes(connection);
  await verifySessionIndexes(connection);
  await verifyEmailIndexes(connection);
});
test('concurrent preparation acknowledges only fully established verified structure', async () => {
  await reset();
  const results = await Promise.all(
    Array.from({ length: 6 }, () => applyAuthenticationIndexes(connection)),
  );
  assert.ok(results.every((outcome) => outcome.status === 'ready'));
  await verifyAuthenticationStorage(connection);
  assert.equal((await indexes('users')).filter((index) => index.key.email === 1).length, 1);
  assert.deepEqual(
    (
      await db()
        .listCollections({ name: { $in: inventory.map((item) => item.name) } })
        .toArray()
    )
      .map((collection) => collection.name)
      .sort(),
    inventory.map((collection) => collection.name).sort(),
  );
});
test('existing email alias and legacy sparse unique qrToken index are reused without removal or duplicate email index', async () => {
  await reset();
  await db().createCollection('users');
  await db()
    .collection('users')
    .createIndex(
      { email: 1 },
      { name: 'reviewed_email_unique', unique: true, collation: { locale: 'simple' } },
    );
  await db()
    .collection('users')
    .createIndex({ qrToken: 1 }, { name: 'qrToken_1', unique: true, sparse: true });
  const sentinel = {
    _id: new mongoose.Types.ObjectId(),
    email: 'preserved@operator.invalid',
    qrToken: 'synthetic-qr',
  };
  await db().collection('users').insertOne(sentinel);
  assert.deepEqual(await applyAuthenticationIndexes(connection), { status: 'ready' });
  const actual = await indexes('users');
  assert.ok(actual.some((index) => index.name === 'reviewed_email_unique'));
  assert.equal(
    actual.some((index) => index.name === 'email_1'),
    false,
  );
  assert.equal(actual.find((index) => index.name === 'qrToken_1').sparse, true);
  assert.deepEqual(await db().collection('users').findOne({ _id: sentinel._id }), sentinel);
});
test('complete late-collection preflight rejects extra unique/TTL constraints before ANY earlier missing DDL', async () => {
  for (const options of [{ unique: true }, { expireAfterSeconds: 0 }]) {
    await reset();
    await db().createCollection('eventhistories');
    await db()
      .collection('eventhistories')
      .createIndex({ createdAt: 1 }, { name: 'unsafe_extra', ...options });
    const before = await metadata();
    assert.deepEqual(await applyAuthenticationIndexes(connection), { status: 'conflict' });
    assert.deepEqual(await metadata(), before);
    await assert.rejects(verifyAuthenticationStorage(connection), unavailable);
  }
});
test('collection default collation is checked even with simple unique index; capped/views fail before DDL', async () => {
  for (const mode of ['collation', 'capped', 'view']) {
    await reset();
    if (mode === 'collation') {
      await db().createCollection('users', { collation: { locale: 'en', strength: 2 } });
      await db()
        .collection('users')
        .createIndex({ email: 1 }, { unique: true, collation: { locale: 'simple' } });
    } else if (mode === 'capped')
      await db().createCollection('events', { capped: true, size: 4096 });
    else await db().createCollection('eventhistories', { viewOn: 'events', pipeline: [] });
    const before = await db().listCollections().toArray();
    assert.deepEqual(await applyAuthenticationIndexes(connection), { status: 'conflict' });
    assert.deepEqual(await db().listCollections().toArray(), before);
  }
});
test('reversed compound key, named partial/sparse definitions and TTL mismatch cannot be automatically repaired', async () => {
  for (const mode of ['order', 'partial', 'sparse', 'ttl']) {
    await reset();
    const name = mode === 'order' ? 'sessions' : mode === 'ttl' ? 'otpChallenges' : 'users';
    await db().createCollection(name);
    if (mode === 'order')
      await db()
        .collection(name)
        .createIndex(
          { idleExpiresAt: 1, revokedAt: 1, userId: 1 },
          { name: 'session_user_active' },
        );
    else if (mode === 'ttl')
      await db()
        .collection(name)
        .createIndex({ cleanupAt: 1 }, { name: 'otp_slot_cleanup', expireAfterSeconds: 100 });
    else
      await db()
        .collection(name)
        .createIndex(
          { email: 1 },
          {
            name: 'email_1',
            unique: true,
            ...(mode === 'partial'
              ? { partialFilterExpression: { email: { $exists: true } } }
              : { sparse: true }),
          },
        );
    const before = await metadata();
    assert.deepEqual(await applyAuthenticationIndexes(connection), { status: 'conflict' });
    assert.deepEqual(await metadata(), before);
  }
});
test('readiness performs metadata reads only, never entity/limiter/binding writes or implicit preparation', async (context) => {
  await reset();
  assert.deepEqual(await applyAuthenticationIndexes(connection), { status: 'ready' });
  const before = await metadata();
  const hooks = [];
  for (const method of ['createIndex', 'insertOne', 'updateOne', 'deleteOne', 'findOneAndUpdate'])
    hooks.push(
      context.mock.method(mongoose.mongo.Collection.prototype, method, () => {
        throw Error('Unexpected mutation');
      }),
    );
  hooks.push(
    context.mock.method(mongoose.mongo.Db.prototype, 'createCollection', () => {
      throw Error('Unexpected DDL');
    }),
  );
  try {
    await verifyAuthenticationStorage(connection);
  } finally {
    for (const hook of hooks) hook.mock.restore();
  }
  assert.deepEqual(await metadata(), before);
  assert.equal(await db().collection('rateLimitStates').countDocuments(), 0);
  assert.equal(await db().collection('institutions').countDocuments(), 0);
  await db().collection('sessions').dropIndex('session_user_active');
  const missing = await metadata();
  await assert.rejects(verifyAuthenticationStorage(connection), unavailable);
  assert.deepEqual(await metadata(), missing);
});
test('partial DDL failure never acknowledges readiness; a fresh explicit retry completes without altering records', async (context) => {
  await reset();
  let attempted = 0;
  const createIndex = mongoose.mongo.Collection.prototype.createIndex;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'createIndex',
    async function (...args) {
      if (++attempted === 4)
        throw new mongoose.mongo.MongoServerError({
          code: 91,
          errmsg: 'synthetic interrupted DDL',
        });
      return createIndex.apply(this, args);
    },
  );
  try {
    await assert.rejects(applyAuthenticationIndexes(connection), unavailable);
  } finally {
    hook.mock.restore();
  }
  assert.ok(
    (
      await db()
        .listCollections({ name: { $in: inventory.map((item) => item.name) } })
        .toArray()
    ).length < inventory.length,
  );
  assert.equal(await db().collection('users').countDocuments(), 0);
  assert.deepEqual(await applyAuthenticationIndexes(connection), { status: 'ready' });
  await verifyAuthenticationStorage(connection);
});
test('existing module index helpers produce the same approved definitions and readiness does not replace their boundaries', async () => {
  await reset();
  await ensureRateLimitIndexes(connection);
  await ensureOtpIndexes(connection);
  await ensureSessionIndexes(connection);
  await ensureEmailIndexes(connection);
  assert.deepEqual(await applyAuthenticationIndexes(connection), { status: 'ready' });
  await verifyAuthenticationStorage(connection);
  await verifyRateLimitIndexes(connection);
  await verifyOtpIndexes(connection);
  await verifySessionIndexes(connection);
  await verifyEmailIndexes(connection);
});

test('build-aware production metadata path cannot acknowledge an index whose specification is still in progress', async (context) => {
  await reset();
  assert.deepEqual(await applyAuthenticationIndexes(connection), { status: 'ready' });
  const before = await metadata();
  const native = mongoose.mongo.Db.prototype.runCursorCommand;
  const hook = context.mock.method(
    mongoose.mongo.Db.prototype,
    'runCursorCommand',
    function (command, ...args) {
      assert.equal(command.includeBuildUUIDs, true);
      const cursor = native.call(this, command, ...args);
      return {
        toArray: async () => {
          const rows = await cursor.toArray();
          return command.listIndexes === 'users'
            ? rows.map((index) =>
                index.name === 'email_1'
                  ? { spec: index, buildUUID: 'explicit-synthetic-in-progress' }
                  : index,
              )
            : rows;
        },
      };
    },
  );
  try {
    await assert.rejects(verifyAuthenticationStorage(connection), unavailable);
    await assert.rejects(applyAuthenticationIndexes(connection), unavailable);
  } finally {
    hook.mock.restore();
  }
  assert.deepEqual(await metadata(), before);
  await verifyAuthenticationStorage(connection);
});

test('unsupported nonempty validators, clustered/collection TTL and other collection features reject before DDL without repair', async () => {
  for (const options of [
    { validator: { $jsonSchema: { bsonType: 'object', required: ['unapprovedRequiredField'] } } },
    {
      validator: { unapprovedRequiredField: { $exists: true } },
      validationLevel: 'off',
      validationAction: 'warn',
    },
    { clusteredIndex: { key: { _id: 1 }, unique: true } },
    { clusteredIndex: { key: { _id: 1 }, unique: true }, expireAfterSeconds: 60 },
    { changeStreamPreAndPostImages: { enabled: true } },
  ]) {
    await reset();
    await db().createCollection('eventhistories', options);
    const before = await metadata();
    assert.deepEqual(await applyAuthenticationIndexes(connection), { status: 'conflict' });
    assert.deepEqual(await metadata(), before);
    await assert.rejects(verifyAuthenticationStorage(connection), unavailable);
    assert.deepEqual(await metadata(), before);
    assert.deepEqual(
      (
        await db()
          .listCollections({ name: { $in: inventory.map((item) => item.name) } })
          .toArray()
      ).map((item) => item.name),
      ['eventhistories'],
    );
  }
});
test('empty collection validators with recognized validation settings remain compatible and are preserved', async () => {
  for (const options of [
    { validator: {}, validationLevel: 'strict', validationAction: 'error' },
    { validator: {}, validationLevel: 'off', validationAction: 'warn' },
  ]) {
    await reset();
    await db().createCollection('users', options);
    const original = (await db().listCollections({ name: 'users' }).toArray())[0];
    assert.deepEqual(await applyAuthenticationIndexes(connection), { status: 'ready' });
    await verifyAuthenticationStorage(connection);
    assert.deepEqual(
      (await db().listCollections({ name: 'users' }).toArray())[0].options,
      original.options,
    );
    assert.equal(await db().collection('users').countDocuments(), 0);
  }
});
