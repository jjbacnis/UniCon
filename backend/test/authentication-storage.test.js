/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests fixed structural contracts, complete preflight and read-only readiness without network or models.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  authenticationStorageInventory: inventory,
  inspectAuthenticationStorage,
  readAuthenticationStorage,
  verifyAuthenticationStorage,
  AuthenticationStorageConflict,
} = require('../dist/shared/database/authentication-storage');
const { applyAuthenticationIndexes } = require('../dist/operator/auth-indexes');
function snapshots() {
  return inventory.map((contract) => ({
    name: contract.name,
    metadata: { name: contract.name, type: 'collection', options: {} },
    indexes: [
      { name: '_id_', key: { _id: 1 } },
      ...contract.indexes.map((index) => ({
        name: index.name,
        key: { ...index.key },
        ...(index.unique ? { unique: true } : {}),
        ...(index.ttl === 0 ? { expireAfterSeconds: 0 } : {}),
      })),
    ],
  }));
}
const row = (items, name) => items.find((item) => item.name === name);
const rejects = (items) =>
  assert.throws(() => inspectAuthenticationStorage(items, true), AuthenticationStorageConflict);
function fake(
  items = snapshots(),
  hello = { setName: 'synthetic', isWritablePrimary: true, logicalSessionTimeoutMinutes: 30 },
) {
  const calls = [];
  return {
    calls,
    connection: {
      readyState: 1,
      db: {
        admin: () => ({
          command: async (command, options) => {
            calls.push(['hello', command, options]);
            return hello;
          },
        }),
        listCollections: (filter, options) => {
          // Model Atlas Free's rejection of the unsupported $in metadata filter.
          if (typeof filter?.name !== 'string') throw Error('Unsupported metadata filter');
          assert.deepEqual(filter, { name: filter.name });
          assert.equal(
            inventory.some((item) => item.name === filter.name),
            true,
          );
          assert.deepEqual(options, { nameOnly: false, maxTimeMS: 5000 });
          return {
            toArray: async () => {
              calls.push(['collections', filter, options]);
              return items
                .filter((item) => item.name === filter.name && item.metadata !== undefined)
                .map((item) => item.metadata);
            },
          };
        },
        runCursorCommand: (command, options) => ({
          toArray: async () => {
            assert.deepEqual(command, {
              listIndexes: command.listIndexes,
              includeBuildUUIDs: true,
              cursor: {},
            });
            assert.deepEqual(options, { timeoutMS: 5000 });
            calls.push(['indexes', command.listIndexes]);
            return row(items, command.listIndexes).indexes;
          },
        }),
        createCollection: async () => {
          calls.push(['DDL']);
        },
      },
    },
  };
}
test('metadata reader uses only exact inventory names with full options and build-aware bounded index reads', async () => {
  const f = fake();
  assert.throws(() =>
    f.connection.db.listCollections({ name: { $in: inventory.map((item) => item.name) } }),
  );
  assert.deepEqual(await readAuthenticationStorage(f.connection), snapshots());
  assert.deepEqual(
    f.calls.filter((call) => call[0] === 'collections'),
    inventory.map((item) => [
      'collections',
      { name: item.name },
      { nameOnly: false, maxTimeMS: 5000 },
    ]),
  );
  assert.deepEqual(
    f.calls.filter((call) => call[0] === 'indexes'),
    inventory.map((item) => ['indexes', item.name]),
  );
});
test('exact-name metadata reads preserve absent collections and fail closed on a late read error before DDL', async () => {
  const items = snapshots();
  row(items, 'institutions').metadata = undefined;
  row(items, 'institutions').indexes = [];
  const f = fake(items);
  assert.deepEqual(await readAuthenticationStorage(f.connection), items);
  assert.equal(
    f.calls.some((call) => call[0] === 'indexes' && call[1] === 'institutions'),
    false,
  );
  assert.doesNotThrow(() => inspectAuthenticationStorage(items, false));
  rejects(items);
  const listCollections = f.connection.db.listCollections;
  f.connection.db.listCollections = (filter, options) => {
    if (filter.name === 'eventhistories') throw Error('Synthetic metadata failure');
    return listCollections(filter, options);
  };
  await assert.rejects(applyAuthenticationIndexes(f.connection));
  await assert.rejects(
    verifyAuthenticationStorage(f.connection),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
  assert.equal(
    f.calls.some((call) => ['DDL', 'WRITE'].includes(call[0])),
    false,
  );
});
test('fixed inventory includes actual Event/EventHistory names without secondary indexes and imports no models', () => {
  const names = inventory.map((item) => item.name);
  assert.equal(names.length, 11);
  assert.equal(new Set(names).size, 11);
  assert.deepEqual(row(inventory, 'events').indexes, []);
  assert.deepEqual(row(inventory, 'eventhistories').indexes, []);
  assert.equal(require.cache[require.resolve('../dist/modules/users/users.model')], undefined);
  assert.equal(require.cache[require.resolve('../dist/modules/events/events.model')], undefined);
  assert.equal(
    require.cache[require.resolve('../dist/modules/event-history/event-history.model')],
    undefined,
  );
  assert.equal(Object.isFrozen(inventory), true);
  assert.doesNotThrow(() => inspectAuthenticationStorage(snapshots(), true));
});
test('preflight permits missing structure, readiness requires every collection/index and primary metadata', () => {
  const empty = inventory.map((item) => ({ name: item.name, metadata: undefined, indexes: [] }));
  assert.doesNotThrow(() => inspectAuthenticationStorage(empty, false));
  rejects(empty);
  for (const mutation of [
    (items) => items.pop(),
    (items) => items.push(items[0]),
    (items) => {
      row(items, 'events').indexes = [];
    },
    (items) => {
      row(items, 'sessions').indexes.pop();
    },
  ]) {
    const items = snapshots();
    mutation(items);
    rejects(items);
  }
});
test('email alias is semantically accepted, legacy sparse unique qrToken remains allowed, ordinary extra indexes are inspected', () => {
  const items = snapshots(),
    users = row(items, 'users');
  users.indexes[1].name = 'reviewed_mailbox_unique';
  users.indexes[1].collation = { locale: 'simple' };
  users.indexes.push({ name: 'qrToken_1', key: { qrToken: 1 }, unique: true, sparse: true });
  row(items, 'events').indexes.push({ name: 'event_date_lookup', key: { date: 1 } });
  assert.doesNotThrow(() => inspectAuthenticationStorage(items, true));
});
test('collection default collation, views/capped types and exact compound ordering fail closed', () => {
  for (const change of [
    (item) => {
      item.metadata.options.collation = { locale: 'en', strength: 2 };
    },
    (item) => {
      item.metadata.type = 'view';
    },
    (item) => {
      item.metadata.options.capped = true;
    },
    (item) => {
      item.metadata.options.timeseries = { timeField: 'time' };
    },
    (item) => {
      item.indexes[1].key = { idleExpiresAt: 1, revokedAt: 1, userId: 1 };
    },
  ]) {
    const items = snapshots();
    change(row(items, 'sessions'));
    rejects(items);
  }
});
test('required definitions reject unique/sparse/partial/TTL/collation/hidden/preparation/name incompatibility', () => {
  for (const values of [
    { unique: false },
    { sparse: true },
    { partialFilterExpression: { email: { $exists: true } } },
    { expireAfterSeconds: 0 },
    { collation: { locale: 'en' } },
    { hidden: true },
    { prepareUnique: true },
    { key: { email: -1 } },
  ]) {
    const items = snapshots();
    Object.assign(row(items, 'users').indexes[1], values);
    rejects(items);
  }
  const items = snapshots();
  row(items, 'sessions').indexes[1].name = 'unreviewed_alias';
  rejects(items);
});
test('extra indexes are not automatically harmless: unknown uniqueness, TTL and incompatible qr definitions reject', () => {
  for (const [collection, index] of [
    ['events', { name: 'extra', key: { title: 1 }, unique: true }],
    ['events', { name: 'extra_geo', key: { location: '2dsphere' } }],
    ['users', { name: 'extra_compound', key: { firstName: 1, lastName: 1 } }],
    ['eventhistories', { name: 'extra', key: { createdAt: 1 }, expireAfterSeconds: 0 }],
    ['users', { name: 'qrToken_1', key: { qrToken: 1 }, unique: true }],
    [
      'users',
      { name: 'qrToken_1', key: { qrToken: 1 }, unique: true, sparse: true, expireAfterSeconds: 0 },
    ],
    ['sessions', { name: 'extra', key: { scope: 1 }, prepareUnique: true }],
    ['institutions', { name: 'extra', key: { name: 1 }, partialFilterExpression: { name: 'a' } }],
  ]) {
    const items = snapshots();
    row(items, collection).indexes.push(index);
    rejects(items);
  }
});
test('complete late-collection preflight precedes every DDL; compatible read-only verification issues metadata commands only', async () => {
  const items = snapshots();
  row(items, 'eventhistories').indexes.push({
    name: 'unexpected',
    key: { action: 1 },
    unique: true,
  });
  const bad = fake(items);
  assert.deepEqual(await applyAuthenticationIndexes(bad.connection), { status: 'conflict' });
  assert.equal(bad.calls.filter((call) => call[0] === 'indexes').length, inventory.length);
  assert.equal(
    bad.calls.some((call) => ['DDL', 'WRITE'].includes(call[0])),
    false,
  );
  const good = fake();
  await verifyAuthenticationStorage(good.connection);
  assert.equal(good.calls.filter((call) => call[0] === 'indexes').length, inventory.length);
  assert.deepEqual(good.calls[0], ['hello', { hello: 1 }, { timeoutMS: 5000 }]);
  assert.equal(
    good.calls.some((call) => ['DDL', 'WRITE'].includes(call[0])),
    false,
  );
});
test('standalone, secondary, missing sessions and metadata failures map to safe unavailable without writes', async () => {
  for (const hello of [
    { isWritablePrimary: true, logicalSessionTimeoutMinutes: 30 },
    { setName: 'synthetic', isWritablePrimary: false, logicalSessionTimeoutMinutes: 30 },
    { setName: 'synthetic', isWritablePrimary: true },
  ]) {
    const f = fake(snapshots(), hello);
    await assert.rejects(
      verifyAuthenticationStorage(f.connection),
      (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
    );
    assert.equal(
      f.calls.some((call) => ['DDL', 'WRITE'].includes(call[0])),
      false,
    );
  }
  const f = fake();
  f.connection.db.listCollections = () => {
    throw Error('private-host-and-credentials');
  };
  await assert.rejects(
    verifyAuthenticationStorage(f.connection),
    (error) =>
      error.errorCode === 'AUTHENTICATION_UNAVAILABLE' && !error.message.includes('private-host'),
  );
  await assert.rejects(
    readAuthenticationStorage({ readyState: 0 }),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
});

test('in-progress build metadata is never ready or a structural repair opportunity; preflight retries remain read-only', async () => {
  const items = snapshots(),
    users = row(items, 'users');
  users.indexes[1] = { spec: users.indexes[1], buildUUID: 'synthetic-building' };
  const f = fake(items);
  await assert.rejects(
    verifyAuthenticationStorage(f.connection),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
  await assert.rejects(
    applyAuthenticationIndexes(f.connection),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
  assert.equal(
    f.calls.some((call) => ['DDL', 'WRITE'].includes(call[0])),
    false,
  );
  assert.equal(f.calls.filter((call) => call[0] === 'collections').length, 4 * inventory.length);
});

test('ordinary collections permit absent or empty validators with recognized validation settings', () => {
  for (const options of [
    {},
    { validator: {} },
    { validator: {}, validationLevel: 'strict', validationAction: 'error' },
    { validator: {}, validationLevel: 'off', validationAction: 'warn' },
    { validator: {}, validationLevel: 'moderate' },
  ]) {
    const items = snapshots();
    row(items, 'users').metadata.options = options;
    assert.doesNotThrow(() => inspectAuthenticationStorage(items, false));
    assert.doesNotThrow(() => inspectAuthenticationStorage(items, true));
  }
});
test('unsupported collection validators/options reject in complete preflight and read-only readiness without repair', async () => {
  for (const options of [
    { validator: { $jsonSchema: { required: ['legacyPassword'] } } },
    {
      validator: { requiredField: { $exists: true } },
      validationLevel: 'off',
      validationAction: 'warn',
    },
    { validator: null },
    { validator: [] },
    { validator: 'invalid' },
    { clusteredIndex: { key: { _id: 1 }, unique: true } },
    { expireAfterSeconds: 60 },
    { expireAfterSeconds: 0 },
    { expireAfterSeconds: 'off' },
    { encryptedFields: { fields: [] } },
    { indexOptionDefaults: { storageEngine: {} } },
    { storageEngine: { wiredTiger: {} } },
    { changeStreamPreAndPostImages: { enabled: true } },
    { recordIdsReplicated: true },
    { size: 4096 },
    { max: 10 },
    { unreviewedFutureOption: true },
    { validationLevel: 'unrecognized' },
    { validationAction: 'unrecognized' },
  ]) {
    const items = snapshots();
    row(items, 'eventhistories').metadata.options = options;
    const original = structuredClone(items),
      f = fake(items);
    assert.deepEqual(await applyAuthenticationIndexes(f.connection), { status: 'conflict' });
    assert.equal(f.calls.filter((call) => call[0] === 'indexes').length, inventory.length);
    assert.equal(
      f.calls.some((call) => ['DDL', 'WRITE'].includes(call[0])),
      false,
    );
    await assert.rejects(
      verifyAuthenticationStorage(f.connection),
      (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
    );
    assert.deepEqual(items, original);
  }
});
