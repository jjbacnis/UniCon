/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies atomic profile edits, current authority and mounted self-only contracts on a disposable replica set.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const {
  authenticationEnvironment,
  applicationSettings,
} = require('../support/authentication-config.cjs');
const { parseAuthenticationSettings } = require('../../dist/config/authentication');
const {
  createTransactionCoordinator,
} = require('../../dist/shared/database/transaction-coordinator');
const { operationalDefaults } = require('../../dist/shared/rate-limit/rate-limit.policies');
const { createProfileManagement } = require('../../dist/modules/users/users.profile.service');
const { createSessionService } = require('../../dist/modules/sessions/sessions.service');
const { createSessionCommands } = require('../../dist/modules/sessions/session-commands.service');
const { createLogoutService } = require('../../dist/modules/auth/auth.logout.service');
const { createAccessTokens } = require('../../dist/modules/auth/access-token');
const { ensureSessionIndexes } = require('../../dist/modules/sessions/sessions.model');
const { ensureRateLimitIndexes } = require('../../dist/shared/rate-limit/rate-limit.model');
const { createRateLimitService } = require('../../dist/shared/rate-limit/rate-limit.service');
const { createRefreshService } = require('../../dist/modules/sessions/refresh.service');
const {
  createOnboardingCompletion,
} = require('../../dist/modules/sessions/sessions.onboarding.service');
const { createOnboardingProfile } = require('../../dist/modules/users/users.onboarding');
const { lockUserForSessionMutation } = require('../../dist/modules/users/users.session-fence');
const { profilePrivacyDefaults } = require('../../dist/modules/users/users.profile.validation');
const { ensureEmailIndexes } = require('../../dist/shared/email/email-delivery.model');
const User = require('../../dist/modules/users/users.model');
const Institution = require('../../dist/modules/institutions/institutions.model');
const createApplication = require('../../dist/config/express');
const { dispatch } = require('../support/http.cjs');
const { assertResponse } = require('../support/openapi.cjs');
const context = useTestDatabase();
const jwtSecret = 'synthetic-profile-integration-xxxxxxxxxxxxxxxxxxxxxxxxxxxx';
const settings = parseAuthenticationSettings(authenticationEnvironment(), 'test', jwtSecret);
const epoch = Date.parse('2035-01-01T00:00:00Z');
let clock = epoch;
const db = () => mongoose.connection.db;
const users = () => db().collection('users');
const sessions = () => db().collection('sessions');
const transactions = createTransactionCoordinator({
  connection: mongoose.connection,
  settings: {
    maxTransactionAttempts: operationalDefaults.maxTransactionAttempts,
    maxCommitAttempts: operationalDefaults.maxCommitAttempts,
    maxTimeMs: operationalDefaults.maxTimeMs,
  },
});
const rates = createRateLimitService({
  connection: mongoose.connection,
  environment: 'test',
  pseudonymKey: settings.rateLimitKey,
  testClock: () => new Date(clock),
});
const tokens = createAccessTokens({ secret: jwtSecret, ...settings.access, lifetimeSeconds: 900 });
const creation = createSessionService({
  connection: mongoose.connection,
  environment: 'test',
  settings,
  transactions: { ...transactions, ready: async () => {} },
  testClock: () => new Date(clock),
});
const service = (overrides = {}) =>
  createProfileManagement({
    connection: mongoose.connection,
    environment: 'test',
    tokens,
    transactions,
    testClock: () => new Date(clock),
    ...overrides,
  });
const commands = () =>
  createSessionCommands({
    connection: mongoose.connection,
    environment: 'test',
    tokens,
    transactions,
    keys: settings.refreshKeys,
    accessAudience: settings.access.audience,
    maxActiveSessions: 20,
    testClock: () => new Date(clock),
  });
const code = (expected) => (error) => error.errorCode === expected;
const row = (f) => users().findOne({ _id: f.owner._id });
const sessionRow = (f) => sessions().findOne({ _id: new mongoose.Types.ObjectId(f.created.id) });
const edit = (f, body, instance = service()) => instance.patch(body, f.token);
async function reset(now = epoch) {
  clock = now;
  for (const name of ['users', 'sessions', 'institutions'])
    await db().collection(name).deleteMany({});
}
async function fixture(complete = true) {
  const owner = {
    _id: new mongoose.Types.ObjectId(),
    email: `${new mongoose.Types.ObjectId()}@college.invalid`,
    institutionId: new mongoose.Types.ObjectId(),
    emailVerifiedAt: new Date(clock - 1000),
    onboardingCompletedAt: complete ? new Date(clock - 500) : null,
    status: 'active',
    admin: false,
    sessionMutationVersion: 0,
    ...(complete ? { firstName: 'Synthetic' } : {}),
    createdAt: new Date(clock - 1000),
    updatedAt: new Date(clock - 500),
  };
  await users().insertOne(owner);
  await db()
    .collection('institutions')
    .insertOne({
      _id: owner.institutionId,
      name: 'Synthetic College',
      shortName: 'Synthetic',
      slug: `synthetic-${owner.institutionId}`,
      emailDomains: [`${owner.institutionId}.invalid`],
      registrationEnabled: true,
    });
  const created = await creation.create({ userId: owner._id.toHexString() });
  const s = await sessions().findOne({ _id: new mongoose.Types.ObjectId(created.id) });
  const token = tokens.issue({
    userId: owner._id.toHexString(),
    sessionId: created.id,
    purpose: s.scope,
    credentialVersion: s.credentialVersion,
    now: new Date(clock),
    deadline: s.idleExpiresAt,
  }).accessToken;
  return { owner, created, token };
}
before(
  async () => {
    await context.ready;
    await User.createCollection();
    await User.createIndexes();
    await Institution.createCollection();
    await Institution.createIndexes();
    await ensureSessionIndexes(mongoose.connection);
    await ensureRateLimitIndexes(mongoose.connection);
    await ensureEmailIndexes(mongoose.connection);
  },
  { timeout: 20000 },
);

// Faults wrap real native operations; transaction snapshots/rollback/commit remain MongoDB-owned.
function afterWrite(t, hook) {
  const proto = mongoose.mongo.Collection.prototype;
  const original = proto.findOneAndUpdate;
  return t.mock.method(proto, 'findOneAndUpdate', async function (filter, change, options) {
    const result = await original.call(this, filter, change, options);
    if (this.collectionName === 'users' && change[0]?.$set?.updatedAt)
      await hook.call(this, options, result);
    return result;
  });
}
function latch() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
test('profile updates literal values, complete nested groups and only business fields; Session is byte-for-byte unchanged', async () => {
  await reset();
  const f = await fixture();
  const original = await row(f),
    s = await sessionRow(f);
  clock += 1000;
  const dto = await edit(f, {
    firstName: '$email',
    lastName: '$$NOW',
    birthday: '2000-02-29',
    bio: '<b>plain</b>\ntext',
    education: { program: '$status', semester: 2, expectedGraduation: '2037-06' },
    lifestyle: { city: '$$ROOT', languages: ['English', 'Français'] },
    privacy: { profile: 'everyone', presence: 'friends', fields: { bio: 'friends' } },
  });
  const saved = await row(f);
  assert.equal(saved.firstName, '$email');
  assert.equal(saved.lastName, '$$NOW');
  assert.deepEqual(saved.education, {
    program: '$status',
    semester: 2,
    expectedGraduation: '2037-06',
  });
  assert.deepEqual(saved.lifestyle, {
    homeCountry: null,
    city: '$$ROOT',
    housing: null,
    languages: ['English', 'Français'],
  });
  assert.equal(saved.updatedAt.getTime(), clock);
  for (const key of [
    'email',
    'institutionId',
    'emailVerifiedAt',
    'onboardingCompletedAt',
    'createdAt',
    'status',
    'admin',
  ])
    assert.deepEqual(saved[key], original[key]);
  assert.deepEqual(await sessionRow(f), s);
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal(dto.privacy.fields.program, 'onlyMe');
  assert.equal(dto.privacy.fields.bio, 'friends');
  assert.equal(dto.admin, undefined);
  assert.equal(dto.sessionMutationVersion, undefined);
});
test('clearing optional leaves preserves other values and privacy; arrays replace; identical normalized assignments preserve updatedAt', async () => {
  await reset();
  const f = await fixture();
  await edit(f, {
    lastName: 'Last',
    education: { program: 'Program', semester: 4 },
    lifestyle: { languages: ['English', 'French'] },
    privacy: { fields: { lastName: 'friends', program: 'friends' } },
  });
  clock += 1000;
  const cleared = await edit(f, {
    lastName: null,
    education: { program: null },
    lifestyle: { languages: ['Spanish'] },
  });
  assert.equal(Object.hasOwn(await row(f), 'lastName'), false);
  assert.equal(cleared.lastName, undefined);
  assert.equal(cleared.education.program, null);
  assert.equal(cleared.education.semester, 4);
  assert.equal(cleared.privacy.fields.program, 'friends');
  assert.equal(cleared.privacy.fields.lastName, 'friends');
  assert.deepEqual(cleared.lifestyle.languages, ['Spanish']);
  const saved = await row(f);
  clock += 1000;
  await edit(f, {
    firstName: '  Synthetic  ',
    lastName: null,
    education: { semester: 4 },
    lifestyle: { languages: ['Spanish'] },
  });
  const after = await row(f);
  assert.deepEqual({ ...after, sessionMutationVersion: saved.sessionMutationVersion }, saved);
  const absent = await fixture();
  const initial = await row(absent);
  await edit(absent, { privacy: { profile: 'private' }, bio: null });
  const noop = await row(absent);
  assert.equal(Object.hasOwn(noop, 'privacy'), false);
  assert.deepEqual(noop.updatedAt, initial.updatedAt);
});
test('concurrent disjoint leaf edits preserve every write and same-leaf assignments follow serialized commit order', async () => {
  await reset();
  const f = await fixture();
  await Promise.all([
    edit(f, { education: { program: 'Program' } }),
    edit(f, { education: { semester: 7 } }),
    edit(f, { privacy: { fields: { bio: 'friends' } } }),
    edit(f, { privacy: { presence: 'friends' } }),
  ]);
  const saved = await row(f);
  assert.equal(saved.education.program, 'Program');
  assert.equal(saved.education.semester, 7);
  assert.equal(saved.privacy.fields.bio, 'friends');
  assert.equal(saved.privacy.presence, 'friends');
  const committed = [];
  const recording = {
    withTransaction: (work) =>
      transactions.withTransaction(work).then((result) => {
        committed.push(result.bio);
        return result;
      }),
  };
  await Promise.all(
    ['First', 'Second'].map((bio) => edit(f, { bio }, service({ transactions: recording }))),
  );
  assert.equal((await row(f)).bio, committed.at(-1));
});
test('raw forged/foreign/stale epoch and onboarding tokens cannot edit; account/Session denials roll back User fences', async () => {
  await reset();
  const f = await fixture(),
    restricted = await fixture(false),
    foreign = await fixture();
  for (const [target, mutation, expected] of [
    [f, { credentialVersion: 2 }, 'ACCESS_TOKEN_INVALID'],
    [f, { sub: foreign.owner._id.toHexString() }, 'ACCESS_TOKEN_INVALID'],
    [restricted, {}, 'ONBOARDING_REQUIRED'],
  ]) {
    const s = await sessionRow(target);
    const jwt = require('jsonwebtoken');
    const claims = { ...tokens.verify(target.token), ...mutation };
    const raw = jwt.sign(JSON.stringify(claims), jwtSecret, {
      algorithm: 'HS256',
      header: { alg: 'HS256', typ: 'JWT' },
    });
    const all = await users().find().toArray();
    await assert.rejects(service().patch({ bio: 'denied' }, raw), code(expected));
    assert.deepEqual(await users().find().toArray(), all);
    assert.deepEqual(await sessionRow(target), s);
  }
  for (const [change, expected] of [
    [{ status: 'suspended' }, 'ACCOUNT_INACTIVE'],
    [{ status: 'deleted' }, 'ACCOUNT_UNAVAILABLE'],
  ]) {
    await users().updateOne({ _id: f.owner._id }, { $set: change });
    const original = await row(f);
    await assert.rejects(edit(f, { bio: 'denied' }), code(expected));
    assert.deepEqual(await row(f), original);
  }
});
test('malformed persisted optional data never gets repaired by PATCH, even when input replaces it', async () => {
  await reset();
  const f = await fixture();
  const base = await row(f);
  for (const broken of [
    { privacy: { profile: 'private' } },
    { education: { program: 'partial' } },
    { lifestyle: null },
    { bio: ' leading' },
    { birthday: '2036-01-01' },
    { firstName: null },
    { avatarUrl: 4 },
  ]) {
    await users().replaceOne({ _id: base._id }, { ...base, ...broken });
    const original = await row(f);
    await assert.rejects(
      edit(f, { bio: 'Replacement', education: { program: 'Replacement' } }),
      code('AUTHENTICATION_UNAVAILABLE'),
    );
    assert.deepEqual(await row(f), original);
  }
});
test('future birthday is checked against DB-authoritative UTC date and rejected atomically', async () => {
  await reset();
  const f = await fixture(),
    before = await row(f);
  await assert.rejects(
    edit(f, { firstName: 'Changed', birthday: '2035-01-02' }),
    code('VALIDATION_ERROR'),
  );
  assert.deepEqual(await row(f), before);
  assert.equal((await edit(f, { birthday: '2035-01-01' })).birthday, '2035-01-01');
});
test('post-write JWT expiry, Session expiry and clock rollback abort all profile changes', async (t) => {
  for (const mode of ['jwt', 'session', 'rollback']) {
    await reset();
    const f = await fixture();
    if (mode === 'session')
      await sessions().updateOne(
        { _id: new mongoose.Types.ObjectId(f.created.id) },
        { $set: { idleExpiresAt: new Date(clock + 10000) } },
      );
    const original = await row(f),
      originalSession = await sessionRow(f);
    const hook = afterWrite(t, async () => {
      clock = mode === 'jwt' ? epoch + 900000 : mode === 'session' ? epoch + 10000 : epoch - 1;
    });
    await assert.rejects(
      edit(f, { bio: 'Must rollback' }),
      code(
        mode === 'jwt'
          ? 'ACCESS_TOKEN_EXPIRED'
          : mode === 'session'
            ? 'SESSION_EXPIRED'
            : 'AUTHENTICATION_UNAVAILABLE',
      ),
    );
    hook.mock.restore();
    assert.deepEqual(await row(f), original);
    assert.deepEqual(await sessionRow(f), originalSession);
  }
});
test('no-op path rechecks JWT/Session deadlines and account eligibility before commit', async (t) => {
  for (const mode of ['jwt', 'session', 'account', 'revoke', 'epoch']) {
    await reset();
    const f = await fixture();
    if (mode === 'session')
      await sessions().updateOne(
        { _id: new mongoose.Types.ObjectId(f.created.id) },
        { $set: { idleExpiresAt: new Date(clock + 10000) } },
      );
    const original = await row(f);
    let reads = 0;
    const proto = mongoose.mongo.Collection.prototype,
      aggregate = proto.aggregate;
    const hook = t.mock.method(proto, 'aggregate', function (pipeline, opts) {
      if (this.collectionName === 'sessions' && ++reads === 2) {
        const at = mode === 'jwt' ? epoch + 900000 : mode === 'session' ? epoch + 10000 : epoch;
        pipeline.at(-1).$set.observedAt = { $literal: new Date(at) };
        if (['account', 'revoke', 'epoch'].includes(mode)) {
          const cursor = aggregate.call(this, pipeline, opts),
            toArray = cursor.toArray.bind(cursor);
          cursor.toArray = async () => {
            if (mode === 'account')
              await users().updateOne(
                { _id: f.owner._id },
                { $set: { status: 'suspended' } },
                { session: opts.session },
              );
            else
              await sessions().updateOne(
                { _id: new mongoose.Types.ObjectId(f.created.id) },
                {
                  $set:
                    mode === 'revoke' ? { revokedAt: new Date(clock) } : { credentialVersion: 2 },
                },
                { session: opts.session },
              );
            return toArray();
          };
          return cursor;
        }
      }
      return aggregate.call(this, pipeline, opts);
    });
    await assert.rejects(
      edit(f, { firstName: 'Synthetic' }),
      code(
        mode === 'jwt'
          ? 'ACCESS_TOKEN_EXPIRED'
          : mode === 'session'
            ? 'SESSION_EXPIRED'
            : mode === 'revoke'
              ? 'SESSION_REVOKED'
              : mode === 'epoch'
                ? 'ACCESS_TOKEN_INVALID'
                : 'ACCOUNT_INACTIVE',
      ),
    );
    hook.mock.restore();
    assert.equal(reads, 2);
    assert.deepEqual(await row(f), original);
  }
});
test('post-write account suspension and Session revoke/epoch changes abort profile and injected changes together', async (t) => {
  for (const mode of ['account', 'revoke', 'epoch']) {
    await reset();
    const f = await fixture();
    const original = await row(f),
      s = await sessionRow(f);
    const hook = afterWrite(t, async (opts) => {
      if (mode === 'account')
        await users().updateOne(
          { _id: f.owner._id },
          { $set: { status: 'suspended' } },
          { session: opts.session },
        );
      else
        await sessions().updateOne(
          { _id: s._id },
          { $set: mode === 'revoke' ? { revokedAt: new Date(clock) } : { credentialVersion: 2 } },
          { session: opts.session },
        );
    });
    await assert.rejects(
      edit(f, { bio: 'Must rollback' }),
      code(
        mode === 'account'
          ? 'ACCOUNT_INACTIVE'
          : mode === 'revoke'
            ? 'SESSION_REVOKED'
            : 'ACCESS_TOKEN_INVALID',
      ),
    );
    hook.mock.restore();
    assert.deepEqual(await row(f), original);
    assert.deepEqual(await sessionRow(f), s);
  }
});
test('lost profile write predicate retries entire transaction and preserves both concurrent profile values', async (t) => {
  await reset();
  const f = await fixture();
  const proto = mongoose.mongo.Collection.prototype,
    original = proto.findOneAndUpdate;
  let writes = 0;
  const hook = t.mock.method(proto, 'findOneAndUpdate', async function (filter, update, opts) {
    if (this.collectionName === 'users' && update[0]?.$set?.updatedAt && ++writes === 1) {
      await original.call(this, filter, update, opts);
      return null;
    }
    return original.call(this, filter, update, opts);
  });
  const initial = await row(f);
  await edit(f, { bio: 'Retried' });
  hook.mock.restore();
  assert.equal(writes, 2);
  assert.equal((await row(f)).sessionMutationVersion, initial.sessionMutationVersion + 1);
  assert.equal((await row(f)).bio, 'Retried');
});
test('revoke/logout winners deny PATCH; PATCH winning first retains later revocation authority', async (t) => {
  for (const operation of ['revoke', 'logout']) {
    await reset();
    const f = await fixture();
    const terminal = async () =>
      operation === 'revoke'
        ? commands().revoke({ accessToken: f.token, targetId: f.created.id })
        : createLogoutService({
            connection: mongoose.connection,
            environment: 'test',
            keys: settings.refreshKeys,
            accessAudience: settings.access.audience,
            transactions,
            testClock: () => new Date(clock),
          }).logout(f.created.refreshToken);
    await terminal();
    const original = await row(f);
    await assert.rejects(edit(f, { bio: 'denied' }), code('SESSION_REVOKED'));
    assert.deepEqual(await row(f), original);
  }
  await reset();
  const f = await fixture(),
    entered = latch(),
    release = latch();
  const hook = afterWrite(t, async () => {
    entered.resolve();
    await release.promise;
  });
  const patching = edit(f, { bio: 'Committed first' });
  await entered.promise;
  const revoking = commands().revoke({ accessToken: f.token, targetId: f.created.id });
  release.resolve();
  await Promise.all([patching, revoking]);
  hook.mock.restore();
  assert.equal((await row(f)).bio, 'Committed first');
  assert.ok((await sessionRow(f)).revokedAt);
});
test('fenced suspension serializes against PATCH in both orders', async (t) => {
  await reset();
  const f = await fixture();
  const suspend = () =>
    transactions.withTransaction(async (session) => {
      await lockUserForSessionMutation({
        connection: mongoose.connection,
        session,
        userId: f.owner._id,
        environment: 'test',
        testTime: new Date(clock),
      });
      await users().updateOne({ _id: f.owner._id }, { $set: { status: 'suspended' } }, { session });
    });
  const entered = latch(),
    release = latch();
  const hook = afterWrite(t, async () => {
    entered.resolve();
    await release.promise;
  });
  const updating = edit(f, { bio: 'Before suspension' });
  await entered.promise;
  const suspending = suspend();
  release.resolve();
  await Promise.all([updating, suspending]);
  hook.mock.restore();
  const saved = await row(f);
  assert.equal(saved.bio, 'Before suspension');
  assert.equal(saved.status, 'suspended');
  await assert.rejects(edit(f, { bio: 'After suspension' }), code('ACCOUNT_INACTIVE'));
  assert.deepEqual(await row(f), saved);
});
test('refresh and other onboarding Session elevation preserve the edited full profile and Session authority', async () => {
  await reset();
  const f = await fixture();
  const restricted = await fixture(false);
  // Attach the restricted Session to the same User using a real pre-completion creation.
  await users().updateOne({ _id: f.owner._id }, { $set: { onboardingCompletedAt: null } });
  const second = await creation.create({ userId: f.owner._id.toHexString() });
  const secondRow = await sessions().findOne({ _id: new mongoose.Types.ObjectId(second.id) });
  const secondToken = tokens.issue({
    userId: f.owner._id.toHexString(),
    sessionId: second.id,
    purpose: 'onboarding',
    credentialVersion: secondRow.credentialVersion,
    now: new Date(clock),
    deadline: secondRow.idleExpiresAt,
  }).accessToken;
  await users().updateOne(
    { _id: f.owner._id },
    { $set: { onboardingCompletedAt: f.owner.onboardingCompletedAt } },
  );
  const refresher = createRefreshService({
    connection: mongoose.connection,
    environment: 'test',
    settings,
    jwtSecret,
    rateLimits: rates,
    testClock: () => new Date(clock),
    sendSecurityEvent: async () => {},
  });
  const completer = createOnboardingCompletion({
    connection: mongoose.connection,
    environment: 'test',
    settings,
    jwtSecret,
    rateLimits: rates,
    profile: createOnboardingProfile({
      connection: mongoose.connection,
      environment: 'test',
      testClock: () => new Date(clock),
    }),
    testClock: () => new Date(clock),
  });
  const [edited, refreshed, completed] = await Promise.all([
    edit(f, { firstName: 'Edited', education: { semester: 8 } }),
    refresher.refresh(f.created.refreshToken, '192.0.2.80'),
    completer.complete({ firstName: 'Ignored' }, secondToken, second.refreshToken, '192.0.2.81'),
  ]);
  assert.equal(edited.firstName, 'Edited');
  assert.equal(refreshed.scope, 'full');
  assert.equal(completed.scope, 'full');
  assert.equal((await row(f)).firstName, 'Edited');
  assert.equal((await row(f)).education.semester, 8);
  await edit(f, { bio: 'Old access remains valid after ordinary rotation' });
  assert.equal(await users().countDocuments(), 2);
  assert.ok(restricted);
});
function uncertain() {
  const error = new mongoose.mongo.MongoServerError({
    message: 'synthetic commit acknowledgement loss',
  });
  error.addErrorLabel('UnknownTransactionCommitResult');
  return error;
}
test('unknown native commit retries only commit; unresolved outcome returns no success while retaining committed profile', async (t) => {
  for (const resolve of [true, false]) {
    await reset();
    const f = await fixture();
    const original = await row(f);
    let commits = 0,
      work = 0;
    const start = mongoose.connection.startSession.bind(mongoose.connection);
    const hook = t.mock.method(mongoose.connection, 'startSession', async (...args) => {
      const session = await start(...args),
        commit = session.commitTransaction.bind(session);
      session.commitTransaction = async () => {
        commits++;
        if (commits === 1) {
          await commit();
          throw uncertain();
        }
        if (!resolve) throw uncertain();
        return commit();
      };
      return session;
    });
    const instance = service({
      transactions: {
        withTransaction: (callback) =>
          transactions.withTransaction((session) => {
            work++;
            return callback(session);
          }),
      },
    });
    if (resolve) await edit(f, { bio: 'Committed' }, instance);
    else
      await assert.rejects(
        edit(f, { bio: 'Committed' }, instance),
        code('AUTHENTICATION_UNAVAILABLE'),
      );
    hook.mock.restore();
    assert.equal(work, 1);
    assert.ok(commits >= 2);
    assert.equal((await row(f)).bio, 'Committed');
    assert.equal((await row(f)).sessionMutationVersion, original.sessionMutationVersion + 1);
  }
});
test('mounted GET/PATCH parity exposes self defaults, preserves admin DTO/policy and denies foreign-profile routes', async (t) => {
  await reset(Date.now());
  const f = await fixture(),
    restricted = await fixture(false);
  t.mock.method(console, 'info', () => {});
  const app = createApplication(applicationSettings({ JWT_SECRET: jwtSecret }));
  const call = (method, token, body, url = '/api/users/me') =>
    dispatch(app, {
      method,
      url,
      headers: {
        authorization: `Bearer ${token}`,
        cookie: 'unicon-refresh-dev=x; unicon-refresh-dev=y',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const self = await call('GET', f.token);
  assert.equal(self.status, 200);
  assertResponse('get', '/api/users/me', self);
  assert.deepEqual(self.body.data.privacy, profilePrivacyDefaults);
  const beforeSession = await sessionRow(f);
  const reply = await call('PATCH', f.token, {
    education: { program: 'Mounted' },
    privacy: { profile: 'everyone' },
  });
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  assertResponse('patch', '/api/users/me', reply);
  assert.equal(reply.headers['set-cookie'], undefined);
  assert.deepEqual(await sessionRow(f), beforeSession);
  assert.deepEqual((await call('GET', f.token)).body, reply.body);
  const denied = await call('PATCH', restricted.token, { bio: 'Denied' });
  assert.equal(denied.body.code, 'ONBOARDING_REQUIRED');
  assertResponse('patch', '/api/users/me', denied);
  assert.equal((await call('GET', restricted.token)).status, 200);
  assert.equal(
    (await call('GET', f.token, undefined, `/api/users/${restricted.owner._id}`)).status,
    404,
  );
  assert.equal((await call('GET', f.token, undefined, '/api/users')).body.code, 'ADMIN_REQUIRED');
  await users().updateOne({ _id: f.owner._id }, { $set: { admin: true } });
  const admin = await call('GET', f.token, undefined, '/api/users');
  assert.equal(admin.status, 200);
  assertResponse('get', '/api/users', admin);
  for (const user of admin.body.data)
    for (const key of ['education', 'privacy', 'bio', 'institution', 'birthday'])
      assert.equal(user[key], undefined);
  await users().updateOne({ _id: f.owner._id }, { $set: { privacy: { profile: 'private' } } });
  const corrupt = await call('GET', f.token);
  assert.equal(corrupt.status, 503);
  assertResponse('get', '/api/users/me', corrupt);
});
test('mounted uncertain commit emits only safe 503 without cookies/credentials and never replays business work', async (t) => {
  await reset(Date.now());
  const f = await fixture();
  const before = await row(f),
    beforeSession = await sessionRow(f);
  t.mock.method(console, 'info', () => {});
  const app = createApplication(applicationSettings({ JWT_SECRET: jwtSecret }));
  const start = mongoose.connection.startSession.bind(mongoose.connection);
  let commits = 0;
  t.mock.method(mongoose.connection, 'startSession', async (...args) => {
    const session = await start(...args),
      commit = session.commitTransaction.bind(session);
    session.commitTransaction = async () => {
      if (++commits === 1) await commit();
      throw uncertain();
    };
    return session;
  });
  const reply = await dispatch(app, {
    method: 'PATCH',
    url: '/api/users/me',
    headers: { authorization: `Bearer ${f.token}` },
    body: '{"bio":"Committed without acknowledgement"}',
  });
  assert.equal(reply.status, 503);
  assertResponse('patch', '/api/users/me', reply);
  assert.equal(reply.headers['set-cookie'], undefined);
  assert.equal(reply.body.data, undefined);
  assert.equal((await row(f)).bio, 'Committed without acknowledgement');
  assert.equal((await row(f)).sessionMutationVersion, before.sessionMutationVersion + 1);
  assert.deepEqual(await sessionRow(f), beforeSession);
});
