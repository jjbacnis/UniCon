/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves OTP lifecycle, failure budgets and competing transitions inside a guarded owned replica set.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const Institution = require('../../dist/modules/institutions/institutions.model');
const {
  createInstitution,
  findInstitutionByEmail,
} = require('../../dist/modules/institutions/institutions.service');
const { createRateLimitService } = require('../../dist/shared/rate-limit/rate-limit.service');
const {
  ensureRateLimitIndexes,
  stateCollectionName,
} = require('../../dist/shared/rate-limit/rate-limit.model');
const { createRateLimitKeys } = require('../../dist/shared/rate-limit/rate-limit.keys');
const { authenticationPoliciesSchema } = require('../../dist/config/authentication-policies');
const {
  createAuthenticationRateLimitPolicies,
} = require('../../dist/shared/rate-limit/rate-limit.policies');
const {
  createOtpChallengeService,
  otpRejectionError,
} = require('../../dist/modules/auth/otp-challenge.service');
const {
  ensureOtpIndexes,
  otpCollectionName,
} = require('../../dist/modules/auth/otp-challenge.model');
const { deriveOtp } = require('../../dist/modules/auth/otp-code');
const { ApplicationError } = require('../../dist/shared/errors');
const context = useTestDatabase();
const epoch = Date.parse('2035-01-01T00:00:00Z');
const pseudonymKey = 'synthetic-otp-rate-secret-cccccccccccccccccccccccccccccccc';
const otpSecret = 'synthetic-otp-key-only-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const ring = { activeKeyId: 'old', keys: [{ id: 'old', secret: otpSecret }] };
// Only request-email admission is widened for lifecycle race fixtures; approved OTP/failure rules stay fixed.
const policies = authenticationPoliciesSchema.parse({
  gcra: { requestCodeEmail: { requests: 100, periodSeconds: 3600, burst: 20 } },
});
const limits = createAuthenticationRateLimitPolicies(policies);
const keys = createRateLimitKeys(pseudonymKey, 'test');
function fixture(local, activeKeys = ring) {
  const clock = { now: epoch };
  const rate = createRateLimitService({
    connection: mongoose.connection,
    environment: 'test',
    pseudonymKey,
    testClock: () => new Date(clock.now),
  });
  const service = createOtpChallengeService({
    connection: mongoose.connection,
    environment: 'test',
    keys: activeKeys,
    pseudonymKey,
    policies,
    rateLimits: rate,
    findInstitutionByEmail,
    testClock: () => new Date(clock.now),
  });
  return { clock, rate, service, email: `${local}@college.invalid` };
}
const slots = () => mongoose.connection.db.collection(otpCollectionName);
const load = (dto) => slots().findOne({ challengeId: dto.challengeId });
const failures = (email) =>
  mongoose.connection.db
    .collection(stateCollectionName)
    .findOne({ _id: keys.key(limits.failedVerificationEmail.id, { kind: 'email', value: email }) });
const codeFor = (slot, activeKeys = ring) =>
  deriveOtp({ ...slot, institutionId: slot.institutionId.toHexString() }, activeKeys);
const wrong = (code) => (code === '000000' ? '000001' : '000000');
const probe = () => mongoose.connection.db.collection('_otp_business_probe');

before(
  async () => {
    await context.ready;
    await Institution.createCollection();
    await Institution.createIndexes();
    await createInstitution({
      name: 'Synthetic OTP College',
      shortName: 'Synthetic',
      slug: 'synthetic-otp-college',
      emailDomains: ['college.invalid'],
      registrationEnabled: false,
    });
    await ensureRateLimitIndexes(mongoose.connection);
    await ensureOtpIndexes(mongoose.connection);
    const indexes = await slots().listIndexes().toArray();
    assert.equal(indexes.find((index) => index.name === 'otp_challenge_id_unique').unique, true);
    assert.equal(indexes.find((index) => index.name === 'otp_slot_cleanup').expireAfterSeconds, 0);
    await mongoose.connection.db.createCollection('_otp_business_probe');
  },
  { timeout: 20000 },
);

test(
  'concurrent requests reuse one normalized slot/handle without resetting expiry, cooldown or attempts',
  { timeout: 20000 },
  async () => {
    const { service, email, clock } = fixture('request-race');
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        service.request(index % 2 ? ` ${email.toUpperCase()} ` : email),
      ),
    );
    assert.equal(new Set(results.map((value) => value.challengeId)).size, 1);
    const original = await load(results[0]);
    assert.equal(await slots().countDocuments({ email }), 1);
    assert.equal(original.expiresAt.getTime(), epoch + 600000);
    assert.equal(original.cleanupAt.getTime(), original.expiresAt.getTime() + 86400000);
    await service.verify(original.challengeId, wrong(codeFor(original)));
    clock.now += 10000;
    assert.deepEqual(await service.request(email), results[0]);
    const current = await load(results[0]);
    assert.equal(current.failedAttempts, 1);
    assert.equal(current.resendCount, 0);
    assert.equal(current.expiresAt.getTime(), original.expiresAt.getTime());
    assert.equal(current.resendAvailableAt.getTime(), original.resendAvailableAt.getTime());
    assert.deepEqual(Object.keys(results[0]).sort(), [
      'challengeId',
      'expiresAt',
      'resendAvailableAt',
    ]);
    assert.equal('code' in current, false);
    assert.equal('otpDigest' in current, false);
  },
);

test(
  'concurrent resends reserve once at cooldown; all resends keep code, expiry and verification attempts',
  { timeout: 20000 },
  async () => {
    const { service, email, clock } = fixture('resend-race');
    const dto = await service.request(email);
    const initial = await load(dto);
    const code = codeFor(initial);
    await service.verify(dto.challengeId, wrong(code));
    await assert.rejects(
      service.resend(dto.challengeId),
      (error) => error.errorCode === 'RATE_LIMIT_EXCEEDED',
    );
    clock.now += 60000;
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => service.resend(dto.challengeId)),
    );
    assert.equal(results.filter((value) => value.status === 'fulfilled').length, 1);
    assert.ok(
      results
        .filter((value) => value.status === 'rejected')
        .every((value) => value.reason.errorCode === 'RATE_LIMIT_EXCEEDED'),
    );
    for (let index = 0; index < 2; index++) {
      clock.now += 60000;
      await service.resend(dto.challengeId);
    }
    const after = await load(dto);
    assert.equal(after.resendCount, 3);
    assert.equal(after.failedAttempts, 1);
    assert.equal(codeFor(after), code);
    assert.equal(after.expiresAt.getTime(), initial.expiresAt.getTime());
    clock.now += 60000;
    await assert.rejects(
      service.resend(dto.challengeId),
      (error) => error.errorCode === 'RATE_LIMIT_EXCEEDED' && error.retryAfterSeconds === 360,
    );
  },
);

test(
  'ten concurrent incorrect verifies commit exactly five failures and one permanent lock',
  { timeout: 20000 },
  async () => {
    const { service, email } = fixture('wrong-race');
    const dto = await service.request(email);
    const code = codeFor(await load(dto));
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => service.verify(dto.challengeId, wrong(code))),
    );
    const committed = results
      .filter((value) => value.status === 'fulfilled')
      .map((value) => value.value);
    assert.equal(committed.length, 5);
    assert.equal(committed.filter((value) => value.code === 'OTP_CHALLENGE_LOCKED').length, 1);
    const slot = await load(dto);
    assert.equal(slot.state, 'LOCKED');
    assert.equal(slot.failedAttempts, 5);
    assert.equal((await failures(email)).arrivals.length, 5);
    assert.equal(slot.lockedUntil.getTime(), epoch + 300000);
    assert.equal(
      otpRejectionError(committed.find((value) => value.code === 'OTP_INVALID')).errorCode,
      'OTP_INVALID',
    );
  },
);

test(
  'a lock near expiry survives expiry and allows replacement only after the full lock cooldown',
  { timeout: 20000 },
  async () => {
    const { service, email, clock } = fixture('lock-expiry');
    const dto = await service.request(email);
    const code = codeFor(await load(dto));
    clock.now = epoch + 599000;
    for (let index = 0; index < 5; index++) await service.verify(dto.challengeId, wrong(code));
    const locked = await load(dto);
    assert.equal(locked.lockedUntil.getTime(), clock.now + 300000);
    assert.equal(locked.cleanupAt.getTime(), locked.lockedUntil.getTime() + 86400000);
    clock.now = epoch + 600000;
    await assert.rejects(
      service.request(email),
      (error) => error.errorCode === 'OTP_CHALLENGE_LOCKED',
    );
    await assert.rejects(
      service.resend(dto.challengeId),
      (error) => error.errorCode === 'OTP_CHALLENGE_LOCKED',
    );
    clock.now = locked.lockedUntil.getTime();
    const replacement = await service.request(email);
    assert.notEqual(replacement.challengeId, dto.challengeId);
    await assert.rejects(
      service.verify(dto.challengeId, code),
      (error) => error.errorCode === 'OTP_INVALID',
    );
    assert.equal((await load(replacement)).failedAttempts, 0);
    assert.equal((await failures(email)).arrivals.length, 5);
  },
);

test(
  'correct verification is single-use under concurrency and does not consume failed capacity',
  { timeout: 20000 },
  async () => {
    const { service, email } = fixture('correct-race');
    const dto = await service.request(email);
    const code = codeFor(await load(dto));
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        service.verify(dto.challengeId, code, async ({ session }) => {
          await probe().insertOne({ kind: 'correct-race' }, { session });
          return 'committed';
        }),
      ),
    );
    assert.equal(
      results.filter((value) => value.status === 'fulfilled' && value.value.kind === 'verified')
        .length,
      1,
    );
    assert.equal(await probe().countDocuments({ kind: 'correct-race' }), 1);
    assert.ok(
      results
        .filter((value) => value.status === 'rejected')
        .every((value) => value.reason.errorCode === 'OTP_INVALID'),
    );
    assert.equal((await failures(email)).arrivals.length, 0);
    assert.equal((await load(dto)).state, 'CONSUMED');
  },
);

test(
  'correct verification versus the fifth failure has one consistent committed lifecycle outcome',
  { timeout: 20000 },
  async () => {
    for (const reverse of [false, true]) {
      const { service, email } = fixture(`fifth-race-${reverse}`);
      const dto = await service.request(email);
      const code = codeFor(await load(dto));
      for (let index = 0; index < 4; index++) await service.verify(dto.challengeId, wrong(code));
      const correct = () =>
        service.verify(dto.challengeId, code, async ({ session }) => {
          await probe().insertOne({ kind: email }, { session });
        });
      const incorrect = () => service.verify(dto.challengeId, wrong(code));
      const outcomes = await Promise.allSettled(
        (reverse ? [incorrect, correct] : [correct, incorrect]).map((operation) => operation()),
      );
      const slot = await load(dto);
      const count = await probe().countDocuments({ kind: email });
      assert.equal(outcomes.filter((value) => value.status === 'fulfilled').length, 1);
      if (slot.state === 'CONSUMED') {
        assert.equal(slot.failedAttempts, 4);
        assert.equal(count, 1);
      } else {
        assert.equal(slot.state, 'LOCKED');
        assert.equal(slot.failedAttempts, 5);
        assert.equal(count, 0);
      }
      assert.equal((await failures(email)).arrivals.length, slot.failedAttempts);
    }
  },
);

test(
  'resend versus consumption cannot reserve after consumption; in-flight resend never reactivates code',
  { timeout: 20000 },
  async () => {
    const { service, email, clock } = fixture('resend-consume');
    const dto = await service.request(email);
    const code = codeFor(await load(dto));
    clock.now += 60000;
    const [resend, verify] = await Promise.allSettled([
      service.resend(dto.challengeId),
      service.verify(dto.challengeId, code),
    ]);
    assert.equal(verify.status, 'fulfilled');
    assert.equal(verify.value.kind, 'verified');
    const slot = await load(dto);
    assert.equal(slot.state, 'CONSUMED');
    assert.equal(slot.resendCount, resend.status === 'fulfilled' ? 1 : 0);
    await assert.rejects(
      service.resend(dto.challengeId),
      (error) => error.errorCode === 'OTP_INVALID',
    );
    await assert.rejects(
      service.verify(dto.challengeId, code),
      (error) => error.errorCode === 'OTP_INVALID',
    );
  },
);

test(
  'consumption rolls back with subsequent business failure, including a caller-owned transaction',
  { timeout: 20000 },
  async () => {
    const { service, email, rate } = fixture('rollback');
    const dto = await service.request(email);
    const code = codeFor(await load(dto));
    const before = await load(dto);
    await assert.rejects(
      service.verify(dto.challengeId, code, async ({ session }) => {
        await probe().insertOne({ kind: 'rollback-callback' }, { session });
        throw new ApplicationError('INTERNAL_ERROR');
      }),
      (error) => error.errorCode === 'INTERNAL_ERROR',
    );
    assert.deepEqual(await load(dto), before);
    assert.equal(await failures(email), null);
    await assert.rejects(
      rate.withTransaction(async (session) => {
        const result = await service.verifyInTransaction(session, dto.challengeId, code);
        assert.equal(result.kind, 'verified');
        await probe().insertOne({ kind: 'rollback-caller' }, { session });
        throw new ApplicationError('INTERNAL_ERROR');
      }),
    );
    assert.deepEqual(await load(dto), before);
    assert.equal(
      await probe().countDocuments({ kind: { $in: ['rollback-callback', 'rollback-caller'] } }),
      0,
    );
    assert.equal((await service.verify(dto.challengeId, code)).kind, 'verified');
  },
);

test(
  'replacement permanently invalidates a stale verification snapshot',
  { timeout: 20000 },
  async (t) => {
    const { service, email } = fixture('stale');
    const dto = await service.request(email);
    const code = codeFor(await load(dto));
    let release;
    const resume = new Promise((resolve) => {
      release = resolve;
    });
    let signal;
    const paused = new Promise((resolve) => {
      signal = resolve;
    });
    let intercepted = false;
    const original = mongoose.mongo.Collection.prototype.aggregate;
    t.mock.method(mongoose.mongo.Collection.prototype, 'aggregate', function (pipeline, options) {
      const cursor = original.call(this, pipeline, options);
      if (
        this.collectionName === otpCollectionName &&
        pipeline[0]?.$match?.challengeId === dto.challengeId &&
        !intercepted
      ) {
        intercepted = true;
        const read = cursor.toArray.bind(cursor);
        cursor.toArray = async () => {
          const rows = await read();
          signal();
          await resume;
          return rows;
        };
      }
      return cursor;
    });
    const stale = service.verify(dto.challengeId, code, async ({ session }) => {
      await probe().insertOne({ kind: 'stale-forbidden' }, { session });
    });
    // Attach rejection handling immediately while deliberately delaying the old snapshot.
    const settled = Promise.allSettled([stale]);
    await paused;
    try {
      await service.verify(dto.challengeId, code);
      const replacement = await service.request(email);
      assert.notEqual(replacement.challengeId, dto.challengeId);
      release();
      const [result] = await settled;
      assert.equal(result.status, 'rejected');
      assert.equal(result.reason.errorCode, 'OTP_INVALID');
      assert.equal((await load(replacement)).state, 'ACTIVE');
      assert.equal((await load(replacement)).failedAttempts, 0);
      assert.equal(await probe().countDocuments({ kind: 'stale-forbidden' }), 0);
    } finally {
      release();
    }
  },
);

test(
  'missing OTP key never spends attempts or failure budget, and retained keys preserve resend code',
  { timeout: 20000 },
  async () => {
    const initial = fixture('rotation');
    const dto = await initial.service.request(initial.email);
    const slot = await load(dto);
    const code = codeFor(slot);
    await initial.service.verify(dto.challengeId, wrong(code));
    const nextKey = {
      id: 'new',
      secret: 'synthetic-new-otp-key-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    };
    const missing = fixture('rotation', { activeKeyId: 'new', keys: [nextKey] });
    const before = await load(dto),
      budget = await failures(initial.email);
    for (const value of [code, wrong(code)])
      await assert.rejects(
        missing.service.verify(dto.challengeId, value),
        (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
      );
    missing.clock.now += 60000;
    await assert.rejects(
      missing.service.resend(dto.challengeId),
      (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
    );
    assert.deepEqual(await load(dto), before);
    assert.deepEqual(await failures(initial.email), budget);
    const rotatedRing = {
      activeKeyId: 'new',
      keys: [{ ...ring.keys[0], lastSignedAt: new Date(epoch).toISOString() }, nextKey],
    };
    const rotated = fixture('rotation', rotatedRing);
    rotated.clock.now += 60000;
    await rotated.service.resend(dto.challengeId);
    assert.equal(codeFor(await load(dto), rotatedRing), code);
    assert.equal((await rotated.service.verify(dto.challengeId, code)).kind, 'verified');
    const replacement = await rotated.service.request(initial.email);
    assert.equal((await load(replacement)).keyId, 'new');
  },
);

test(
  'failed-verification rolling budget survives replacement and blocks correct proof without another charge',
  { timeout: 20000 },
  async () => {
    const { service, email, clock } = fixture('global-budget');
    for (let challenge = 0; challenge < 3; challenge++) {
      const dto = await service.request(email);
      const code = codeFor(await load(dto));
      for (let index = 0; index < 5; index++) await service.verify(dto.challengeId, wrong(code));
      clock.now += 300000;
    }
    const dto = await service.request(email);
    const before = await load(dto);
    const code = codeFor(before);
    assert.equal((await failures(email)).arrivals.length, 15);
    await assert.rejects(
      service.verify(dto.challengeId, code),
      (error) => error.errorCode === 'RATE_LIMIT_EXCEEDED',
    );
    assert.deepEqual(await load(dto), before);
    assert.equal((await failures(email)).arrivals.length, 15);
  },
);

test(
  'expiry is explicit despite TTL lag; slot time rollback fails closed; no User is created',
  { timeout: 20000 },
  async () => {
    const { service, email, clock } = fixture('expiry');
    const dto = await service.request(email);
    const code = codeFor(await load(dto));
    clock.now--;
    await assert.rejects(
      service.verify(dto.challengeId, code),
      (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
    );
    clock.now = epoch + 600000;
    await assert.rejects(
      service.verify(dto.challengeId, code),
      (error) => error.errorCode === 'OTP_EXPIRED',
    );
    assert.ok(await load(dto));
    const replacement = await service.request(email);
    await assert.rejects(
      service.verify(dto.challengeId, code),
      (error) => error.errorCode === 'OTP_INVALID',
    );
    assert.notEqual(replacement.challengeId, dto.challengeId);
    await assert.rejects(
      service.request('synthetic@unsupported.invalid'),
      (error) => error.errorCode === 'UNSUPPORTED_EMAIL_DOMAIN',
    );
    assert.equal(await mongoose.connection.db.collection('users').countDocuments(), 0);
  },
);
