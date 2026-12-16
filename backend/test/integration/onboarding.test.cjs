/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves same-Session onboarding, current write authority and failure atomicity in a disposable replica set.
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
const { createRateLimitService } = require('../../dist/shared/rate-limit/rate-limit.service');
const { createRateLimitKeys } = require('../../dist/shared/rate-limit/rate-limit.keys');
const {
  ensureRateLimitIndexes,
  stateCollectionName,
} = require('../../dist/shared/rate-limit/rate-limit.model');
const {
  ensureSessionIndexes,
  sessionRecordSchema,
} = require('../../dist/modules/sessions/sessions.model');
const {
  ensureEmailIndexes,
  securityEventsCollection,
  deliveriesCollection,
} = require('../../dist/shared/email/email-delivery.model');
const { createSessionService } = require('../../dist/modules/sessions/sessions.service');
const { createRefreshService } = require('../../dist/modules/sessions/refresh.service');
const {
  createOnboardingCompletion,
} = require('../../dist/modules/sessions/sessions.onboarding.service');
const { createOnboardingProfile } = require('../../dist/modules/users/users.onboarding');
const { lockUserForSessionMutation } = require('../../dist/modules/users/users.session-fence');
const { createAccessTokens } = require('../../dist/modules/auth/access-token');
const { createSessionCommands } = require('../../dist/modules/sessions/session-commands.service');
const { createLogoutService } = require('../../dist/modules/auth/auth.logout.service');
const {
  createTransactionCoordinator,
} = require('../../dist/shared/database/transaction-coordinator');
const { operationalDefaults } = require('../../dist/shared/rate-limit/rate-limit.policies');
const {
  parseRefreshCredential,
  deploymentAudience,
  prepareRefresh,
  refreshMacInput,
} = require('../../dist/modules/sessions/refresh-credential');
const { profilePrivacyDefaults } = require('../../dist/modules/users/users.profile.validation');
const User = require('../../dist/modules/users/users.model');
const Institution = require('../../dist/modules/institutions/institutions.model');
const { dispatch } = require('../support/http.cjs');
const createApplication = require('../../dist/config/express');
const { assertResponse } = require('../support/openapi.cjs');
const crypto = require('node:crypto');
const context = useTestDatabase();
const jwtSecret = 'synthetic-onboarding-only-jwt-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
const settings = parseAuthenticationSettings(authenticationEnvironment(), 'test', jwtSecret);
const epoch = Date.parse('2035-01-01T00:00:00Z');
let clock = epoch;
const db = () => mongoose.connection.db;
const users = () => db().collection('users');
const sessions = () => db().collection('sessions', { promoteBuffers: true });
const rates = createRateLimitService({
  connection: mongoose.connection,
  environment: 'test',
  pseudonymKey: settings.rateLimitKey,
  testClock: () => new Date(clock),
});
const rateKeys = createRateLimitKeys(settings.rateLimitKey, 'test');
const transactions = createTransactionCoordinator({
  connection: mongoose.connection,
  settings: {
    maxTransactionAttempts: operationalDefaults.maxTransactionAttempts,
    maxCommitAttempts: operationalDefaults.maxCommitAttempts,
    maxTimeMs: operationalDefaults.maxTimeMs,
  },
});
const profile = createOnboardingProfile({
  connection: mongoose.connection,
  environment: 'test',
  testClock: () => new Date(clock),
});
const tokens = createAccessTokens({
  secret: jwtSecret,
  issuer: settings.access.issuer,
  audience: settings.access.audience,
  lifetimeSeconds: 900,
});
const creation = createSessionService({
  connection: mongoose.connection,
  environment: 'test',
  settings,
  transactions: rates,
  testClock: () => new Date(clock),
});
const service = (overrides = {}) =>
  createOnboardingCompletion({
    connection: mongoose.connection,
    environment: 'test',
    settings,
    jwtSecret,
    rateLimits: rates,
    profile,
    testClock: () => new Date(clock),
    ...overrides,
  });
const refresher = () =>
  createRefreshService({
    connection: mongoose.connection,
    environment: 'test',
    settings,
    jwtSecret,
    rateLimits: rates,
    testClock: () => new Date(clock),
    sendSecurityEvent: async () => {},
  });
const row = (f) => sessions().findOne({ _id: f.id });
const userRow = (f) => users().findOne({ _id: f.user._id });
const complete = (f, body = { firstName: 'Synthetic' }, instance = service()) =>
  instance.complete(body, f.accessToken, f.refreshToken, '192.0.2.42');
const stable = (value) =>
  Object.fromEntries(
    Object.entries(value).filter(
      ([key]) =>
        ![
          'scope',
          'credentialVersion',
          'currentGeneration',
          'currentTokenDigest',
          'currentRefreshKeyId',
          'recentConsumptions',
          'mutationVersion',
          'idleExpiresAt',
        ].includes(key),
    ),
  );
async function reset(now = epoch) {
  clock = now;
  for (const name of [
    'users',
    'sessions',
    'institutions',
    securityEventsCollection,
    deliveriesCollection,
  ])
    await db().collection(name).deleteMany({});
  await db()
    .collection(stateCollectionName)
    .deleteMany({ _id: { $ne: rateKeys.binding.id } });
}
async function fixture(existingUser) {
  const user = existingUser ?? {
    _id: new mongoose.Types.ObjectId(),
    email: `${new mongoose.Types.ObjectId()}@college.invalid`,
    institutionId: new mongoose.Types.ObjectId(),
    emailVerifiedAt: new Date(clock - 1000),
    onboardingCompletedAt: null,
    status: 'active',
    admin: false,
    sessionMutationVersion: 0,
    createdAt: new Date(clock - 1000),
    updatedAt: new Date(clock - 1000),
  };
  let created;
  if (existingUser) created = await creation.create({ userId: user._id.toHexString() });
  else {
    await db()
      .collection('institutions')
      .insertOne({
        _id: user.institutionId,
        name: 'Synthetic College',
        shortName: 'Synthetic',
        slug: `synthetic-${user.institutionId}`,
        emailDomains: [`${user.institutionId}.invalid`],
        registrationEnabled: true,
      });
    const result = await creation.withCreation((ctx) =>
      ctx.create(
        { userId: user._id.toHexString(), browser: 'Synthetic Browser', os: 'Synthetic OS' },
        (session) => users().insertOne(user, { session }),
      ),
    );
    created = result.created;
  }
  const f = {
    user,
    id: new mongoose.Types.ObjectId(created.id),
    refreshToken: created.refreshToken,
  };
  const current = await row(f);
  f.accessToken = tokens.issue({
    userId: user._id.toHexString(),
    sessionId: created.id,
    purpose: current.scope,
    credentialVersion: current.credentialVersion,
    now: new Date(clock),
    deadline: current.idleExpiresAt,
  }).accessToken;
  return f;
}
async function noAlerts() {
  assert.equal(await db().collection(securityEventsCollection).countDocuments(), 0);
  assert.equal(await db().collection(deliveriesCollection).countDocuments(), 0);
}
before(
  async () => {
    await context.ready;
    await User.createCollection();
    await User.createIndexes();
    await Institution.createCollection();
    await Institution.createIndexes();
    await ensureRateLimitIndexes(mongoose.connection);
    await ensureSessionIndexes(mongoose.connection);
    await ensureEmailIndexes(mongoose.connection);
  },
  { timeout: 20000 },
);

test('completion persists literal names/private defaults, elevates one existing slot and preserves history/cooldown', async () => {
  await reset();
  const f = await fixture();
  const before = await row(f);
  clock += 1000;
  const result = await complete(f, { firstName: '$email', lastName: '$$NOW' });
  const after = await row(f),
    user = await userRow(f),
    claims = tokens.verify(result.accessToken);
  assert.deepEqual(stable(after), stable(before));
  assert.equal(after.scope, 'full');
  assert.equal(after.credentialVersion, before.credentialVersion + 1);
  assert.equal(after.currentGeneration, 0);
  assert.deepEqual(after.recentConsumptions, []);
  assert.equal(after.mutationVersion, before.mutationVersion + 1);
  assert.equal(
    after.idleExpiresAt.getTime(),
    clock + settings.policies.sessions.fullIdleSeconds * 1000,
  );
  assert.equal(user.firstName, '$email');
  assert.equal(user.lastName, '$$NOW');
  assert.equal(user.onboardingCompletedAt.getTime(), clock);
  assert.equal(user.updatedAt.getTime(), clock);
  assert.equal(user.createdAt.getTime(), f.user.createdAt.getTime());
  assert.deepEqual(user.privacy, profilePrivacyDefaults);
  assert.equal(user.birthday, null);
  assert.deepEqual(user.education, { program: null, semester: null, expectedGraduation: null });
  assert.equal(claims.purpose, 'full');
  assert.equal(claims.credentialVersion, after.credentialVersion);
  assert.equal(parseRefreshCredential(result.refreshToken).generation, 0);
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal(await users().countDocuments(), 1);
  assert.equal(sessionRecordSchema.safeParse(after).success, true);
  await noAlerts();
});

test('same-Session concurrent completion has exactly one credential winner and old epoch never reissues or revokes', async () => {
  await reset();
  const f = await fixture();
  const outcomes = await Promise.allSettled([
    complete(f, { firstName: 'First' }),
    complete(f, { firstName: 'Second' }),
  ]);
  assert.equal(outcomes.filter((v) => v.status === 'fulfilled').length, 1);
  assert.equal(
    outcomes.find((v) => v.status === 'rejected').reason.errorCode,
    'ACCESS_TOKEN_INVALID',
  );
  assert.ok(['First', 'Second'].includes((await userRow(f)).firstName));
  clock += 11000;
  await assert.rejects(complete(f), { errorCode: 'ACCESS_TOKEN_INVALID' });
  clock += 11000; // The prior admitted rejection spent the shared Session budget.
  await assert.rejects(refresher().refresh(f.refreshToken, '192.0.2.42'), {
    errorCode: 'REFRESH_TOKEN_INVALID',
  });
  const winner = outcomes.find((v) => v.status === 'fulfilled').value;
  await assert.rejects(
    service().complete({}, winner.accessToken, winner.refreshToken, '192.0.2.42'),
    { errorCode: 'ACCESS_TOKEN_INVALID' },
  );
  assert.equal((await row(f)).revokedAt, null);
  await noAlerts();
});

test('different onboarding Sessions elevate independently, preserve first profile and leave untouched Sessions restricted', async () => {
  await reset();
  const first = await fixture(),
    second = await fixture(first.user),
    untouched = await fixture(first.user);
  const secondBefore = await row(second),
    untouchedBefore = await row(untouched);
  await Promise.all([
    complete(first, { firstName: 'Established' }),
    complete(second, { firstName: 'Other' }),
  ]);
  const saved = await userRow(first);
  assert.ok(['Established', 'Other'].includes(saved.firstName));
  assert.deepEqual(stable(await row(second)), stable(secondBefore));
  assert.deepEqual(await row(untouched), untouchedBefore);
  clock += 1000;
  const later = await complete(untouched, {});
  const persisted = await userRow(first);
  delete persisted.sessionMutationVersion;
  delete saved.sessionMutationVersion;
  assert.deepEqual(persisted, saved);
  assert.equal(later.scope, 'full');
  assert.equal(await sessions().countDocuments(), 3);
  await noAlerts();
});

test('profile validation failures and malformed completed profiles cannot partially complete or be repaired by another Session', async () => {
  await reset();
  const f = await fixture();
  await assert.rejects(complete(f, {}), { errorCode: 'VALIDATION_ERROR' });
  assert.equal((await userRow(f)).onboardingCompletedAt, null);
  assert.equal((await row(f)).scope, 'onboarding');
  clock += 11000;
  const other = await fixture(f.user);
  await complete(f);
  await users().updateOne({ _id: f.user._id }, { $unset: { firstName: '' } });
  await assert.rejects(complete(other, { firstName: 'Repair forbidden' }), {
    errorCode: 'AUTHENTICATION_UNAVAILABLE',
  });
  assert.equal((await userRow(f)).firstName, undefined);
  assert.equal((await row(other)).scope, 'onboarding');
});

test('Bearer/refresh identity and MAC bindings reject before target mutations, including foreign sub and mismatched epoch', async () => {
  await reset();
  const f = await fixture(),
    foreign = await fixture();
  const saved = await userRow(f),
    sessionBefore = await row(f);
  for (const [access, refresh] of [
    [f.accessToken, foreign.refreshToken],
    [foreign.accessToken, f.refreshToken],
    [f.accessToken, f.refreshToken.slice(0, -2) + 'xx'],
  ])
    await assert.rejects(
      service().complete({ firstName: 'Denied' }, access, refresh, '192.0.2.42'),
      { errorCode: 'REFRESH_TOKEN_INVALID' },
    );
  const forgedOwner = tokens.issue({
    userId: foreign.user._id.toHexString(),
    sessionId: f.id.toHexString(),
    purpose: 'onboarding',
    credentialVersion: 1,
    now: new Date(clock),
    deadline: sessionBefore.idleExpiresAt,
  }).accessToken;
  await assert.rejects(service().complete({}, forgedOwner, f.refreshToken, '192.0.2.42'), {
    errorCode: 'ACCESS_TOKEN_INVALID',
  });
  const wrongEpoch = tokens.issue({
    userId: f.user._id.toHexString(),
    sessionId: f.id.toHexString(),
    purpose: 'onboarding',
    credentialVersion: 2,
    now: new Date(clock),
    deadline: sessionBefore.idleExpiresAt,
  }).accessToken;
  await assert.rejects(service().complete({}, wrongEpoch, f.refreshToken, '192.0.2.42'), {
    errorCode: 'REFRESH_TOKEN_INVALID',
  });
  assert.deepEqual(await userRow(f), saved);
  assert.deepEqual(await row(f), sessionBefore);
  await noAlerts();
});

test('refresh-first completion uses original inclusive grace and never performs compromise containment outside grace', async () => {
  for (const offset of [4999, 5000, 5001]) {
    await reset();
    const f = await fixture();
    await refresher().refresh(f.refreshToken, '192.0.2.42');
    clock += offset;
    await assert.rejects(complete(f), {
      errorCode: offset <= 5000 ? 'REFRESH_CONFLICT' : 'REFRESH_TOKEN_INVALID',
    });
    assert.equal((await row(f)).revokedAt, null);
    assert.equal((await userRow(f)).onboardingCompletedAt, null);
    await noAlerts();
  }
});

test('ordinary P5 refresh still revokes proven current-epoch reuse while completion never does', async () => {
  await reset();
  const f = await fixture();
  await refresher().refresh(f.refreshToken, '192.0.2.42');
  clock += 11000;
  await assert.rejects(complete(f), { errorCode: 'REFRESH_TOKEN_INVALID' });
  await noAlerts();
  clock += 11000;
  await assert.rejects(refresher().refresh(f.refreshToken, '192.0.2.42'), {
    errorCode: 'REFRESH_TOKEN_INVALID',
  });
  assert.ok((await row(f)).revokedAt);
  assert.equal(await db().collection(securityEventsCollection).countDocuments(), 1);
});

test('current proof after earlier refresh elevates to an empty new-epoch ring while preserving refresh telemetry', async () => {
  await reset();
  const f = await fixture();
  const refreshed = await refresher().refresh(f.refreshToken, '192.0.2.42');
  f.refreshToken = refreshed.refreshToken;
  f.accessToken = refreshed.accessToken;
  const before = await row(f);
  await complete(f);
  const after = await row(f);
  assert.deepEqual(stable(after), stable(before));
  assert.deepEqual(after.recentConsumptions, []);
  assert.equal(after.currentGeneration, 0);
  assert.equal(sessionRecordSchema.safeParse(after).success, true);
});

test('lost Session write predicate aborts the first profile/candidate and only bounded retry commits', async (t) => {
  await reset();
  const f = await fixture();
  let attempts = 0;
  const candidates = [];
  const proto = Object.getPrototypeOf(sessions()),
    original = proto.findOneAndUpdate;
  t.mock.method(proto, 'findOneAndUpdate', async function (filter, update, options) {
    if (this.collectionName === 'sessions' && update[0]?.$set?.scope === 'full') {
      attempts++;
      candidates.push(update[0].$set.currentTokenDigest.$literal);
      if (attempts === 1) return null;
    }
    return original.call(this, filter, update, options);
  });
  const result = await complete(f);
  assert.equal(attempts, 2);
  assert.notDeepEqual(candidates[0], candidates[1]);
  assert.deepEqual((await row(f)).currentTokenDigest, candidates[1]);
  assert.equal((await userRow(f)).sessionMutationVersion, 2); // creation + one winning completion fence
  assert.equal(result.scope, 'full');
});

test('write-time JWT/onboarding expiry and clock rollback after profile write roll back the complete inner transaction', async () => {
  for (const mode of ['jwt', 'onboarding', 'rollback']) {
    await reset();
    const f = await fixture();
    const before = await row(f);
    let writes = 0;
    if (mode === 'onboarding') {
      await sessions().updateOne(
        { _id: f.id },
        {
          $set: {
            idleExpiresAt: new Date(clock + 1000),
            onboardingExpiresAt: new Date(clock + 1000),
          },
        },
      );
    }
    const delayed = {
      ...profile,
      async completeFirst(...args) {
        const at = await profile.completeFirst(...args);
        writes++;
        clock += mode === 'jwt' ? 900000 : mode === 'onboarding' ? 1000 : -1;
        return at;
      },
    };
    await assert.rejects(complete(f, { firstName: 'Rollback' }, service({ profile: delayed })), {
      errorCode:
        mode === 'jwt'
          ? 'ACCESS_TOKEN_EXPIRED'
          : mode === 'onboarding'
            ? 'SESSION_EXPIRED'
            : 'AUTHENTICATION_UNAVAILABLE',
    });
    const saved = await userRow(f);
    assert.equal(writes, 1);
    assert.equal(saved.onboardingCompletedAt, null);
    assert.equal(saved.firstName, undefined);
    assert.equal(saved.updatedAt.getTime(), f.user.updatedAt.getTime());
    assert.equal((await row(f)).credentialVersion, before.credentialVersion);
  }
});

test('retired verifier cutoff is inclusive and is enforced again at the elevation write after profile mutation', async () => {
  for (const advance of [1, 2]) {
    await reset();
    const f = await fixture();
    const cutoff = clock + 1;
    const rotated = {
      ...settings,
      refreshKeys: {
        activeKeyId: 'new-signer',
        keys: [
          {
            ...settings.refreshKeys.keys[0],
            lastSignedAt: new Date(cutoff - 35 * 86400000).toISOString(),
          },
          {
            id: 'new-signer',
            secret: 'synthetic-new-only-refresh-key-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
          },
        ],
      },
    };
    const delayed = {
      ...profile,
      async completeFirst(...args) {
        const at = await profile.completeFirst(...args);
        clock += advance;
        return at;
      },
    };
    if (advance > 1) {
      await assert.rejects(
        complete(f, { firstName: 'Denied' }, service({ settings: rotated, profile: delayed })),
        { errorCode: 'REFRESH_TOKEN_INVALID' },
      );
      assert.equal((await userRow(f)).onboardingCompletedAt, null);
      assert.equal((await row(f)).scope, 'onboarding');
    } else {
      const result = await complete(
        f,
        { firstName: 'Allowed' },
        service({ settings: rotated, profile: delayed }),
      );
      assert.equal(parseRefreshCredential(result.refreshToken).keyId, 'new-signer');
    }
  }
});

async function authorityMutation(f, kind) {
  if (kind === 'suspend')
    return transactions.withTransaction(async (session) => {
      await lockUserForSessionMutation({
        connection: mongoose.connection,
        session,
        userId: f.user._id,
        environment: 'test',
        testTime: new Date(clock),
      });
      await users().updateOne({ _id: f.user._id }, { $set: { status: 'suspended' } }, { session });
    });
  if (kind === 'logout')
    return createLogoutService({
      connection: mongoose.connection,
      environment: 'test',
      keys: settings.refreshKeys,
      accessAudience: settings.access.audience,
      transactions,
      testClock: () => new Date(clock),
    }).logout(f.refreshToken);
  return createSessionCommands({
    connection: mongoose.connection,
    environment: 'test',
    tokens,
    transactions,
    keys: settings.refreshKeys,
    accessAudience: settings.access.audience,
    maxActiveSessions: 20,
    testClock: () => new Date(clock),
  }).revoke({ accessToken: f.accessToken, targetId: f.id.toHexString() });
}

test('revoke/logout/suspension and completion linearize through the existing User fence in both orders', async (t) => {
  for (const kind of ['revoke', 'logout', 'suspend']) {
    // Pause completion before the real User fence; the genuine competing operation commits first.
    await reset();
    const f = await fixture();
    const proto = Object.getPrototypeOf(users()),
      update = proto.updateOne;
    let reached, release;
    const entered = new Promise((r) => {
        reached = r;
      }),
      resume = new Promise((r) => {
        release = r;
      });
    let held = false;
    const mock = t.mock.method(proto, 'updateOne', async function (filter, change, ...rest) {
      if (!held && this.collectionName === 'users' && change.$inc?.sessionMutationVersion) {
        held = true;
        reached();
        await resume;
      }
      return update.call(this, filter, change, ...rest);
    });
    const pending = complete(f);
    await entered;
    await authorityMutation(f, kind);
    release();
    await assert.rejects(pending, {
      errorCode: kind === 'suspend' ? 'ACCOUNT_INACTIVE' : 'SESSION_REVOKED',
    });
    mock.mock.restore();
    assert.equal((await userRow(f)).onboardingCompletedAt, null);
    assert.equal((await row(f)).scope, 'onboarding');
    // Pause the real competitor before its fence, then let completion win.
    await reset();
    const winning = await fixture();
    let start, allow;
    const ready = new Promise((r) => {
        start = r;
      }),
      gate = new Promise((r) => {
        allow = r;
      });
    let blocked = false;
    const other = t.mock.method(proto, 'updateOne', async function (filter, change, ...rest) {
      if (!blocked && this.collectionName === 'users' && change.$inc?.sessionMutationVersion) {
        blocked = true;
        start();
        await gate;
      }
      return update.call(this, filter, change, ...rest);
    });
    const competing = authorityMutation(winning, kind);
    await ready;
    const result = await complete(winning);
    allow();
    if (kind === 'suspend') await competing;
    else if (kind === 'logout')
      await competing; // old epoch may clear but cannot revoke the elevated Session
    else await assert.rejects(competing, { errorCode: 'ACCESS_TOKEN_INVALID' });
    other.mock.restore();
    assert.equal((await row(winning)).scope, 'full');
    assert.equal((await row(winning)).revokedAt, null);
    assert.equal((await userRow(winning)).firstName, 'Synthetic');
    if (kind === 'suspend') {
      await assert.rejects(refresher().refresh(result.refreshToken, '192.0.2.43'), {
        errorCode: 'ACCOUNT_INACTIVE',
      });
    } else {
      // Current full credentials can revoke after completion, without resurrection on replay.
      winning.accessToken = result.accessToken;
      await authorityMutation(winning, 'revoke');
      assert.ok((await row(winning)).revokedAt);
    }
    await noAlerts();
  }
});

test('completion versus genuine refresh has one epoch transition and respects both admission orderings', async (t) => {
  for (const winner of ['refresh', 'completion']) {
    await reset();
    const f = await fixture();
    const reserve = rates.reserveInTransaction;
    let reach, release;
    const ready = new Promise((r) => {
        reach = r;
      }),
      gate = new Promise((r) => {
        release = r;
      });
    let blocked = false;
    const mock = t.mock.method(rates, 'reserveInTransaction', async (...args) => {
      if (!blocked) {
        blocked = true;
        reach();
        await gate;
      }
      return reserve(...args);
    });
    const loser =
      winner === 'refresh' ? complete(f) : refresher().refresh(f.refreshToken, '192.0.2.42');
    await ready;
    if (winner === 'refresh') await refresher().refresh(f.refreshToken, '192.0.2.42');
    else await complete(f);
    release();
    await assert.rejects(loser, {
      errorCode: winner === 'refresh' ? 'REFRESH_CONFLICT' : 'REFRESH_TOKEN_INVALID',
    });
    mock.mock.restore();
    assert.equal((await row(f)).scope, winner === 'refresh' ? 'onboarding' : 'full');
    await noAlerts();
  }
});

function unknownCommit() {
  const error = new mongoose.mongo.MongoServerError({
    code: 91,
    errmsg: 'synthetic ambiguous commit',
  });
  error.addErrorLabel('UnknownTransactionCommitResult');
  return error;
}
test('real committed uncertain outcomes retry only commit; unresolved completion never signs or replays business work', async (t) => {
  for (const mode of ['once', 'unresolved']) {
    await reset();
    const f = await fixture();
    const business = new WeakSet();
    let writes = 0,
      commits = 0,
      successorMacs = 0,
      confirmed = false;
    const nativeHmac = crypto.createHmac;
    const hmacMock = t.mock.method(crypto, 'createHmac', (...args) => {
      const hmac = nativeHmac(...args),
        update = hmac.update.bind(hmac);
      hmac.update = (data, ...rest) => {
        if (
          typeof data === 'string' &&
          data.startsWith('UniCon/refresh/r1\0') &&
          data.includes(`.${f.id.toHexString()}.2.0.`)
        ) {
          assert.equal(confirmed, true);
          successorMacs++;
        }
        return update(data, ...rest);
      };
      return hmac;
    });
    const observed = {
      ...profile,
      async completeFirst(session, ...rest) {
        business.add(session);
        writes++;
        return profile.completeFirst(session, ...rest);
      },
    };
    const start = mongoose.connection.startSession.bind(mongoose.connection);
    const mock = t.mock.method(mongoose.connection, 'startSession', async (...args) => {
      const session = await start(...args),
        commit = session.commitTransaction.bind(session);
      session.commitTransaction = async () => {
        await commit();
        if (business.has(session)) {
          commits++;
          if (mode === 'unresolved' || commits === 1) throw unknownCommit();
          confirmed = true;
        }
      };
      return session;
    });
    if (mode === 'unresolved')
      await assert.rejects(
        complete(f, { firstName: 'Committed' }, service({ profile: observed })),
        { errorCode: 'AUTHENTICATION_UNAVAILABLE' },
      );
    else
      assert.equal(
        (await complete(f, { firstName: 'Committed' }, service({ profile: observed }))).scope,
        'full',
      );
    mock.mock.restore();
    hmacMock.mock.restore();
    assert.equal(writes, 1);
    assert.equal(successorMacs, mode === 'once' ? 1 : 0);
    assert.equal(commits, mode === 'once' ? 2 : operationalDefaults.maxCommitAttempts);
    assert.equal((await userRow(f)).firstName, 'Committed');
    assert.equal((await row(f)).scope, 'full');
    assert.equal(await sessions().countDocuments(), 1);
    await noAlerts();
  }
});

test('post-commit majority/Access/time failures retain elevated state but never recover credentials', async (t) => {
  for (const mode of ['majority', 'suspension', 'delay']) {
    await reset();
    const f = await fixture();
    const proto = Object.getPrototypeOf(sessions()),
      find = proto.findOne;
    const mock = t.mock.method(proto, 'findOne', async function (filter, opts) {
      if (this.collectionName === 'sessions' && opts?.readConcern?.level === 'majority') {
        if (mode === 'majority')
          throw new mongoose.mongo.MongoServerError({ code: 91, errmsg: 'synthetic read failure' });
        if (mode === 'suspension')
          await users().updateOne({ _id: f.user._id }, { $set: { status: 'suspended' } });
      }
      return find.call(this, filter, opts);
    });
    let ticks = 0;
    const configured =
      mode === 'delay'
        ? service({ testMonotonicClock: () => (++ticks === 1 ? 0 : 31000) })
        : service();
    await assert.rejects(
      complete(f, { firstName: 'Persisted' }, configured),
      mode === 'suspension' ? { errorCode: 'ACCOUNT_INACTIVE' } : undefined,
    );
    mock.mock.restore();
    assert.equal((await row(f)).scope, 'full');
    assert.equal((await userRow(f)).firstName, 'Persisted');
    assert.equal(await sessions().countDocuments(), 1);
    await noAlerts();
  }
});

test('hard-20 remains unchanged, another expired Session stays expired, and resume creates no duplicate User', async () => {
  await reset();
  const first = await fixture();
  const second = await fixture(first.user);
  for (let index = 2; index < 20; index++) await fixture(first.user);
  const unchanged = await row(second);
  await complete(first);
  assert.equal(await sessions().countDocuments(), 20);
  assert.deepEqual(await row(second), unchanged);
  await assert.rejects(creation.create({ userId: first.user._id.toHexString() }), {
    errorCode: 'SESSION_LIMIT_REACHED',
  });
  clock += 86400000;
  second.accessToken = tokens.issue({
    userId: first.user._id.toHexString(),
    sessionId: second.id.toHexString(),
    purpose: 'onboarding',
    credentialVersion: 1,
    now: new Date(clock),
    deadline: new Date(clock + 900000),
  }).accessToken;
  await assert.rejects(complete(second, {}), { errorCode: 'SESSION_EXPIRED' });
  const resumed = await fixture(first.user);
  assert.equal((await row(resumed)).scope, 'full');
  assert.equal(await users().countDocuments(), 1);
  assert.equal((await userRow(first)).firstName, 'Synthetic');
});

test('completion and refresh share existing IP/Session admission debt with no policy overrides or email readiness', async () => {
  await reset();
  const f = await fixture();
  await refresher().refresh(f.refreshToken, '192.0.2.42');
  await assert.rejects(complete(f), { errorCode: 'REFRESH_CONFLICT' });
  await assert.rejects(complete(f), { errorCode: 'RATE_LIMIT_EXCEEDED' });
  assert.equal((await userRow(f)).onboardingCompletedAt, null);
  await reset();
  const independent = await fixture();
  await db().collection(deliveriesCollection).drop();
  await db().collection(securityEventsCollection).drop();
  assert.equal((await complete(independent)).scope, 'full');
  await ensureEmailIndexes(mongoose.connection);
  await noAlerts();
});

test('numeric exhaustion, malformed history and invalid profile extensions fail closed with no partial profile', async () => {
  for (const corruption of [{ admin: 'true' }, { status: 'unknown' }]) {
    await reset();
    const current = await fixture();
    await users().updateOne({ _id: current.user._id }, { $set: corruption });
    const before = await userRow(current);
    await assert.rejects(complete(current), { errorCode: 'AUTHENTICATION_UNAVAILABLE' });
    assert.deepEqual(await userRow(current), before); // Storage uncertainty rolls back the fence too.
    assert.equal((await row(current)).scope, 'onboarding');
  }
  for (const change of [
    { credentialVersion: 0xffffffff },
    { mutationVersion: Number.MAX_SAFE_INTEGER - 1 },
    {
      recentConsumptions: [
        { generation: 0, tokenDigest: Buffer.alloc(32), consumedAt: new Date(epoch) },
      ],
    },
  ]) {
    await reset();
    const f = await fixture();
    if (change.credentialVersion) {
      const prepared = prepareRefresh(
        f.id.toHexString(),
        change.credentialVersion,
        0,
        settings.refreshKeys,
        deploymentAudience('test', settings.access.audience),
      );
      f.refreshToken = `${prepared.body}.${crypto
        .createHmac('sha256', settings.refreshKeys.keys[0].secret)
        .update(
          refreshMacInput(prepared.body, deploymentAudience('test', settings.access.audience)),
        )
        .digest('base64url')}`;
      f.accessToken = tokens.issue({
        userId: f.user._id.toHexString(),
        sessionId: f.id.toHexString(),
        purpose: 'onboarding',
        credentialVersion: change.credentialVersion,
        now: new Date(clock),
        deadline: new Date(clock + 900000),
      }).accessToken;
      change.currentTokenDigest = prepared.digest;
    }
    await sessions().updateOne({ _id: f.id }, { $set: change });
    await assert.rejects(complete(f), { errorCode: 'AUTHENTICATION_UNAVAILABLE' });
    assert.equal((await userRow(f)).onboardingCompletedAt, null);
  }
  await reset();
  const f = await fixture();
  await users().updateOne({ _id: f.user._id }, { $set: { privacy: { profile: 'everyone' } } });
  await assert.rejects(complete(f), { errorCode: 'AUTHENTICATION_UNAVAILABLE' });
  assert.equal((await userRow(f)).firstName, undefined);
  await users().updateOne(
    { _id: f.user._id },
    {
      $set: {
        privacy: profilePrivacyDefaults,
        firstName: 'Already saved',
        onboardingCompletedAt: new Date(clock),
        avatarUrl: 'invalid-persisted-url',
      },
    },
  );
  await assert.rejects(complete(f, { firstName: 'Must not repair' }), {
    errorCode: 'AUTHENTICATION_UNAVAILABLE',
  });
  assert.equal((await userRow(f)).firstName, 'Already saved');
  assert.equal((await row(f)).scope, 'onboarding');
});

const browser = {
  origin: settings.browser.origins[0],
  'x-unicon-client': 'web',
  'content-type': 'application/json',
};
const cookie = (refresh) => `unicon-refresh-dev=${refresh}`;
test('real mounted completion has OpenAPI parity, returns extended P6 GET self and subsequent full refresh/logout', async () => {
  await reset(Date.now());
  const f = await fixture();
  const app = createApplication(applicationSettings({ JWT_SECRET: jwtSecret }));
  const before = await dispatch(app, {
    method: 'GET',
    url: '/api/users/me',
    headers: { authorization: `Bearer ${f.accessToken}` },
  });
  assertResponse('get', '/api/users/me', before);
  assert.deepEqual(before.body.data.privacy, profilePrivacyDefaults);
  const response = await dispatch(app, {
    method: 'POST',
    url: '/api/users/me/complete-onboarding',
    headers: {
      ...browser,
      authorization: `Bearer ${f.accessToken}`,
      cookie: cookie(f.refreshToken),
    },
    body: JSON.stringify({ firstName: 'Mounted' }),
  });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assertResponse('post', '/api/users/me/complete-onboarding', response);
  const installed = String(response.headers['set-cookie']);
  assert.match(installed, /HttpOnly/);
  assert.match(installed, /SameSite=Strict/);
  assert.doesNotMatch(installed, /Domain=/);
  const refresh = installed.match(/^unicon-refresh-dev=([^;]+)/)[1];
  const self = await dispatch(app, {
    method: 'GET',
    url: '/api/users/me',
    headers: { authorization: `Bearer ${response.body.data.accessToken}` },
  });
  assertResponse('get', '/api/users/me', self);
  assert.equal(self.body.data.firstName, 'Mounted');
  assert.deepEqual(self.body.data.privacy, profilePrivacyDefaults);
  const rotated = await dispatch(app, {
    method: 'POST',
    url: '/api/auth/refresh',
    headers: { ...browser, cookie: cookie(refresh) },
  });
  assert.equal(rotated.status, 200, JSON.stringify(rotated.body));
  assert.equal(rotated.body.data.scope, 'full');
  const newest = String(rotated.headers['set-cookie']).match(/^unicon-refresh-dev=([^;]+)/)[1];
  const logout = await dispatch(app, {
    method: 'POST',
    url: '/api/auth/logout',
    headers: { ...browser, cookie: cookie(newest) },
  });
  assert.equal(logout.status, 204);
  assert.ok((await row(f)).revokedAt);
  await noAlerts();
});

test('mounted HTTP errors and ambiguous committed completion never mutate cookies or return credentials', async (t) => {
  await reset(Date.now());
  const f = await fixture();
  const app = createApplication(applicationSettings({ JWT_SECRET: jwtSecret }));
  const headers = {
    ...browser,
    authorization: `Bearer ${f.accessToken}`,
    cookie: cookie(f.refreshToken),
  };
  for (const [override, body, status] of [
    [{ authorization: undefined }, '{}', 401],
    [{ cookie: undefined }, '{}', 401],
    [{ cookie: `${cookie(f.refreshToken)}; ${cookie(f.refreshToken)}` }, '{}', 401],
    [{ origin: 'https://untrusted.invalid' }, '{}', 403],
    [{}, '{"admin":true}', 400],
    [{}, '{}', 400],
  ]) {
    const response = await dispatch(app, {
      method: 'POST',
      url: '/api/users/me/complete-onboarding',
      headers: Object.fromEntries(
        Object.entries({ ...headers, ...override }).filter(([, value]) => value !== undefined),
      ),
      body,
    });
    assert.equal(response.status, status, JSON.stringify(response.body));
    assertResponse('post', '/api/users/me/complete-onboarding', response);
    assert.equal(response.headers['set-cookie'], undefined);
  }
  const start = mongoose.connection.startSession.bind(mongoose.connection);
  const mock = t.mock.method(mongoose.connection, 'startSession', async (...args) => {
    const session = await start(...args),
      commit = session.commitTransaction.bind(session);
    session.commitTransaction = async () => {
      await commit();
      const current = await row(f);
      if (current?.scope === 'full') throw unknownCommit();
    };
    return session;
  });
  const reply = await dispatch(app, {
    method: 'POST',
    url: '/api/users/me/complete-onboarding',
    headers,
    body: '{"firstName":"Persisted"}',
  });
  mock.mock.restore();
  assert.equal(reply.status, 503, JSON.stringify(reply.body));
  assertResponse('post', '/api/users/me/complete-onboarding', reply);
  assert.equal(reply.headers['set-cookie'], undefined);
  assert.equal(reply.body.data, undefined);
  assert.equal((await row(f)).scope, 'full');
});

test('first completion clears only explicitly nullable lastName and preserves valid optional extensions/preferences', async () => {
  await reset();
  const f = await fixture();
  const preferences = {
    ...profilePrivacyDefaults,
    fields: { ...profilePrivacyDefaults.fields, bio: 'friends' },
  };
  await users().updateOne(
    { _id: f.user._id },
    { $set: { lastName: 'Optional', bio: '$literal stays text', privacy: preferences } },
  );
  await complete(f, { firstName: 'Minimal', lastName: null });
  const saved = await userRow(f);
  assert.equal(saved.lastName, undefined);
  assert.equal(saved.bio, '$literal stays text');
  assert.deepEqual(saved.privacy, preferences);
  assert.equal(saved.firstName, 'Minimal');
  assert.deepEqual(saved.lifestyle, {
    homeCountry: null,
    city: null,
    housing: null,
    languages: null,
  });
});
