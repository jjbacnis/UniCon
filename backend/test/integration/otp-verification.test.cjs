/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves atomic proof/identity/Session/event outcomes with synthetic provisioning and no email delivery infrastructure.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { syntheticOtpUser, syntheticOtpProvisioner } = require('../support/otp-identity.cjs');
const { authenticationEnvironment } = require('../support/authentication-config.cjs');
const { parseAuthenticationSettings } = require('../../dist/config/authentication');
const { createRateLimitService } = require('../../dist/shared/rate-limit/rate-limit.service');
const { createRateLimitKeys } = require('../../dist/shared/rate-limit/rate-limit.keys');
const {
  createAuthenticationRateLimitPolicies,
} = require('../../dist/shared/rate-limit/rate-limit.policies');
const {
  ensureRateLimitIndexes,
  stateCollectionName,
  quotaCollectionName,
} = require('../../dist/shared/rate-limit/rate-limit.model');
const { createOtpChallengeService } = require('../../dist/modules/auth/otp-challenge.service');
const {
  ensureOtpIndexes,
  otpCollectionName,
} = require('../../dist/modules/auth/otp-challenge.model');
const { deriveOtp } = require('../../dist/modules/auth/otp-code');
const { createOtpIdentityResolver } = require('../../dist/modules/users/users.otp-identity');
const { createSessionService } = require('../../dist/modules/sessions/sessions.service');
const { createSecurityEventIntent } = require('../../dist/modules/sessions/credential-commit');
const { ensureSessionIndexes } = require('../../dist/modules/sessions/sessions.model');
const { createSecurityEventWriter } = require('../../dist/shared/email/security-events');
const {
  ensureEmailIndexes,
  securityEventsCollection,
  deliveriesCollection,
} = require('../../dist/shared/email/email-delivery.model');
const {
  createOtpVerificationService,
} = require('../../dist/modules/auth/otp-verification.service');
const { RateLimitStorageError } = require('../../dist/shared/rate-limit/mongo-rate-limit.store');
const Institution = require('../../dist/modules/institutions/institutions.model');
const {
  createInstitution,
  findInstitutionByEmail,
} = require('../../dist/modules/institutions/institutions.service');
const User = require('../../dist/modules/users/users.model');
const context = useTestDatabase();
const jwtSecret = 'synthetic-verification-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const settings = parseAuthenticationSettings(authenticationEnvironment(), 'test', jwtSecret);
const policies = createAuthenticationRateLimitPolicies(settings.policies),
  keys = createRateLimitKeys(settings.rateLimitKey, 'test');
const epoch = Date.parse('2035-01-01T00:00:00Z'),
  email = 'owner@college.invalid',
  ip = '192.0.2.150';
let clock = epoch,
  institutionId;
const db = () => mongoose.connection.db;
const users = () => db().collection('users');
const sessions = () => db().collection('sessions');
const slots = () => db().collection(otpCollectionName);
const events = () => db().collection(securityEventsCollection);
const institution = () => db().collection('institutions').findOne({ _id: institutionId });
const limiter = (policy, kind, value) =>
  db()
    .collection(stateCollectionName)
    .findOne({ _id: keys.key(policy.id, { kind, value }) });
const code = (expected) => (error) => error.errorCode === expected;
function make(options = {}) {
  const rate = createRateLimitService({
    connection: mongoose.connection,
    environment: 'test',
    pseudonymKey: settings.rateLimitKey,
    testClock: () => new Date(clock),
  });
  const challenges = createOtpChallengeService({
    connection: mongoose.connection,
    environment: 'test',
    keys: options.otpKeys ?? settings.otpKeys,
    pseudonymKey: settings.rateLimitKey,
    policies: settings.policies,
    rateLimits: rate,
    findInstitutionByEmail,
    testClock: () => new Date(clock),
  });
  const identities = createOtpIdentityResolver({
    connection: mongoose.connection,
    environment: 'test',
    insertUser: options.insertUser ?? syntheticOtpProvisioner(mongoose.connection),
    testClock: () => new Date(clock),
  });
  const creation = createSessionService({
    connection: mongoose.connection,
    environment: 'test',
    settings,
    transactions: options.transactions ?? rate,
    authentication: { jwtSecret },
    testClock: () => new Date(clock),
    testMonotonicClock: options.testMonotonicClock,
  });
  const writer = createSecurityEventWriter({ connection: mongoose.connection, retentionDays: 30 });
  const service = createOtpVerificationService({
    rateLimits: rate,
    policies,
    challenges,
    identities: options.identities ?? identities,
    sessions: creation,
    events: options.events ?? writer,
  });
  return { rate, challenges, identities, creation, writer, service };
}
async function reset() {
  clock = epoch;
  for (const name of [
    'users',
    'sessions',
    otpCollectionName,
    securityEventsCollection,
    quotaCollectionName,
    'institutions',
  ])
    await db().collection(name).deleteMany({});
  await db()
    .collection(stateCollectionName)
    .deleteMany({ _id: { $ne: keys.binding.id } });
  institutionId = (
    await createInstitution({
      name: 'Synthetic Verification College',
      shortName: 'Verify',
      slug: 'synthetic-verification',
      emailDomains: ['college.invalid'],
      registrationEnabled: true,
    })
  )._id;
}
async function existing(values = {}) {
  const owner = {
    ...syntheticOtpUser({
      userId: new mongoose.Types.ObjectId().toHexString(),
      email,
      institutionId: institutionId.toHexString(),
      emailVerifiedAt: new Date(clock - 1000),
      status: 'active',
      admin: false,
      onboardingCompletedAt: new Date(clock - 500),
      sessionMutationVersion: 0,
    }),
    ...values,
  };
  await users().insertOne(owner);
  return owner;
}
async function challenge(fixture) {
  const dto = await fixture.challenges.request(email),
    slot = await slots().findOne({ challengeId: dto.challengeId });
  const otp = deriveOtp(
    {
      challengeId: slot.challengeId,
      email: slot.email,
      institutionId: slot.institutionId.toHexString(),
      keyId: slot.keyId,
      purpose: slot.purpose,
      createdAt: slot.createdAt,
    },
    settings.otpKeys,
  );
  return {
    dto,
    slot,
    input: { challengeId: dto.challengeId, code: otp },
    wrong: { challengeId: dto.challengeId, code: otp === '000000' ? '000001' : '000000' },
  };
}
before(
  async () => {
    await context.ready;
    await User.createCollection();
    await User.createIndexes();
    await Institution.createCollection();
    await Institution.createIndexes();
    await ensureRateLimitIndexes(mongoose.connection);
    await ensureOtpIndexes(mongoose.connection);
    await ensureSessionIndexes(mongoose.connection);
    await ensureEmailIndexes(mongoose.connection);
    // Entire suite runs without a delivery ledger; event-only writer readiness must remain independent.
    await db().collection(deliveriesCollection).drop();
  },
  { timeout: 20000 },
);

test('first registration atomically consumes proof and creates one restricted User/Session with no alert', async () => {
  await reset();
  const fixture = make(),
    proof = await challenge(fixture);
  const result = await fixture.service.verify(proof.input, ip);
  assert.equal(result.kind, 'verified');
  assert.equal(result.session.isNewAccount, true);
  assert.equal(result.session.scope, 'onboarding');
  assert.equal(Object.hasOwn(result, 'securityEventId'), false);
  assert.equal(typeof result.accessToken, 'string');
  assert.equal(result.scope, 'onboarding');
  const claims = require('jsonwebtoken').verify(result.accessToken, jwtSecret, {
    algorithms: ['HS256'],
    clockTimestamp: clock / 1000,
  });
  assert.equal(claims.sid, result.session.id);
  assert.equal(claims.purpose, 'onboarding');
  assert.equal(claims.credentialVersion, 1);
  const owner = await users().findOne({}),
    saved = await sessions().findOne({});
  assert.equal((await slots().findOne({})).state, 'CONSUMED');
  assert.equal(owner.sessionMutationVersion, 1);
  assert.equal(owner.email, email);
  assert.equal(owner.hashed_password, undefined);
  assert.equal(saved._id.toHexString(), result.session.id);
  assert.equal(saved.userId.toHexString(), owner._id.toHexString());
  assert.deepEqual(saved.managementAllowedAt, saved.createdAt);
  assert.equal(saved.idleExpiresAt - saved.createdAt, 86400000);
  assert.equal(saved.browser, 'Unknown browser');
  assert.equal(saved.os, 'Unknown OS');
  assert.equal(await events().countDocuments(), 0);
  assert.equal(await users().countDocuments(), 1);
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal(JSON.stringify(saved).includes(result.session.refreshToken), false);
});
test('existing full/incomplete login uses identical normalized Session/event metadata and authoritative Session time', async () => {
  for (const complete of [false, true]) {
    await reset();
    const owner = await existing({
      onboardingCompletedAt: complete ? new Date(clock - 500) : null,
    });
    await db()
      .collection('institutions')
      .updateOne({ _id: institutionId }, { $set: { registrationEnabled: false } });
    const base = make();
    const fixture = make({
      identities: {
        resolveInTransaction: async (...args) => {
          const result = await base.identities.resolveInTransaction(...args);
          clock += 1000;
          return result;
        },
      },
    });
    const proof = await challenge(fixture),
      result = await fixture.service.verify(proof.input, ip, { browser: ' Browser ', os: ' OS ' });
    const saved = await sessions().findOne({}),
      event = await events().findOne({});
    assert.equal(result.session.scope, complete ? 'full' : 'onboarding');
    assert.equal(result.session.isNewAccount, false);
    assert.equal(event._id, result.securityEventId);
    assert.equal(event.sessionId, result.session.id);
    assert.equal(event.userId, owner._id.toHexString());
    assert.equal(event.kind, 'newSignIn');
    assert.equal(event.category, 'Security');
    assert.equal(saved.browser, 'Browser');
    assert.equal(event.browser, saved.browser);
    assert.equal(event.os, saved.os);
    assert.deepEqual(event.occurredAt, saved.createdAt);
    assert.equal(+saved.createdAt, epoch + 1000);
    assert.equal(+saved.managementAllowedAt, +saved.createdAt + 86400000);
    assert.equal(event.emailState, 'pending');
    assert.equal((await institution()).registrationMutationVersion, 0);
    assert.equal(await events().countDocuments(), 1);
    assert.equal(await db().listCollections({ name: deliveriesCollection }).hasNext(), false);
  }
});
test('incorrect rejection commits attempts and rolling charges, including fifth lock, without User/Session/event/refresh', async () => {
  await reset();
  const fixture = make(),
    proof = await challenge(fixture);
  for (let attempt = 1; attempt <= 5; attempt++) {
    const result = await fixture.service.verify(proof.wrong, ip);
    assert.deepEqual(
      result,
      attempt < 5
        ? { kind: 'rejected', code: 'OTP_INVALID' }
        : { kind: 'rejected', code: 'OTP_CHALLENGE_LOCKED', retryAfterSeconds: 300 },
    );
    assert.equal(result.session, undefined);
    assert.equal(result.refreshToken, undefined);
    assert.equal((await slots().findOne({})).failedAttempts, attempt);
    assert.equal(
      (await limiter(policies.failedVerificationEmail, 'email', email)).arrivals.length,
      attempt,
    );
  }
  assert.equal((await slots().findOne({})).state, 'LOCKED');
  assert.equal(await users().countDocuments(), 0);
  assert.equal(await sessions().countDocuments(), 0);
  assert.equal(await events().countDocuments(), 0);
});
test('correct proof uses the existing check-only failed window without spending or clearing entries', async () => {
  await reset();
  const fixture = make(),
    proof = await challenge(fixture);
  await fixture.service.verify(proof.wrong, ip);
  await fixture.service.verify(proof.wrong, ip);
  const before = (await limiter(policies.failedVerificationEmail, 'email', email)).arrivals;
  assert.equal((await fixture.service.verify(proof.input, ip)).kind, 'verified');
  assert.deepEqual(
    (await limiter(policies.failedVerificationEmail, 'email', email)).arrivals,
    before,
  );
  await reset();
  const blocked = make(),
    pending = await challenge(blocked);
  for (let i = 0; i < 15; i++)
    await blocked.rate.reserve([
      { policy: policies.failedVerificationEmail, subject: { kind: 'email', value: email } },
    ]);
  await assert.rejects(blocked.service.verify(pending.input, ip), code('RATE_LIMIT_EXCEEDED'));
  assert.equal((await slots().findOne({})).state, 'ACTIVE');
  assert.equal((await slots().findOne({})).failedAttempts, 0);
  assert.equal(await users().countDocuments(), 0);
  assert.ok(await limiter(policies.verifyCodeIp, 'ip', ip));
});
test('missing OTP verification key preserves attempts/failure budget while independent IP admission remains spent', async () => {
  await reset();
  const original = make(),
    proof = await challenge(original);
  const rotated = make({
    otpKeys: {
      activeKeyId: 'new',
      keys: [{ id: 'new', secret: 'synthetic-new-otp-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }],
    },
  });
  await assert.rejects(rotated.service.verify(proof.input, ip), code('AUTHENTICATION_UNAVAILABLE'));
  assert.equal((await slots().findOne({})).failedAttempts, 0);
  assert.equal((await slots().findOne({})).state, 'ACTIVE');
  assert.equal(await limiter(policies.failedVerificationEmail, 'email', email), null);
  assert.ok(await limiter(policies.verifyCodeIp, 'ip', ip));
});
test('concurrent correct verification commits exactly one existing-account Session/event and no reusable result', async () => {
  await reset();
  await existing();
  const fixture = make(),
    proof = await challenge(fixture);
  const intents = Array.from({ length: 8 }, () => createSecurityEventIntent());
  const results = await Promise.allSettled(
    intents.map((intent) => fixture.service.verify(proof.input, ip, {}, intent)),
  );
  for (let index = 0; index < results.length; index++)
    assert.equal(
      intents[index].eventId,
      results[index].status === 'fulfilled' ? results[index].value.securityEventId : undefined,
    );
  const successes = results.filter((result) => result.status === 'fulfilled');
  assert.equal(successes.length, 1);
  assert.equal(successes[0].value.kind, 'verified');
  assert.ok(
    results
      .filter((result) => result.status === 'rejected')
      .every((result) => result.reason.errorCode === 'OTP_INVALID'),
  );
  assert.equal(await users().countDocuments(), 1);
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal(await events().countDocuments(), 1);
  assert.equal((await events().findOne({}))._id, successes[0].value.securityEventId);
  await assert.rejects(fixture.service.verify(proof.input, ip), code('OTP_INVALID'));
});
test('correct verification racing fifth failure yields only one coherent committed lifecycle', async () => {
  await reset();
  await existing();
  const fixture = make(),
    proof = await challenge(fixture);
  for (let i = 0; i < 4; i++) await fixture.service.verify(proof.wrong, ip);
  const results = await Promise.allSettled([
    fixture.service.verify(proof.input, ip),
    fixture.service.verify(proof.wrong, ip),
  ]);
  const saved = await slots().findOne({});
  if (saved.state === 'CONSUMED') {
    assert.equal(saved.failedAttempts, 4);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(await sessions().countDocuments(), 1);
    assert.equal(await events().countDocuments(), 1);
  } else {
    assert.equal(saved.state, 'LOCKED');
    assert.equal(saved.failedAttempts, 5);
    assert.equal(results[1].value.code, 'OTP_CHALLENGE_LOCKED');
    assert.equal(await sessions().countDocuments(), 0);
    assert.equal(await events().countDocuments(), 0);
  }
  assert.equal(
    (await limiter(policies.failedVerificationEmail, 'email', email)).arrivals.length,
    saved.failedAttempts,
  );
});
test('resend/consumption and replacement/stale verification cannot reset or resurrect proof', async () => {
  await reset();
  await existing();
  const fixture = make(),
    proof = await challenge(fixture);
  clock += 60000;
  const raced = await Promise.allSettled([
    fixture.service.verify(proof.input, ip),
    fixture.challenges.resend(proof.input.challengeId),
  ]);
  assert.equal(raced[0].status, 'fulfilled');
  const consumed = await slots().findOne({});
  assert.equal(consumed.state, 'CONSUMED');
  assert.deepEqual(consumed.expiresAt, proof.slot.expiresAt);
  assert.ok([0, 1].includes(consumed.resendCount));
  assert.equal(await sessions().countDocuments(), 1);
  await reset();
  const next = make(),
    old = await challenge(next);
  clock += 600000;
  const replaced = await Promise.allSettled([
    next.challenges.request(email),
    next.service.verify(old.input, ip),
  ]);
  assert.equal(replaced[0].status, 'fulfilled');
  assert.equal(replaced[1].status, 'rejected');
  assert.ok(['OTP_INVALID', 'OTP_EXPIRED'].includes(replaced[1].reason.errorCode));
  assert.notEqual((await slots().findOne({})).challengeId, old.input.challengeId);
  assert.equal((await slots().findOne({})).state, 'ACTIVE');
  assert.equal(await users().countDocuments(), 0);
  assert.equal(await sessions().countDocuments(), 0);
});

test('downstream eligibility/Institution/provisioning failures roll back consumption while outer IP remains charged', async () => {
  for (const mode of [
    'suspended',
    'deleted',
    'malformed',
    'disabledNew',
    'lostDomain',
    'provision',
  ]) {
    await reset();
    const owner = ['suspended', 'deleted', 'malformed', 'lostDomain'].includes(mode)
      ? await existing(
          mode === 'malformed'
            ? { admin: 'true' }
            : ['suspended', 'deleted'].includes(mode)
              ? { status: mode }
              : {},
        )
      : null;
    const native = syntheticOtpProvisioner(mongoose.connection);
    const fixture = make(
      mode === 'provision'
        ? {
            insertUser: async (draft, session) => {
              await native(draft, session);
              throw new RateLimitStorageError(false);
            },
          }
        : {},
    );
    const proof = await challenge(fixture);
    if (mode === 'disabledNew')
      await db()
        .collection('institutions')
        .updateOne({ _id: institutionId }, { $set: { registrationEnabled: false } });
    if (mode === 'lostDomain')
      await db()
        .collection('institutions')
        .updateOne({ _id: institutionId }, { $set: { emailDomains: ['other.invalid'] } });
    const institutionBefore = await institution();
    await assert.rejects(
      fixture.service.verify(proof.input, ip),
      code(
        ['suspended', 'deleted'].includes(mode)
          ? 'ACCOUNT_INACTIVE'
          : mode === 'disabledNew'
            ? 'REGISTRATION_UNAVAILABLE'
            : 'AUTHENTICATION_UNAVAILABLE',
      ),
    );
    assert.deepEqual(await slots().findOne({}), proof.slot);
    assert.equal(await users().countDocuments(), owner ? 1 : 0);
    if (owner) assert.deepEqual(await users().findOne({}), owner);
    assert.equal(await sessions().countDocuments(), 0);
    assert.equal(await events().countDocuments(), 0);
    assert.deepEqual(await institution(), institutionBefore);
    assert.ok(await limiter(policies.verifyCodeIp, 'ip', ip));
  }
});
test('event insert failure rolls back proof, User fence and Session as one transaction', async () => {
  await reset();
  const owner = await existing(),
    base = make();
  const fixture = make({
    events: {
      record: async (...args) => {
        await base.writer.record(...args);
        throw new RateLimitStorageError(false);
      },
    },
  });
  const proof = await challenge(fixture);
  await assert.rejects(fixture.service.verify(proof.input, ip), code('AUTHENTICATION_UNAVAILABLE'));
  assert.deepEqual(await slots().findOne({}), proof.slot);
  assert.deepEqual(await users().findOne({}), owner);
  assert.equal(await sessions().countDocuments(), 0);
  assert.equal(await events().countDocuments(), 0);
  assert.equal(await limiter(policies.failedVerificationEmail, 'email', email), null);
  assert.ok(await limiter(policies.verifyCodeIp, 'ip', ip));
});
test('event readiness is event-only and conditional: missing event index cannot block wrong proof or first registration', async () => {
  await reset();
  await events().dropIndex('security_session_kind_unique');
  try {
    const fresh = make(),
      proof = await challenge(fresh);
    assert.equal((await fresh.service.verify(proof.wrong, ip)).kind, 'rejected');
    assert.equal((await fresh.service.verify(proof.input, ip)).session.isNewAccount, true);
    await reset();
    const owner = await existing(),
      existingLogin = make(),
      pending = await challenge(existingLogin);
    await assert.rejects(
      existingLogin.service.verify(pending.input, ip),
      code('AUTHENTICATION_UNAVAILABLE'),
    );
    assert.equal((await slots().findOne({})).state, 'ACTIVE');
    assert.deepEqual(await users().findOne({}), owner);
    assert.equal(await sessions().countDocuments(), 0);
  } finally {
    await events().createIndex(
      { sessionId: 1, kind: 1 },
      { unique: true, name: 'security_session_kind_unique' },
    );
  }
  assert.equal(await db().listCollections({ name: deliveriesCollection }).hasNext(), false);
});
test('session capacity denial and concurrent creation preserve hard twenty without eviction or consumed-proof loss', async () => {
  for (const initial of [20, 19]) {
    await reset();
    const owner = await existing(),
      fixture = make();
    for (let i = 0; i < initial; i++)
      await fixture.creation.create({ userId: owner._id.toHexString() });
    const proof = await challenge(fixture);
    if (initial === 20) {
      await assert.rejects(fixture.service.verify(proof.input, ip), code('SESSION_LIMIT_REACHED'));
      assert.equal((await slots().findOne({})).state, 'ACTIVE');
      assert.equal(await events().countDocuments(), 0);
    } else {
      const results = await Promise.allSettled([
        fixture.service.verify(proof.input, ip),
        fixture.creation.create({ userId: owner._id.toHexString() }),
      ]);
      assert.equal(results.filter((item) => item.status === 'fulfilled').length, 1);
      assert.ok(
        results
          .filter((item) => item.status === 'rejected')
          .every((item) => item.reason.errorCode === 'SESSION_LIMIT_REACHED'),
      );
      const verified = results[0].status === 'fulfilled';
      assert.equal((await slots().findOne({})).state, verified ? 'CONSUMED' : 'ACTIVE');
      assert.equal(await events().countDocuments(), verified ? 1 : 0);
    }
    assert.equal(await sessions().countDocuments(), 20);
    assert.equal(await sessions().countDocuments({ revokedAt: { $ne: null } }), 0);
  }
});
test('unique-email conflict restarts consumption and resolves the winning existing identity with one event', async () => {
  await reset();
  let inserts = 0;
  const competing = syntheticOtpUser({
    userId: new mongoose.Types.ObjectId().toHexString(),
    email,
    institutionId: institutionId.toHexString(),
    emailVerifiedAt: new Date(clock),
    status: 'active',
    admin: false,
    onboardingCompletedAt: null,
    sessionMutationVersion: 0,
  });
  const native = syntheticOtpProvisioner(mongoose.connection);
  const fixture = make({
    insertUser: async (draft, session) => {
      inserts++;
      await users().insertOne(competing);
      await native(draft, session);
    },
  });
  const proof = await challenge(fixture),
    result = await fixture.service.verify(proof.input, ip);
  assert.equal(inserts, 1);
  assert.equal(result.session.isNewAccount, false);
  assert.equal(result.session.userId, competing._id.toHexString());
  assert.equal(await users().countDocuments(), 1);
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal(await events().countDocuments(), 1);
  assert.equal((await events().findOne({}))._id, result.securityEventId);
  assert.equal((await slots().findOne({})).state, 'CONSUMED');
  assert.equal((await institution()).registrationMutationVersion, 0);
});
test('callback retry returns only winning committed Session/event IDs with no surviving loser or duplicate', async () => {
  await reset();
  await existing();
  const base = make(),
    seen = [];
  const fixture = make({
    events: {
      record: async (session, value) => {
        const id = await base.writer.record(session, value);
        seen.push({ id, sessionId: value.sessionId });
        if (seen.length === 1) throw new RateLimitStorageError(true);
        return id;
      },
    },
  });
  const proof = await challenge(fixture),
    intent = createSecurityEventIntent(),
    result = await fixture.service.verify(proof.input, ip, {}, intent);
  assert.equal(intent.eventId, seen[1].id);
  assert.equal(seen.length, 2);
  assert.notEqual(seen[0].id, seen[1].id);
  assert.notEqual(seen[0].sessionId, seen[1].sessionId);
  assert.equal(result.securityEventId, seen[1].id);
  assert.equal(result.session.id, seen[1].sessionId);
  assert.equal(await events().countDocuments(), 1);
  assert.equal(await events().findOne({ _id: seen[0].id }), null);
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal((await users().findOne({})).sessionMutationVersion, 1);
});
test('unknown commit retries only commit; unresolved outer/inner outcome returns no credentials or guessed rollback', async (context) => {
  const start = mongoose.connection.startSession.bind(mongoose.connection);
  for (const target of ['outer', 'inner'])
    for (const mode of ['once', 'unresolved']) {
      await reset();
      await existing();
      let commits = 0,
        started = 0,
        eventWrites = 0;
      const base = make(),
        fixture = make({
          events: {
            record: async (...args) => {
              eventWrites++;
              return base.writer.record(...args);
            },
          },
        });
      const proof = await challenge(fixture),
        intent = createSecurityEventIntent();
      const hook = context.mock.method(mongoose.connection, 'startSession', async (...args) => {
        const session = await start(...args),
          position = ++started,
          commit = session.commitTransaction.bind(session);
        if (position === (target === 'outer' ? 1 : 2))
          session.commitTransaction = async () => {
            await commit();
            commits++;
            if (mode === 'unresolved' || commits === 1) {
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
        if (mode === 'once') {
          const result = await fixture.service.verify(proof.input, ip, {}, intent);
          assert.equal(intent.eventId, result.securityEventId);
          assert.equal(result.kind, 'verified');
          assert.equal(result.securityEventId, (await events().findOne({}))._id);
        } else
          await assert.rejects(
            fixture.service.verify(proof.input, ip, {}, intent),
            code('AUTHENTICATION_UNAVAILABLE'),
          );
      } finally {
        hook.mock.restore();
      }
      if (mode === 'unresolved') assert.equal(intent.eventId, undefined);
      const committed = mode === 'once' || target === 'inner';
      assert.equal(commits, mode === 'once' ? 2 : 3);
      assert.equal(eventWrites, committed ? 1 : 0);
      assert.equal(await sessions().countDocuments(), committed ? 1 : 0);
      assert.equal(await events().countDocuments(), committed ? 1 : 0);
      assert.equal((await slots().findOne({})).state, committed ? 'CONSUMED' : 'ACTIVE');
      assert.ok(await limiter(policies.verifyCodeIp, 'ip', ip));
    }
});
test('committed rejection survives commit retry and never contains a Session or signed refresh credential', async (context) => {
  await reset();
  const fixture = make(),
    proof = await challenge(fixture);
  const start = mongoose.connection.startSession.bind(mongoose.connection);
  let started = 0,
    commits = 0;
  const hook = context.mock.method(mongoose.connection, 'startSession', async (...args) => {
    const session = await start(...args),
      commit = session.commitTransaction.bind(session);
    if (++started === 2)
      session.commitTransaction = async () => {
        await commit();
        if (++commits === 1) {
          const error = new mongoose.mongo.MongoServerError({
            code: 91,
            errmsg: 'synthetic rejection commit retry',
          });
          error.addErrorLabel('UnknownTransactionCommitResult');
          throw error;
        }
      };
    return session;
  });
  try {
    assert.deepEqual(await fixture.service.verify(proof.wrong, ip), {
      kind: 'rejected',
      code: 'OTP_INVALID',
    });
  } finally {
    hook.mock.restore();
  }
  assert.equal(commits, 2);
  assert.equal((await slots().findOne({})).failedAttempts, 1);
  assert.equal(
    (await limiter(policies.failedVerificationEmail, 'email', email)).arrivals.length,
    1,
  );
  assert.equal(await sessions().countDocuments(), 0);
  assert.equal(await events().countDocuments(), 0);
});
test('post-commit signing failure preserves committed challenge/User/Session/event and never recovers consumed result', async () => {
  for (const isExisting of [false, true]) {
    await reset();
    if (isExisting) await existing();
    let monotonic = 0;
    const base = make(),
      native = syntheticOtpProvisioner(mongoose.connection);
    const fixture = make({
      testMonotonicClock: () => monotonic,
      insertUser: async (draft, session) => {
        await native(draft, session);
        monotonic = 30001;
      },
      events: {
        record: async (...args) => {
          const id = await base.writer.record(...args);
          monotonic = 30001;
          return id;
        },
      },
    });
    const proof = await challenge(fixture);
    await assert.rejects(
      fixture.service.verify(proof.input, ip),
      code('AUTHENTICATION_UNAVAILABLE'),
    );
    assert.equal((await slots().findOne({})).state, 'CONSUMED');
    assert.equal(await users().countDocuments(), 1);
    assert.equal(await sessions().countDocuments(), 1);
    assert.equal(await events().countDocuments(), isExisting ? 1 : 0);
    assert.equal((await users().findOne({})).sessionMutationVersion, 1);
    if (isExisting) assert.equal((await events().findOne({})).emailState, 'pending');
    await assert.rejects(fixture.service.verify(proof.input, ip), code('OTP_INVALID'));
    assert.equal(await sessions().countDocuments(), 1);
  }
});
test('configured verify/IP burst and service restart cannot bypass admission before proof', async () => {
  await reset();
  const fixture = make(),
    proof = await challenge(fixture);
  assert.equal(policies.verifyCodeIp.requests, 100);
  assert.equal(policies.verifyCodeIp.burst, 20);
  for (let i = 0; i < 20; i++)
    await fixture.rate.reserve([
      { policy: policies.verifyCodeIp, subject: { kind: 'ip', value: ip } },
    ]);
  await assert.rejects(
    make().service.verify(proof.input, ip),
    (error) => error.errorCode === 'RATE_LIMIT_EXCEEDED' && error.retryAfterSeconds === 6,
  );
  assert.equal((await slots().findOne({})).state, 'ACTIVE');
  assert.equal(await users().countDocuments(), 0);
  clock += 6000;
  assert.equal((await make().service.verify(proof.input, ip)).kind, 'verified');
});

test('confirmed event intent survives majority, authorization, signer and original-bound failures without another issuance', async (context) => {
  const jwt = require('jsonwebtoken');
  for (const phase of ['majority', 'account', 'jwt', 'majorityBound', 'accountBound', 'jwtBound']) {
    await reset();
    await existing();
    let elapsed = 0,
      injected = false,
      signs = 0;
    const intent = createSecurityEventIntent(),
      fixture = make({ testMonotonicClock: () => elapsed }),
      proof = await challenge(fixture);
    const findOne = mongoose.mongo.Collection.prototype.findOne,
      sign = jwt.sign;
    const hook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'findOne',
      async function (...args) {
        const row = await findOne.apply(this, args);
        const majority = args[1]?.readConcern?.level === 'majority';
        const account =
          this.collectionName === 'users' &&
          args[1]?.projection?.onboardingCompletedAt &&
          !args[1]?.projection?.emailVerifiedAt;
        if (
          !injected &&
          ((phase.startsWith('majority') && majority) || (phase.startsWith('account') && account))
        ) {
          injected = true;
          assert.equal(intent.eventId, (await events().findOne({}))._id);
          if (phase.endsWith('Bound')) elapsed = 30001;
          else throw new Error('synthetic post-commit storage failure');
        }
        return row;
      },
    );
    const signing = context.mock.method(jwt, 'sign', (...args) => {
      signs++;
      assert.equal(typeof intent.eventId, 'string');
      if (phase === 'jwt') {
        injected = true;
        throw new Error('synthetic JWT signer failure');
      }
      const token = sign(...args);
      if (phase === 'jwtBound') {
        injected = true;
        elapsed = 30001;
      }
      return token;
    });
    try {
      await assert.rejects(fixture.service.verify(proof.input, ip, {}, intent));
      assert.equal(injected, true);
      assert.equal(signs, phase.startsWith('jwt') ? 1 : 0);
    } finally {
      hook.mock.restore();
      signing.mock.restore();
    }
    const saved = await sessions().findOne({});
    assert.equal(intent.eventId, (await events().findOne({}))._id);
    assert.equal((await slots().findOne({})).state, 'CONSUMED');
    assert.equal(saved.revokedAt, null);
    assert.equal(saved.currentGeneration, 0);
    assert.equal(await sessions().countDocuments(), 1);
    await assert.rejects(fixture.service.verify(proof.input, ip), code('OTP_INVALID'));
  }
});

test('creation-bound identity is not adapted to post-majority scope, epoch, owner or account changes', async (context) => {
  for (const change of ['epoch', 'scope', 'owner', 'suspended', 'deleted', 'revoked', 'expired']) {
    await reset();
    const owner = await existing(),
      fixture = make(),
      proof = await challenge(fixture),
      intent = createSecurityEventIntent();
    const findOne = mongoose.mongo.Collection.prototype.findOne;
    let changed = false;
    const hook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'findOne',
      async function (...args) {
        const row = await findOne.apply(this, args);
        if (
          !changed &&
          this.collectionName === 'sessions' &&
          args[1]?.readConcern?.level === 'majority'
        ) {
          changed = true;
          if (change === 'suspended' || change === 'deleted')
            await users().updateOne({ _id: owner._id }, { $set: { status: change } });
          else if (change === 'expired') clock += 30 * 86400000;
          else
            await sessions().updateOne(
              { _id: args[0]._id },
              {
                $set:
                  change === 'epoch'
                    ? { credentialVersion: 2 }
                    : change === 'scope'
                      ? {
                          scope: 'onboarding',
                          onboardingExpiresAt: new Date(clock + 86400000),
                          idleExpiresAt: new Date(clock + 86400000),
                        }
                      : change === 'owner'
                        ? { userId: new mongoose.Types.ObjectId() }
                        : { revokedAt: new Date(clock), revocationReason: 'userRevoked' },
              },
            );
        }
        return row;
      },
    );
    try {
      await assert.rejects(
        fixture.service.verify(proof.input, ip, {}, intent),
        code(
          ['epoch', 'scope', 'owner'].includes(change)
            ? 'ACCESS_TOKEN_INVALID'
            : change === 'deleted'
              ? 'ACCOUNT_UNAVAILABLE'
              : change === 'suspended'
                ? 'ACCOUNT_INACTIVE'
                : change === 'revoked'
                  ? 'SESSION_REVOKED'
                  : 'SESSION_EXPIRED',
        ),
      );
    } finally {
      hook.mock.restore();
    }
    assert.equal(changed, true);
    assert.equal(intent.eventId, (await events().findOne({}))._id);
    assert.equal(await sessions().countDocuments(), 1);
  }
});

test('authentication issuance charges account read and signing duration without activity/refresh mutation or future iat', async (context) => {
  await reset();
  await existing();
  let elapsed = 0;
  const fixture = make({ testMonotonicClock: () => elapsed }),
    proof = await challenge(fixture),
    intent = createSecurityEventIntent();
  const findOne = mongoose.mongo.Collection.prototype.findOne,
    jwt = require('jsonwebtoken'),
    sign = jwt.sign;
  let atMajority;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'findOne',
    async function (...args) {
      const row = await findOne.apply(this, args);
      if (args[1]?.readConcern?.level === 'majority') {
        assert.equal(typeof intent.eventId, 'string');
        atMajority = await sessions().findOne({});
        elapsed += 1000;
      }
      if (
        this.collectionName === 'users' &&
        args[1]?.projection?.onboardingCompletedAt &&
        !args[1]?.projection?.emailVerifiedAt
      )
        elapsed += 1500;
      return row;
    },
  );
  const signing = context.mock.method(jwt, 'sign', (...args) => {
    const token = sign(...args);
    elapsed += 1000;
    return token;
  });
  let result;
  try {
    result = await fixture.service.verify(proof.input, ip, {}, intent);
  } finally {
    hook.mock.restore();
    signing.mock.restore();
  }
  assert.equal(result.expiresIn, 897);
  const claims = jwt.verify(result.accessToken, jwtSecret, {
    algorithms: ['HS256'],
    clockTimestamp: clock / 1000,
  });
  assert.equal(claims.iat, clock / 1000);
  assert.equal(claims.exp - claims.iat, 900);
  assert.equal(claims.sub, result.session.userId);
  assert.equal(claims.sid, result.session.id);
  assert.equal(claims.purpose, 'full');
  assert.equal(claims.credentialVersion, 1);
  assert.deepEqual(await sessions().findOne({}), atMajority);
  assert.equal(result.assertIssuanceBound, undefined);
  assert.equal(result.pending, undefined);
});

test('request-local intent stays empty for first registration, committed rejection and rollback; holders cannot be reused', async () => {
  for (const mode of ['registration', 'rejection', 'rollback']) {
    await reset();
    if (mode !== 'registration') await existing();
    const base = make(),
      intent = createSecurityEventIntent(),
      fixture =
        mode === 'rollback'
          ? make({
              events: {
                record: async (...args) => {
                  await base.writer.record(...args);
                  throw new RateLimitStorageError(false);
                },
              },
            })
          : base;
    const proof = await challenge(fixture);
    if (mode === 'rollback')
      await assert.rejects(
        fixture.service.verify(proof.input, ip, {}, intent),
        code('AUTHENTICATION_UNAVAILABLE'),
      );
    else
      await fixture.service.verify(
        mode === 'rejection' ? proof.wrong : proof.input,
        ip,
        {},
        intent,
      );
    assert.equal(intent.eventId, undefined);
    await assert.rejects(
      fixture.service.verify(proof.input, ip, {}, intent),
      code('INTERNAL_ERROR'),
    );
    assert.equal(await events().countDocuments(), 0);
    assert.equal(await sessions().countDocuments(), mode === 'registration' ? 1 : 0);
  }
});

test('authentication creation rejects malformed committed outcomes and keeps private scope despite mutated callback facts', async () => {
  for (const mode of [
    'rejectedWithSession',
    'wrongId',
    'missingEvent',
    'rejectionCredentials',
    'mutatedFacts',
  ]) {
    await reset();
    const owner = await existing(),
      fixture = make(),
      intent = createSecurityEventIntent();
    const operation = fixture.creation.withAuthenticationCreation(async (context) => {
      if (mode === 'rejectionCredentials')
        return { kind: 'rejected', code: 'OTP_INVALID', refreshToken: 'must-not-escape' };
      const created = await context.create({ userId: owner._id.toHexString() });
      if (mode === 'rejectedWithSession') return { kind: 'rejected', code: 'OTP_INVALID' };
      if (mode === 'wrongId')
        return {
          kind: 'verified',
          sessionId: new mongoose.Types.ObjectId().toHexString(),
          securityEventId: new mongoose.Types.ObjectId().toHexString(),
        };
      if (mode === 'missingEvent') return { kind: 'verified', sessionId: created.id };
      const eventId = await fixture.writer.record(context.session, {
        userId: created.userId,
        sessionId: created.id,
        to: email,
        kind: 'newSignIn',
        occurredAt: created.createdAt,
        browser: 'Unknown browser',
        os: 'Unknown OS',
      });
      created.scope = 'onboarding';
      created.userId = new mongoose.Types.ObjectId().toHexString();
      return { kind: 'verified', sessionId: created.id, securityEventId: eventId };
    }, intent);
    if (mode === 'mutatedFacts') {
      const result = await operation;
      const claims = require('jsonwebtoken').verify(result.access.accessToken, jwtSecret, {
        clockTimestamp: clock / 1000,
        algorithms: ['HS256'],
      });
      assert.equal(result.created.scope, 'full');
      assert.equal(claims.purpose, 'full');
      assert.equal(claims.sub, owner._id.toHexString());
      assert.equal(intent.eventId, (await events().findOne({}))._id);
    } else {
      await assert.rejects(operation, code('INTERNAL_ERROR'));
      assert.equal(await sessions().countDocuments(), 0);
      assert.equal(await events().countDocuments(), 0);
      assert.equal((await users().findOne({})).sessionMutationVersion, 0);
      assert.equal(intent.eventId, undefined);
    }
  }
});
