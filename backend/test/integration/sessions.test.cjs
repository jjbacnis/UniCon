/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves fenced Session creation/revocation and confirmed-commit outcomes in an owned replica set.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { authenticationEnvironment } = require('../support/authentication-config.cjs');
const { parseAuthenticationSettings } = require('../../dist/config/authentication');
const { createRateLimitService } = require('../../dist/shared/rate-limit/rate-limit.service');
const { ensureRateLimitIndexes } = require('../../dist/shared/rate-limit/rate-limit.model');
const {
  ensureSessionIndexes,
  sessionsCollectionName,
  sessionRecordSchema,
} = require('../../dist/modules/sessions/sessions.model');
const { createSessionService } = require('../../dist/modules/sessions/sessions.service');
const {
  prepareInitialRefresh,
  deploymentAudience,
  refreshMacInput,
} = require('../../dist/modules/sessions/sessions.refresh-state');
const { resolveSessionRules } = require('../../dist/modules/sessions/sessions.policy');
const { lockUserForSessionMutation } = require('../../dist/modules/users/users.session-fence');
const User = require('../../dist/modules/users/users.model');
const context = useTestDatabase();
const epoch = Date.parse('2035-01-01T00:00:00.000Z');
const settings = parseAuthenticationSettings(
  authenticationEnvironment(),
  'test',
  'synthetic-session-application-key-xxxxxxxxxxxxxxxx',
);
let clock = epoch;
const db = () => mongoose.connection.db;
const users = () => db().collection('users');
const sessions = () => db().collection(sessionsCollectionName, { promoteBuffers: true });
const rate = createRateLimitService({
  connection: mongoose.connection,
  environment: 'test',
  pseudonymKey: settings.rateLimitKey,
  testClock: () => new Date(clock),
});
const fixture = (overrides = {}) =>
  createSessionService({
    connection: mongoose.connection,
    environment: 'test',
    settings,
    transactions: rate,
    testClock: () => new Date(clock),
    ...overrides,
  });
const input = (user) => ({
  userId: user._id.toHexString(),
  browser: 'Synthetic Browser',
  os: 'Synthetic OS',
});
// Native synthetic P5 facts exercise the future contract, not a production User creation/password bypass.
const userFacts = (complete = true) => ({
  _id: new mongoose.Types.ObjectId(),
  email: `${new mongoose.Types.ObjectId()}@college.invalid`,
  status: 'active',
  admin: false,
  emailVerifiedAt: new Date(clock - 1000),
  institutionId: new mongoose.Types.ObjectId(),
  onboardingCompletedAt: complete ? new Date(clock - 500) : null,
});
async function reset() {
  clock = epoch;
  await users().deleteMany({});
  await sessions().deleteMany({});
  await db().collection('_session_business_probe').deleteMany({});
}
async function existing(complete = true) {
  const user = userFacts(complete);
  await users().insertOne(user);
  return user;
}
async function seed(user, count) {
  // Committed unsigned Session fixtures also consume slots; absence of a returned token is no eviction shortcut.
  for (let i = 0; i < count; i++) {
    const id = new mongoose.Types.ObjectId();
    const refresh = prepareInitialRefresh(
      id.toHexString(),
      settings.refreshKeys,
      deploymentAudience('test', settings.access.audience),
    );
    await sessions().insertOne(
      sessionRecordSchema.parse({
        _id: id,
        userId: user._id,
        ...resolveSessionRules(user, new Date(clock), false, settings.policies.sessions),
        name: null,
        browser: 'Synthetic Browser',
        os: 'Synthetic OS',
        createdAt: new Date(clock),
        lastActiveAt: new Date(clock),
        lastRefreshedAt: null,
        lastRotatedAt: null,
        revokedAt: null,
        revocationReason: null,
        credentialVersion: 1,
        currentGeneration: 0,
        currentTokenDigest: refresh.digest,
        currentRefreshKeyId: refresh.keyId,
        recentConsumptions: [],
        mutationVersion: 1,
      }),
    );
  }
}
async function fencedMutation(user, work) {
  return rate.withTransaction(async (session) => {
    await lockUserForSessionMutation({
      connection: mongoose.connection,
      session,
      userId: user._id,
      environment: 'test',
      testTime: new Date(clock),
    });
    return work(session);
  });
}
const active = (user) =>
  sessions().countDocuments({
    userId: user._id,
    revokedAt: null,
    idleExpiresAt: { $gt: new Date(clock) },
  });
function transient(label) {
  const error = new mongoose.mongo.MongoServerError({
    code: 91,
    errmsg: 'synthetic retry category',
  });
  error.addErrorLabel(label);
  return error;
}
before(
  async () => {
    await context.ready;
    await User.createCollection();
    await User.createIndexes();
    await ensureRateLimitIndexes(mongoose.connection);
    await ensureSessionIndexes(mongoose.connection);
    const indexes = await sessions().listIndexes().toArray();
    assert.ok(indexes.some((entry) => entry.name === 'session_user_active'));
    assert.equal(
      indexes.some((entry) => entry.expireAfterSeconds !== undefined),
      false,
    );
    assert.equal(
      (await users().listIndexes().toArray()).find((entry) => entry.key.email === 1).unique,
      true,
    );
    await db().createCollection('_session_business_probe');
  },
  { timeout: 20000 },
);

test('existing full/incomplete accounts get correct lifetimes, current commitment and subsequent-sign-in cooldown', async () => {
  await reset();
  const service = fixture();
  for (const complete of [true, false]) {
    const user = await existing(complete);
    const created = await service.create(input(user));
    assert.equal(created.scope, complete ? 'full' : 'onboarding');
    assert.equal(created.isNewAccount, false);
    assert.equal(created.idleExpiresAt - created.createdAt, (complete ? 30 : 1) * 86400000);
    assert.equal(created.managementAllowedAt - created.createdAt, 86400000);
    const row = await sessions().findOne({ _id: new mongoose.Types.ObjectId(created.id) });
    assert.equal(sessionRecordSchema.safeParse(row).success, true);
    assert.equal(row.credentialVersion, 1);
    assert.equal(row.currentGeneration, 0);
    assert.deepEqual(row.recentConsumptions, []);
    assert.equal(row.lastRefreshedAt, null);
    assert.equal(row.lastRotatedAt, null);
    assert.equal(row.name, null);
    const fields = created.refreshToken.split('.'),
      body = fields.slice(0, 6).join('.');
    assert.equal(fields.length, 7);
    const audience = deploymentAudience('test', settings.access.audience);
    const key = settings.refreshKeys.keys.find((key) => key.id === fields[1]);
    assert.equal(
      fields[6],
      crypto
        .createHmac('sha256', key.secret)
        .update(refreshMacInput(body, audience))
        .digest('base64url'),
    );
    assert.deepEqual(
      row.currentTokenDigest,
      crypto
        .createHash('sha256')
        .update(`UniCon/refresh-commitment/r1\0${audience}\0${body}`)
        .digest(),
    );
    assert.doesNotMatch(
      JSON.stringify(row),
      /"refreshToken"|"randomSecret"|"hashed_password"|"body"/,
    );
    assert.ok(!JSON.stringify(row).includes(fields[5]));
    assert.equal((await users().findOne({ _id: user._id })).sessionMutationVersion, 1);
  }
});

test('first registration is proven by same-snapshot absence and caller-owned insertion, never a public flag', async () => {
  await reset();
  const service = fixture(),
    user = userFacts(false);
  const result = await service.withCreation(async (context) => {
    const facts = await context.create(input(user), (session) =>
      users()
        .insertOne(user, { session })
        .then(() => undefined),
    );
    assert.equal('refreshToken' in facts, false);
    assert.equal(facts.isNewAccount, true);
    facts.id = 'caller cannot replace committed signing identity';
    facts.createdAt.setTime(0);
    return 'synthetic registration mutation';
  });
  assert.equal(result.created.isNewAccount, true);
  assert.equal(result.created.scope, 'onboarding');
  assert.equal(result.created.createdAt.getTime(), epoch);
  assert.equal(result.created.managementAllowedAt.getTime(), epoch);
  assert.match(result.created.id, /^[a-f0-9]{24}$/);
  let provisionCalls = 0;
  await assert.rejects(
    service.withCreation((context) =>
      context.create(input(user), async () => {
        provisionCalls++;
      }),
    ),
    (error) => error.errorCode === 'INTERNAL_ERROR',
  );
  assert.equal(provisionCalls, 0);
  assert.equal(await sessions().countDocuments(), 1);
  await assert.rejects(
    service.create({ ...input(user), isFirst: true }),
    (error) => error.errorCode === 'VALIDATION_ERROR',
  );
});

test('nineteen-to-twenty concurrent creation has exactly one winner and never evicts a Session', async () => {
  await reset();
  const user = await existing();
  await seed(user, 19);
  const before = (await sessions().find().toArray()).map((row) => row._id.toHexString());
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, () => fixture().create(input(user))),
  );
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(
    results.filter(
      (result) =>
        result.status === 'rejected' && result.reason.errorCode === 'SESSION_LIMIT_REACHED',
    ).length,
    9,
  );
  assert.equal(await active(user), 20);
  assert.equal(await sessions().countDocuments(), 20);
  assert.equal(
    await sessions().countDocuments({
      _id: { $in: before.map((id) => new mongoose.Types.ObjectId(id)) },
      revokedAt: null,
    }),
    19,
  );
  assert.equal((await users().findOne({ _id: user._id })).sessionMutationVersion, 1);
});

test('twenty active Sessions reject concurrent new entries; expired/revoked slots free capacity without TTL', async () => {
  await reset();
  const user = await existing();
  await seed(user, 20);
  const results = await Promise.allSettled(
    Array.from({ length: 5 }, () => fixture().create(input(user))),
  );
  assert.ok(
    results.every(
      (result) =>
        result.status === 'rejected' && result.reason.errorCode === 'SESSION_LIMIT_REACHED',
    ),
  );
  assert.equal(await active(user), 20);
  const rows = await sessions().find().limit(2).toArray();
  // Synthetic expiry/revocation fixtures, not a production revocation API.
  await sessions().updateOne({ _id: rows[0]._id }, { $set: { idleExpiresAt: new Date(clock) } });
  await sessions().updateOne(
    { _id: rows[1]._id },
    { $set: { revokedAt: new Date(clock), revocationReason: 'synthetic test' } },
  );
  await fixture().create(input(user));
  await fixture().create(input(user));
  assert.equal(await active(user), 20);
  assert.equal(await sessions().countDocuments(), 22);
});

test('zero remaining active Sessions does not restore first-registration management privileges', async () => {
  await reset();
  const user = await existing();
  await seed(user, 2);
  clock += 30 * 86400000;
  assert.equal(await active(user), 0);
  const created = await fixture().create(input(user));
  assert.equal(created.isNewAccount, false);
  assert.equal(created.managementAllowedAt - created.createdAt, 86400000);
  assert.equal(await sessions().countDocuments(), 3);
});

test('fenced revoke/create and suspension/create races preserve membership and account eligibility ordering', async () => {
  await reset();
  const user = await existing();
  await seed(user, 20);
  const target = await sessions().findOne();
  const results = await Promise.allSettled([
    fixture().create(input(user)),
    fencedMutation(user, (session) =>
      sessions().updateOne(
        { _id: target._id, userId: user._id },
        {
          $set: { revokedAt: new Date(clock), revocationReason: 'synthetic test' },
          $inc: { mutationVersion: 1 },
        },
        { session },
      ),
    ),
  ]);
  assert.equal(results[1].status, 'fulfilled');
  assert.ok([19, 20].includes(await active(user)));
  assert.ok((await sessions().findOne({ _id: target._id })).revokedAt);
  await reset();
  const suspended = await existing();
  const race = await Promise.allSettled([
    fixture().create(input(suspended)),
    fencedMutation(suspended, (session) =>
      users().updateOne({ _id: suspended._id }, { $set: { status: 'suspended' } }, { session }),
    ),
  ]);
  assert.equal(race[1].status, 'fulfilled');
  assert.ok(race[0].status === 'fulfilled' || race[0].reason.errorCode === 'ACCOUNT_INACTIVE');
  await assert.rejects(
    fixture().create(input(suspended)),
    (error) => error.errorCode === 'ACCOUNT_INACTIVE',
  );
});

test('business failure rolls back User fence, Session, initial commitment and caller-owned registration writes; no MAC emitted', async (context) => {
  await reset();
  const user = await existing();
  let macs = 0;
  const nativeHmac = crypto.createHmac;
  const mock = context.mock.method(crypto, 'createHmac', (...args) => {
    macs++;
    return nativeHmac(...args);
  });
  try {
    await assert.rejects(
      fixture().withCreation(async (operation) => {
        await operation.create(input(user));
        await db()
          .collection('_session_business_probe')
          .insertOne({ synthetic: true }, { session: operation.session });
        throw new Error('synthetic business failure');
      }),
    );
    assert.equal(await sessions().countDocuments(), 0);
    assert.equal(await db().collection('_session_business_probe').countDocuments(), 0);
    assert.equal((await users().findOne({ _id: user._id })).sessionMutationVersion, undefined);
    const fresh = userFacts(false);
    await assert.rejects(
      fixture().withCreation(async (operation) => {
        await operation.create(input(fresh), (session) =>
          users()
            .insertOne(fresh, { session })
            .then(() => undefined),
        );
        throw new Error('rollback registration');
      }),
    );
    assert.equal(await users().countDocuments({ _id: fresh._id }), 0);
    assert.equal(macs, 0);
  } finally {
    mock.mock.restore();
  }
});

test('known transient abort regenerates the candidate and signs only the confirmed winner', async (context) => {
  await reset();
  const user = await existing();
  let callbacks = 0,
    macs = 0,
    losingId;
  const nativeHmac = crypto.createHmac;
  const mock = context.mock.method(crypto, 'createHmac', (...args) => {
    macs++;
    return nativeHmac(...args);
  });
  try {
    const result = await fixture().withCreation(async (operation) => {
      const created = await operation.create(input(user));
      callbacks++;
      if (callbacks === 1) {
        losingId = created.id;
        throw transient('TransientTransactionError');
      }
      return created.id;
    });
    assert.equal(callbacks, 2);
    assert.equal(macs, 1);
    assert.notEqual(result.created.id, losingId);
    assert.equal(await sessions().countDocuments(), 1);
    assert.equal(
      await sessions().countDocuments({ _id: new mongoose.Types.ObjectId(losingId) }),
      0,
    );
  } finally {
    mock.mock.restore();
  }
});

test('unknown commit retries only commit; unresolved result leaves no signed credential or recovery API', async (context) => {
  const originalStart = mongoose.connection.startSession.bind(mongoose.connection);
  for (const unresolved of [false, true]) {
    await reset();
    const user = await existing();
    let commits = 0,
      macs = 0,
      confirmed = false;
    const nativeHmac = crypto.createHmac;
    const hmacMock = context.mock.method(crypto, 'createHmac', (...args) => {
      assert.equal(confirmed, true);
      macs++;
      return nativeHmac(...args);
    });
    const startMock = context.mock.method(mongoose.connection, 'startSession', async (...args) => {
      const session = await originalStart(...args),
        nativeCommit = session.commitTransaction.bind(session);
      session.commitTransaction = async () => {
        await nativeCommit();
        commits++;
        if (unresolved || commits === 1) throw transient('UnknownTransactionCommitResult');
        confirmed = true;
      };
      return session;
    });
    try {
      const service = fixture();
      if (unresolved)
        await assert.rejects(
          service.create(input(user)),
          (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
        );
      else assert.ok((await service.create(input(user))).refreshToken);
      assert.equal(macs, unresolved ? 0 : 1);
      assert.ok(commits >= 2);
      assert.equal(await sessions().countDocuments(), 1);
      assert.equal(service.finalize, undefined);
    } finally {
      startMock.mock.restore();
      hmacMock.mock.restore();
    }
  }
});

test('post-commit signing deadline failure strands a slot without automatic revocation, eviction or recovery', async () => {
  await reset();
  const user = await existing();
  let monotonic = 0;
  const service = fixture({ testMonotonicClock: () => monotonic });
  await assert.rejects(
    service.withCreation(async (operation) => {
      await operation.create(input(user));
      monotonic = 30001;
    }),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
  assert.equal(await active(user), 1);
  assert.equal((await sessions().findOne()).revokedAt, null);
  assert.equal(service.finalize, undefined);
});

test('missing/corrupt/legacy/inactive facts reject safely; a swallowed creation error cannot commit partial registration', async () => {
  await reset();
  const service = fixture();
  for (const patch of [
    { status: 'deleted' },
    { status: 'suspended' },
    { onboardingCompletedAt: undefined },
    { emailVerifiedAt: undefined },
    { sessionMutationVersion: Number.MAX_SAFE_INTEGER },
    { sessionMutationVersion: -1 },
    { admin: 'true' },
  ]) {
    const user = { ...userFacts(), ...patch };
    for (const [key, value] of Object.entries(patch)) if (value === undefined) delete user[key];
    await users().insertOne(user);
    await assert.rejects(service.create(input(user)));
    assert.equal(await sessions().countDocuments(), 0);
  }
  const fresh = { ...userFacts(false), emailVerifiedAt: undefined };
  await assert.rejects(
    service.withCreation(async (operation) => {
      try {
        await operation.create(input(fresh), (session) =>
          users()
            .insertOne(fresh, { session })
            .then(() => undefined),
        );
      } catch {
        return 'caller attempted to swallow failure';
      }
    }),
  );
  assert.equal(await users().countDocuments({ _id: fresh._id }), 0);
});

test('production eligibility time is MongoDB-derived and Session readiness rejects unsafe TTL infrastructure', async () => {
  await reset();
  const user = { ...userFacts(), emailVerifiedAt: new Date(0), onboardingCompletedAt: new Date(1) };
  await users().insertOne(user);
  const beforeTime = (await db().command({ hello: 1 })).localTime;
  const created = await fixture({ testClock: undefined }).create(input(user));
  const afterTime = (await db().command({ hello: 1 })).localTime;
  assert.ok(created.createdAt >= beforeTime && created.createdAt <= afterTime);
  await sessions().createIndex(
    { idleExpiresAt: 1 },
    { name: 'synthetic_unsafe_ttl', expireAfterSeconds: 0 },
  );
  try {
    await assert.rejects(
      fixture().ready(),
      (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
    );
  } finally {
    await sessions().dropIndex('synthetic_unsafe_ttl');
  }
});

test('post-commit key unavailability emits no MAC and retains the counted Session without an alternate signer', async (context) => {
  await reset();
  const user = await existing();
  const mutableRing = {
    activeKeyId: settings.refreshKeys.activeKeyId,
    keys: settings.refreshKeys.keys,
  };
  const service = fixture({ settings: { ...settings, refreshKeys: mutableRing } });
  let macs = 0;
  const nativeHmac = crypto.createHmac;
  const mock = context.mock.method(crypto, 'createHmac', (...args) => {
    macs++;
    return nativeHmac(...args);
  });
  try {
    await assert.rejects(
      service.withCreation(async (operation) => {
        await operation.create(input(user));
        mutableRing.activeKeyId = 'missing-after-commit';
      }),
      (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
    );
    assert.equal(macs, 0);
    assert.equal(await active(user), 1);
    assert.equal(
      (await sessions().findOne()).currentRefreshKeyId,
      settings.refreshKeys.activeKeyId,
    );
    assert.equal(service.finalize, undefined);
  } finally {
    mock.mock.restore();
  }
});

test('one Session per transaction context; a second creation aborts the whole operation, while no-creation outcomes may commit', async () => {
  await reset();
  const user = await existing(),
    service = fixture();
  await assert.rejects(
    service.withCreation(async (operation) => {
      await operation.create(input(user));
      await operation.create(input(user));
    }),
    (error) => error.errorCode === 'INTERNAL_ERROR',
  );
  assert.equal(await sessions().countDocuments(), 0);
  assert.equal((await users().findOne({ _id: user._id })).sessionMutationVersion, undefined);
  const outcome = await service.withCreation(async (operation) => {
    await db()
      .collection('_session_business_probe')
      .insertOne({ synthetic: 'committed rejection outcome' }, { session: operation.session });
    return { kind: 'rejected' };
  });
  assert.equal(outcome.created, undefined);
  assert.deepEqual(outcome.value, { kind: 'rejected' });
  assert.equal(await db().collection('_session_business_probe').countDocuments(), 1);
});

test('concurrent registration candidates cannot obtain two first-registration Sessions for one User ID', async () => {
  await reset();
  const user = userFacts(false);
  const results = await Promise.allSettled(
    Array.from({ length: 3 }, () =>
      fixture().withCreation((operation) =>
        operation.create(input(user), (session) =>
          users()
            .insertOne(user, { session })
            .then(() => undefined),
        ),
      ),
    ),
  );
  const successes = results.filter((result) => result.status === 'fulfilled');
  assert.equal(successes.length, 1);
  assert.equal(successes[0].value.created.isNewAccount, true);
  assert.equal(await users().countDocuments(), 1);
  assert.equal(await sessions().countDocuments(), 1);
});

const { revokeSessionInTransaction } = require('../../dist/modules/sessions/session-revocation');
const { securityEventsCollection } = require('../../dist/shared/email/email-delivery.model');
const revokeOptions = (user, id, session, overrides = {}) => ({
  connection: mongoose.connection,
  session,
  userId: user._id,
  sessionId: new mongoose.Types.ObjectId(id),
  reason: 'userRevoked',
  environment: 'test',
  observedAt: new Date(clock),
  testClock: () => new Date(clock),
  ...overrides,
});
test('common revocation changes only three fields for full/onboarding and retained historical onboarding deadlines', async () => {
  for (const kind of ['full', 'onboarding', 'historical']) {
    await reset();
    const user = await existing(kind !== 'onboarding');
    const created = await fixture().create(input(user));
    const id = new mongoose.Types.ObjectId(created.id);
    if (kind === 'historical') {
      await sessions().updateOne(
        { _id: id },
        { $set: { onboardingExpiresAt: new Date(epoch + 86400000) } },
      );
      clock += 2 * 86400000;
    } else clock += 1000;
    const before = await sessions().findOne({ _id: id });
    const result = await fencedMutation(user, (session) =>
      revokeSessionInTransaction(revokeOptions(user, created.id, session)),
    );
    const after = await sessions().findOne({ _id: id });
    assert.equal(result.kind, 'revoked');
    assert.equal(after.revokedAt.getTime(), clock);
    assert.equal(after.revocationReason, 'userRevoked');
    assert.equal(after.mutationVersion, before.mutationVersion + 1);
    for (const key of ['revokedAt', 'revocationReason', 'mutationVersion']) {
      delete before[key];
      delete after[key];
    }
    assert.deepEqual(after, before);
    assert.equal(await db().collection(securityEventsCollection).countDocuments(), 0);
    assert.equal(await sessions().countDocuments(), 1);
  }
});
test('repeat revocation preserves first history; expired targets are unchanged and unknown/foreign are identical', async () => {
  await reset();
  const user = await existing(),
    other = await existing();
  const created = await fixture().create(input(user)),
    foreign = await fixture().create(input(other));
  const id = new mongoose.Types.ObjectId(created.id);
  await fencedMutation(user, (session) =>
    revokeSessionInTransaction(revokeOptions(user, id, session, { reason: 'logout' })),
  );
  const first = await sessions().findOne({ _id: id });
  clock += 1000;
  const result = await fencedMutation(user, (session) =>
    revokeSessionInTransaction(revokeOptions(user, id, session)),
  );
  assert.equal(result.kind, 'alreadyRevoked');
  assert.equal(result.revokedAt.getTime(), first.revokedAt.getTime());
  assert.deepEqual(await sessions().findOne({ _id: id }), first);
  const absent = await fencedMutation(user, (session) =>
    revokeSessionInTransaction(revokeOptions(user, new mongoose.Types.ObjectId(), session)),
  );
  const foreignResult = await fencedMutation(user, (session) =>
    revokeSessionInTransaction(revokeOptions(user, foreign.id, session)),
  );
  assert.deepEqual(absent, { kind: 'notFound' });
  assert.deepEqual(foreignResult, absent);
  assert.equal(
    (await sessions().findOne({ _id: new mongoose.Types.ObjectId(foreign.id) })).revokedAt,
    null,
  );
  const expires = await fixture().create(input(user));
  const before = await sessions().findOne({ _id: new mongoose.Types.ObjectId(expires.id) });
  clock = before.idleExpiresAt.getTime();
  assert.deepEqual(
    await fencedMutation(user, (session) =>
      revokeSessionInTransaction(revokeOptions(user, expires.id, session)),
    ),
    { kind: 'expired' },
  );
  assert.deepEqual(await sessions().findOne({ _id: before._id }), before);
});
test('concurrent fenced primitive revocations choose one first reason/date/version increment', async () => {
  await reset();
  const user = await existing();
  const created = await fixture().create(input(user));
  const outcomes = await Promise.all(
    ['logout', 'userRevoked'].map((reason) =>
      fencedMutation(user, async (session) => ({
        reason,
        outcome: await revokeSessionInTransaction(
          revokeOptions(user, created.id, session, { reason }),
        ),
      })),
    ),
  );
  const winner = outcomes.find((result) => result.outcome.kind === 'revoked');
  assert.equal(outcomes.filter((result) => result.outcome.kind === 'revoked').length, 1);
  assert.equal(outcomes.filter((result) => result.outcome.kind === 'alreadyRevoked').length, 1);
  const row = await sessions().findOne({ _id: new mongoose.Types.ObjectId(created.id) });
  assert.equal(row.revocationReason, winner.reason);
  assert.equal(row.mutationVersion, 2);
});
test('subsequent business failure rolls back common revocation, User fence and caller writes together', async () => {
  await reset();
  const user = await existing();
  const created = await fixture().create(input(user));
  const before = await sessions().findOne({ _id: new mongoose.Types.ObjectId(created.id) });
  const fence = (await users().findOne({ _id: user._id })).sessionMutationVersion;
  await assert.rejects(
    fencedMutation(user, async (session) => {
      assert.equal(
        (await revokeSessionInTransaction(revokeOptions(user, created.id, session))).kind,
        'revoked',
      );
      await db().collection('_session_business_probe').insertOne({ synthetic: true }, { session });
      throw new Error('synthetic subsequent business rollback');
    }),
  );
  assert.deepEqual(await sessions().findOne({ _id: before._id }), before);
  assert.equal((await users().findOne({ _id: user._id })).sessionMutationVersion, fence);
  assert.equal(await db().collection('_session_business_probe').countDocuments(), 0);
});
test('unknown revocation commit retries commit only; unresolved successful commit returns failure rather than terminal success', async (context) => {
  const nativeStart = mongoose.connection.startSession.bind(mongoose.connection);
  for (const unresolved of [false, true]) {
    await reset();
    const user = await existing();
    const created = await fixture().create(input(user));
    let workCalls = 0,
      commits = 0;
    const hook = context.mock.method(mongoose.connection, 'startSession', async (...args) => {
      const session = await nativeStart(...args),
        commit = session.commitTransaction.bind(session);
      session.commitTransaction = async () => {
        await commit();
        if (unresolved || ++commits === 1) throw transient('UnknownTransactionCommitResult');
      };
      return session;
    });
    try {
      const operation = fencedMutation(user, async (session) => {
        workCalls++;
        return revokeSessionInTransaction(revokeOptions(user, created.id, session));
      });
      if (unresolved)
        await assert.rejects(
          operation,
          (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
        );
      else assert.equal((await operation).kind, 'revoked');
      assert.equal(workCalls, 1);
      const row = await sessions().findOne({ _id: new mongoose.Types.ObjectId(created.id) });
      assert.ok(row.revokedAt);
      assert.equal(row.mutationVersion, 2);
    } finally {
      hook.mock.restore();
    }
  }
});
test('expiry at the actual guarded revocation write retries to a terminal no-op without shortening onboarding lifetime', async () => {
  await reset();
  const user = await existing(false);
  const created = await fixture().create(input(user));
  const before = await sessions().findOne({ _id: new mongoose.Types.ObjectId(created.id) });
  let samples = 0;
  const result = await fencedMutation(user, (session) =>
    revokeSessionInTransaction(
      revokeOptions(user, created.id, session, {
        testClock: () => {
          if (++samples === 2) clock = before.onboardingExpiresAt.getTime();
          return new Date(clock);
        },
      }),
    ),
  );
  assert.equal(result.kind, 'expired');
  assert.ok(samples >= 3);
  assert.deepEqual(await sessions().findOne({ _id: before._id }), before);
});
test('concurrent activity/name changes survive revocation retry with no full-record overwrite', async (context) => {
  await reset();
  const user = await existing();
  const created = await fixture().create(input(user));
  const id = new mongoose.Types.ObjectId(created.id);
  clock += 1000;
  const native = mongoose.mongo.Collection.prototype.findOneAndUpdate;
  let injected = false;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'findOneAndUpdate',
    async function (...args) {
      if (!injected && this.collectionName === 'sessions' && Array.isArray(args[1])) {
        injected = true;
        await sessions().updateOne(
          { _id: id },
          { $set: { lastActiveAt: new Date(clock), name: 'Concurrent synthetic name' } },
        );
      }
      return native.apply(this, args);
    },
  );
  try {
    assert.equal(
      (
        await fencedMutation(user, (session) =>
          revokeSessionInTransaction(revokeOptions(user, id, session)),
        )
      ).kind,
      'revoked',
    );
  } finally {
    hook.mock.restore();
  }
  const row = await sessions().findOne({ _id: id });
  assert.equal(injected, true);
  assert.equal(row.name, 'Concurrent synthetic name');
  assert.equal(row.lastActiveAt.getTime(), clock);
  assert.equal(row.mutationVersion, 2);
});
test('common revocation uses real MongoDB time without any injected test clock', async () => {
  await reset();
  const probe = await existing();
  const [sample] = await users()
    .aggregate([{ $match: { _id: probe._id } }, { $project: { _id: 0, time: '$$NOW' } }])
    .toArray();
  clock = sample.time.getTime();
  const user = await existing();
  const created = await fixture().create(input(user));
  const result = await rate.withTransaction(async (session) => {
    const locked = await lockUserForSessionMutation({
      connection: mongoose.connection,
      session,
      userId: user._id,
      environment: 'test',
    });
    return revokeSessionInTransaction(
      revokeOptions(user, created.id, session, {
        observedAt: locked.observedAt,
        testClock: undefined,
      }),
    );
  });
  assert.equal(result.kind, 'revoked');
  assert.ok(result.revokedAt >= sample.time);
  assert.ok(result.revokedAt < new Date(sample.time.getTime() + 60000));
});
