/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves fenced administrator promotion and current-role authorization in a run-owned replica set.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { applicationSettings } = require('../support/authentication-config.cjs');
const { dispatch } = require('../support/http.cjs');
const createApplication = require('../../dist/config/express');
const { applyAuthenticationIndexes } = require('../../dist/operator/auth-indexes');
const { applyUserAdministratorPromotion } = require('../../dist/operator/users-grant-admin');
const { promoteUserAdministrator } = require('../../dist/modules/users/users.admin-promotion');
const {
  createTransactionCoordinator,
} = require('../../dist/shared/database/transaction-coordinator');
const { lockUserForSessionMutation } = require('../../dist/modules/users/users.session-fence');
const { createAccessTokens } = require('../../dist/modules/auth/access-token');
const { sessionRecordSchema } = require('../../dist/modules/sessions/sessions.model');
const context = useTestDatabase();
const config = applicationSettings();
const app = createApplication(config);
const db = () => mongoose.connection.db;
const users = () => db().collection('users');
const promote = (user) =>
  applyUserAdministratorPromotion(mongoose.connection, user._id.toHexString(), 'test');
const coordinator = () =>
  createTransactionCoordinator({
    connection: mongoose.connection,
    settings: { maxTransactionAttempts: 8, maxCommitAttempts: 3, maxTimeMs: 5000 },
  });
function fixture(changes = {}) {
  return {
    _id: new mongoose.Types.ObjectId(),
    email: `${new mongoose.Types.ObjectId()}@college.invalid`,
    institutionId: new mongoose.Types.ObjectId(),
    status: 'active',
    admin: false,
    emailVerifiedAt: new Date(0),
    onboardingCompletedAt: new Date(1),
    createdAt: new Date(0),
    updatedAt: new Date(1),
    sessionMutationVersion: 0,
    firstName: 'Synthetic',
    ...changes,
  };
}
const read = (user) => users().findOne({ _id: user._id });
before(async () => {
  await context.ready;
  assert.equal((await applyAuthenticationIndexes(mongoose.connection)).status, 'ready');
});
test('concurrent promotions perform one transition; eligible no-op preserves business fields and timestamps', async () => {
  const user = fixture();
  await users().insertOne(user);
  const lower = await db()
    .collection('users')
    .aggregate([{ $limit: 1 }, { $project: { now: '$$NOW' } }])
    .next();
  const results = await Promise.all(Array.from({ length: 12 }, () => promote(user)));
  assert.equal(results.filter((result) => result.status === 'promoted').length, 1);
  assert.equal(results.filter((result) => result.status === 'noop').length, 11);
  assert.ok(results.every((result) => result.affectedId === user._id.toHexString()));
  const after = await read(user);
  assert.equal(after.sessionMutationVersion, 12);
  assert.equal(after.admin, true);
  assert.ok(after.updatedAt >= lower.now);
  const upper = await users()
    .aggregate([{ $match: { _id: user._id } }, { $project: { now: '$$NOW' } }])
    .next();
  assert.ok(after.updatedAt <= upper.now);
  assert.deepEqual(after, {
    ...user,
    admin: true,
    updatedAt: after.updatedAt,
    sessionMutationVersion: 12,
  });
  assert.deepEqual(await promote(user), { status: 'noop', affectedId: user._id.toHexString() });
  assert.deepEqual(await read(user), { ...after, sessionMutationVersion: 13 });
});
test('missing, ineligible and malformed persisted facts deny and roll back every field including the fence', async () => {
  const missing = fixture();
  assert.deepEqual(await promote(missing), { status: 'denied' });
  assert.equal(await read(missing), null);
  const changes = [
    { status: 'suspended' },
    { status: 'deleted' },
    { status: 'unknown' },
    { status: undefined },
    { admin: null },
    { admin: 1 },
    { admin: 'true' },
    { admin: undefined },
    { email: 'UPPER@college.invalid' },
    { email: ' synthetic@college.invalid ' },
    { email: null },
    { institutionId: '000000000000000000000001' },
    { institutionId: null },
    { emailVerifiedAt: null },
    { emailVerifiedAt: new Date(-1) },
    { emailVerifiedAt: '1970-01-01' },
    { emailVerifiedAt: new Date(2) },
    { onboardingCompletedAt: null },
    { onboardingCompletedAt: undefined },
    { onboardingCompletedAt: new Date('2100-01-01') },
    { onboardingCompletedAt: '1970-01-01' },
    { admin: true, onboardingCompletedAt: null },
  ];
  for (const change of changes) {
    const user = fixture(change);
    // BSON absent fields must remain absent rather than receiving Mongoose defaults.
    for (const key of Object.keys(user)) if (user[key] === undefined) delete user[key];
    await users().insertOne(user);
    const before = await read(user);
    assert.deepEqual(await promote(user), { status: 'denied' }, JSON.stringify(change));
    assert.deepEqual(await read(user), before);
  }
});
test('malformed fences remain unchanged and are storage uncertainty rather than business denial', async () => {
  for (const version of [-1, '0', Number.MAX_SAFE_INTEGER]) {
    const user = fixture({ sessionMutationVersion: version });
    await users().insertOne(user);
    await assert.rejects(
      promote(user),
      (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
    );
    assert.deepEqual(await read(user), user);
  }
});
test('promotion and fence roll back when the caller transaction fails after the guarded write', async () => {
  const user = fixture();
  await users().insertOne(user);
  await assert.rejects(
    coordinator().withTransaction(async (session) => {
      assert.equal(
        (
          await promoteUserAdministrator({
            connection: mongoose.connection,
            session,
            userId: user._id,
            environment: 'test',
          })
        ).status,
        'promoted',
      );
      throw new Error('Synthetic caller failure');
    }),
  );
  assert.deepEqual(await read(user), user);
});
test('eligibility is reloaded after a competing User-fenced suspension and concurrent retry', async (context) => {
  const user = fixture();
  await users().insertOne(user);
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  let entered;
  const ready = new Promise((resolve) => {
    entered = resolve;
  });
  const suspension = coordinator().withTransaction(async (session) => {
    await lockUserForSessionMutation({
      connection: mongoose.connection,
      session,
      userId: user._id,
      environment: 'test',
    });
    entered();
    await held;
    await users().updateOne({ _id: user._id }, { $set: { status: 'suspended' } }, { session });
  });
  await ready;
  let attempted;
  const observed = new Promise((resolve) => {
    attempted = resolve;
  });
  let reads = 0;
  const originalCollection = db().collection.bind(db());
  context.mock.method(db(), 'collection', (name, ...options) => {
    const collection = originalCollection(name, ...options);
    if (name !== 'users') return collection;
    const findOne = collection.findOne.bind(collection);
    collection.findOne = async (...args) => {
      const row = await findOne(...args);
      reads++;
      attempted();
      return row;
    };
    return collection;
  });
  const pending = promote(user);
  // The contender has read the old snapshot while suspension owns the User write fence.
  await observed;
  release();
  await suspension;
  assert.deepEqual(await pending, { status: 'denied' });
  assert.ok(reads >= 2, 'Contender must retry and read current suspended facts');
  assert.deepEqual(await read(user), { ...user, status: 'suspended', sessionMutationVersion: 1 });
});
async function credentials(user, scope = 'full') {
  const now = new Date();
  const row = sessionRecordSchema.parse({
    _id: new mongoose.Types.ObjectId(),
    userId: user._id,
    scope,
    name: null,
    browser: 'Synthetic Browser',
    os: 'Synthetic OS',
    createdAt: now,
    lastActiveAt: now,
    lastRefreshedAt: null,
    lastRotatedAt: null,
    idleExpiresAt: new Date(+now + 86400000),
    onboardingExpiresAt: scope === 'onboarding' ? new Date(+now + 86400000) : null,
    managementAllowedAt: now,
    revokedAt: null,
    revocationReason: null,
    credentialVersion: 1,
    currentGeneration: 0,
    currentTokenDigest: Buffer.alloc(32, 1),
    currentRefreshKeyId: 'refresh-test',
    recentConsumptions: [],
    mutationVersion: 1,
  });
  await db().collection('sessions').insertOne(row);
  return createAccessTokens({
    secret: config.JWT_SECRET,
    issuer: config.authentication.access.issuer,
    audience: config.authentication.access.audience,
    lifetimeSeconds: 900,
  }).issue({
    userId: user._id.toHexString(),
    sessionId: row._id.toHexString(),
    purpose: scope,
    credentialVersion: 1,
    now,
    deadline: row.idleExpiresAt,
  }).accessToken;
}
const request = (token, url, method = 'GET', body) =>
  dispatch(app, {
    url,
    method,
    headers: { authorization: `Bearer ${token}` },
    body: body && JSON.stringify(body),
  });
test('existing Access JWT sees promoted DB role next request; Session, event and delivery state stay unchanged', async () => {
  await users().deleteMany({});
  const user = fixture();
  await users().insertOne(user);
  const token = await credentials(user);
  assert.equal((await request(token, '/api/users')).status, 403);
  const names = [
    'sessions',
    'authSecurityEvents',
    'emailDeliveries',
    'otpChallenges',
    'events',
    'eventhistories',
    'rateLimitStates',
    'emailQuotaCounters',
  ];
  const snapshot = async () =>
    Promise.all(names.map((name) => db().collection(name).find({}).toArray()));
  const before = await snapshot();
  assert.equal((await promote(user)).status, 'promoted');
  assert.deepEqual(await snapshot(), before);
  assert.equal((await request(token, '/api/users')).status, 200);
  const event = {
    _id: new mongoose.Types.ObjectId(),
    createdBy: new mongoose.Types.ObjectId(),
    title: 'Synthetic Event',
    description: 'Synthetic description',
    status: 'published',
    date: new Date(),
    lat: 0,
    lng: 0,
  };
  await db().collection('events').insertOne(event);
  const denied = await request(token, `/api/events/${event._id}`, 'PATCH', {
    title: 'Attempted update',
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.body.code, 'EVENT_FORBIDDEN');
  assert.deepEqual(await db().collection('events').findOne({ _id: event._id }), event);
  const restricted = await credentials(user, 'onboarding');
  assert.equal((await request(restricted, '/api/users')).status, 403);
  assert.equal((await request(restricted, '/api/events')).status, 403);
});
