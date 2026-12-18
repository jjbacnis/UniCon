/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves OTP outer admission, browser boundaries and existing delivery/transaction behavior on an owned replica set.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const express = require('express');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { dispatch } = require('../support/http.cjs');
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
const {
  ensureEmailIndexes,
  deliveriesCollection,
} = require('../../dist/shared/email/email-delivery.model');
const { createFakeEmailAdapter } = require('../../dist/shared/email/fake-email-adapter');
const { createOtpChallengeService } = require('../../dist/modules/auth/otp-challenge.service');
const {
  ensureOtpIndexes,
  otpCollectionName,
} = require('../../dist/modules/auth/otp-challenge.model');
const { createOtpEmailService } = require('../../dist/modules/auth/otp-email.service');
const { createOtpRequestService } = require('../../dist/modules/auth/otp-request.service');
const { createOtpRequestRouter } = require('../../dist/modules/auth/otp-request.http');
const { createBrowserCors } = require('../../dist/middleware/browser-security');
const { requestContext } = require('../../dist/middleware/request-context');
const { errorHandler } = require('../../dist/middleware/error-handler');
const Institution = require('../../dist/modules/institutions/institutions.model');
const {
  createInstitution,
  findInstitutionByEmail,
} = require('../../dist/modules/institutions/institutions.service');
const { deriveOtp } = require('../../dist/modules/auth/otp-code');
const context = useTestDatabase();
const settings = parseAuthenticationSettings(
  authenticationEnvironment(),
  'test',
  'synthetic-request-only-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaa',
);
const policies = createAuthenticationRateLimitPolicies(settings.policies);
const keys = createRateLimitKeys(settings.rateLimitKey, 'test');
const epoch = Date.parse('2035-01-01T00:00:00.000Z');
let clock = epoch;
const address = 'owner@college.invalid',
  ip = '192.0.2.100';
const browser = { origin: settings.browser.origins[0], 'x-unicon-client': 'web' };
const db = () => mongoose.connection.db;
const slots = () => db().collection(otpCollectionName);
const ledger = () => db().collection(deliveriesCollection);
const states = () => db().collection(stateCollectionName);
const quotas = () => db().collection(quotaCollectionName);
const row = (policy, kind, value) =>
  states().findOne({ _id: keys.key(policy.id, { kind, value }) });
const quota = () =>
  quotas().findOne({
    _id: keys.key(policies.otpHourly.id, { kind: 'global', value: 'application' }),
  });
const code = (expected) => (error) => error.errorCode === expected;
function make(options = {}) {
  const rate = createRateLimitService({
    connection: mongoose.connection,
    environment: 'test',
    pseudonymKey: settings.rateLimitKey,
    testClock: () => new Date(clock),
  });
  const fake = createFakeEmailAdapter('test');
  const challenges = createOtpChallengeService({
    connection: mongoose.connection,
    environment: 'test',
    keys: settings.otpKeys,
    pseudonymKey: settings.rateLimitKey,
    policies: settings.policies,
    rateLimits: rate,
    findInstitutionByEmail,
    testClock: () => new Date(clock),
  });
  const otpEmail = createOtpEmailService({
    connection: mongoose.connection,
    environment: 'test',
    settings,
    rateLimits: rate,
    challenges,
    adapter: options.adapter ?? fake.adapter,
    testClock: () => new Date(clock),
  });
  const service = createOtpRequestService({
    rateLimits: rate,
    policies,
    otpEmail: options.otpEmail ?? otpEmail,
  });
  const app = express();
  app.set('trust proxy', options.trustProxy ?? false);
  app.use(requestContext);
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });
  app.use(createBrowserCors(settings.browser));
  app.use('/api/auth', createOtpRequestRouter({ service, browser: settings.browser }));
  app.use(errorHandler);
  return { rate, fake, challenges, otpEmail, service, app };
}
async function reset() {
  clock = epoch;
  for (const name of [deliveriesCollection, otpCollectionName, quotaCollectionName, 'users'])
    await db().collection(name).deleteMany({});
  // Preserve the deployed-key commitment even in this run-owned disposable database.
  await states().deleteMany({ _id: { $ne: keys.binding.id } });
  await Institution.updateOne(
    { slug: 'synthetic-otp-request' },
    { $set: { registrationEnabled: true } },
  );
}
async function request(fixture, operation, input, headers = {}, remoteAddress = ip) {
  return dispatch(fixture.app, {
    method: 'POST',
    url: `/api/auth/${operation}`,
    headers: { ...browser, ...headers },
    body: JSON.stringify(input),
    remoteAddress,
  });
}
function otp(slot) {
  return deriveOtp(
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
}
before(
  async () => {
    await context.ready;
    await Institution.createCollection();
    await Institution.createIndexes();
    await createInstitution({
      name: 'Synthetic Request College',
      shortName: 'Request',
      slug: 'synthetic-otp-request',
      emailDomains: ['college.invalid'],
      registrationEnabled: true,
    });
    await ensureRateLimitIndexes(mongoose.connection);
    await ensureOtpIndexes(mongoose.connection);
    await ensureEmailIndexes(mongoose.connection);
  },
  { timeout: 20000 },
);

test('new request commits independent IP, slot and logical budget before sending; active request charges only IP/email GCRA', async () => {
  await reset();
  const fixture = make();
  const first = await request(fixture, 'request-code', { email: ` ${address.toUpperCase()} ` });
  assert.equal(first.status, 200);
  assert.equal(first.body.success, true);
  assert.deepEqual(
    Object.keys(first.body.data).sort(),
    ['challengeId', 'expiresAt', 'resendAvailableAt'].sort(),
  );
  const slot = await slots().findOne({ email: address }),
    before = await ledger().findOne({}),
    budget = await quota();
  assert.equal(before.status, 'accepted');
  assert.equal(budget.count, 1);
  assert.equal(fixture.fake.messages.size, 1);
  const repeated = await request(fixture, 'request-code', { email: address });
  assert.equal(repeated.status, 200);
  assert.deepEqual(repeated.body, first.body);
  const after = await slots().findOne({ email: address });
  for (const field of ['challengeId', 'expiresAt', 'failedAttempts', 'resendCount'])
    assert.deepEqual(after[field], slot[field]);
  assert.equal(await ledger().countDocuments(), 1);
  assert.equal((await quota()).count, 1);
  assert.equal(fixture.fake.messages.size, 1);
  assert.ok((await row(policies.requestCodeIp, 'ip', ip)).tatUnits);
  assert.ok((await row(policies.requestCodeEmail, 'email', address)).tatUnits);
  assert.equal(await db().collection('users').countDocuments(), 0);
  assert.equal(await db().collection('sessions').countDocuments(), 0);
});
test(
  '100 simultaneous IP requests admit exactly configured burst ten, independently of business/delivery outcomes',
  { timeout: 30000 },
  async () => {
    await reset();
    let delegated = 0;
    const stub = async () => {
      delegated++;
      return {
        challengeId: Buffer.alloc(32, 2).toString('base64url'),
        expiresAt: '2035-01-01T00:10:00.000Z',
        resendAvailableAt: '2035-01-01T00:01:00.000Z',
      };
    };
    const fixture = make({ otpEmail: { request: stub, resend: stub } });
    const results = await Promise.allSettled(
      Array.from({ length: 100 }, () => fixture.service.requestCode({ email: address }, ip)),
    );
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 10);
    const rejected = results.filter((result) => result.status === 'rejected');
    assert.equal(rejected.length, 90);
    // Under contention the bounded production coordinator may fail closed with 503.
    // Neither storage unavailability nor quota denial may reach the delegated operation.
    assert.ok(
      rejected.every(
        (result) =>
          (result.reason.errorCode === 'RATE_LIMIT_EXCEEDED' &&
            result.reason.retryAfterSeconds === 20) ||
          (result.reason.errorCode === 'AUTHENTICATION_UNAVAILABLE' &&
            result.reason.retryAfterSeconds === undefined),
      ),
    );
    const persisted = await row(policies.requestCodeIp, 'ip', ip);
    assert.equal(
      BigInt(persisted.tatUnits.toString()),
      BigInt(epoch) * BigInt(policies.requestCodeIp.requests) +
        BigInt(policies.requestCodeIp.periodMs) * BigInt(policies.requestCodeIp.burst),
    );
    assert.equal(await states().countDocuments({ _id: persisted._id }), 1);
    await assert.rejects(
      fixture.service.requestCode({ email: address }, ip),
      (error) => error.errorCode === 'RATE_LIMIT_EXCEEDED' && error.retryAfterSeconds === 20,
    );
    assert.equal(delegated, 10);
    assert.equal(await slots().countDocuments(), 0);
    await fixture.service.resendCode(
      { challengeId: Buffer.alloc(32, 2).toString('base64url') },
      ip,
    );
    assert.ok(await row(policies.resendCodeIp, 'ip', ip));
  },
);
test('concurrent real requests retain burst four/email, one slot/delivery and no implicit duplicate send', async () => {
  await reset();
  const fixture = make();
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, () => fixture.service.requestCode({ email: address }, ip)),
  );
  const successes = results.filter((item) => item.status === 'fulfilled');
  assert.equal(successes.length, 4);
  assert.ok(successes.every((item) => item.value.challengeId === successes[0].value.challengeId));
  assert.ok(
    results
      .filter((item) => item.status === 'rejected')
      .every((item) => item.reason.errorCode === 'RATE_LIMIT_EXCEEDED'),
  );
  assert.equal(await slots().countDocuments(), 1);
  assert.equal(await ledger().countDocuments(), 1);
  assert.equal((await quota()).count, 1);
  assert.equal(fixture.fake.messages.size, 1);
});
test('concurrent resends have one winner, preserve original OTP/expiry/attempts and roll back losing inner budgets', async () => {
  await reset();
  const fixture = make();
  const first = await fixture.service.requestCode({ email: address }, ip);
  const before = await slots().findOne({ challengeId: first.challengeId });
  // Existing lifecycle owns failed-attempt mutations; keep a nonzero counter to prove resend continuity.
  const wrong = otp(before) === '000000' ? '000001' : '000000';
  assert.equal((await fixture.challenges.verify(first.challengeId, wrong)).kind, 'rejected');
  clock += 60000;
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, () =>
      fixture.service.resendCode({ challengeId: first.challengeId }, ip),
    ),
  );
  assert.equal(results.filter((item) => item.status === 'fulfilled').length, 1);
  assert.ok(
    results
      .filter((item) => item.status === 'rejected')
      .every(
        (item) =>
          item.reason.errorCode === 'RATE_LIMIT_EXCEEDED' && item.reason.retryAfterSeconds === 60,
      ),
  );
  const after = await slots().findOne({ challengeId: first.challengeId });
  assert.equal(after.resendCount, 1);
  assert.equal(after.failedAttempts, 1);
  assert.deepEqual(after.expiresAt, before.expiresAt);
  assert.equal(otp(after), otp(before));
  const deliveries = await ledger().find({}).toArray();
  assert.equal(deliveries.length, 2);
  assert.notEqual(deliveries[0]._id, deliveries[1]._id);
  assert.notEqual(deliveries[0].attemptKey, deliveries[1].attemptKey);
  assert.equal((await quota()).count, 2);
  assert.equal(fixture.fake.messages.size, 2);
  assert.equal((await row(policies.otpSendingEmail, 'email', address)).arrivals.length, 2);
});
test('unsupported domain, stale handle and cooldown preserve committed IP admission without inner spending', async () => {
  await reset();
  const fixture = make();
  const unsupported = await request(fixture, 'request-code', {
    email: 'owner@unsupported.invalid',
  });
  assert.equal(unsupported.body.code, 'UNSUPPORTED_EMAIL_DOMAIN');
  assert.equal(await slots().countDocuments(), 0);
  assert.equal(await quotas().countDocuments(), 0);
  assert.ok(await row(policies.requestCodeIp, 'ip', ip));
  assert.equal(await row(policies.requestCodeEmail, 'email', 'owner@unsupported.invalid'), null);
  const unknown = await request(fixture, 'resend-code', {
    challengeId: Buffer.alloc(32, 7).toString('base64url'),
  });
  assert.equal(unknown.body.code, 'OTP_INVALID');
  assert.ok(await row(policies.resendCodeIp, 'ip', ip));
  const active = await fixture.service.requestCode({ email: address }, ip),
    before = await slots().findOne({ email: address }),
    quotasBefore = await quotas().find({}).sort({ _id: 1 }).toArray();
  const limited = await request(fixture, 'resend-code', { challengeId: active.challengeId });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers['retry-after'], '60');
  assert.deepEqual(await slots().findOne({ email: address }), before);
  assert.deepEqual(await quotas().find({}).sort({ _id: 1 }).toArray(), quotasBefore);
});
test('IP denial precedes all feature lookups, and equivalent direct forwarded identities share the real peer key', async (context) => {
  await reset();
  const fixture = make();
  // Real limiter, stubbed downstream isolates outer admissions without spending email/provider policies.
  const stub = async () => ({
    challengeId: Buffer.alloc(32, 3).toString('base64url'),
    expiresAt: '2035-01-01T00:10:00.000Z',
    resendAvailableAt: '2035-01-01T00:01:00.000Z',
  });
  const outer = make({ otpEmail: { request: stub, resend: stub } });
  for (let index = 0; index < 10; index++)
    assert.equal(
      (
        await request(
          outer,
          'request-code',
          { email: address },
          { 'x-forwarded-for': `198.51.100.${index + 1}` },
        )
      ).status,
      200,
    );
  const native = mongoose.mongo.Collection.prototype.aggregate;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'aggregate',
    function (...args) {
      assert.equal(
        [otpCollectionName, 'institutions', 'users'].includes(this.collectionName),
        false,
      );
      return native.apply(this, args);
    },
  );
  try {
    const denied = await request(
      fixture,
      'request-code',
      { email: address },
      { 'x-forwarded-for': '203.0.113.10' },
    );
    assert.equal(denied.status, 429);
    assert.equal(denied.headers['retry-after'], '20');
  } finally {
    hook.mock.restore();
  }
  assert.equal(await slots().countDocuments(), 0);
  assert.equal(await row(policies.requestCodeIp, 'ip', '203.0.113.10'), null);
});

test('failed/unknown delivery recovers only via active metadata request then deliberate same-code resend', async () => {
  for (const status of ['failed', 'unknown']) {
    await reset();
    let firstAttempt = true;
    const captured = createFakeEmailAdapter('test');
    const fixture = make({
      adapter: {
        kind: 'fake',
        send: async (message, id, admit) => {
          if (firstAttempt) {
            firstAttempt = false;
            assert.equal(await admit(), true);
            return { status, reason: status === 'failed' ? 'provider' : 'transport' };
          }
          return captured.adapter.send(message, id, admit);
        },
      },
    });
    const failed = await request(fixture, 'request-code', { email: address });
    assert.equal(failed.status, 503);
    assert.equal(failed.body.code, 'EMAIL_DELIVERY_UNAVAILABLE');
    assert.equal(failed.headers['retry-after'], undefined);
    const initial = await slots().findOne({ email: address }),
      initialDelivery = await ledger().findOne({});
    assert.equal(initialDelivery.status, status);
    assert.equal((await quota()).count, 1);
    const recovered = await request(fixture, 'request-code', { email: address });
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.data.challengeId, initial.challengeId);
    assert.equal(await ledger().countDocuments(), 1);
    assert.equal(captured.messages.size, 0);
    assert.equal((await quota()).count, 1);
    clock += 60000;
    const resent = await request(fixture, 'resend-code', { challengeId: initial.challengeId });
    assert.equal(resent.status, 200);
    assert.equal(resent.body.data.expiresAt, initial.expiresAt.toISOString());
    const after = await slots().findOne({ email: address });
    assert.equal(otp(after), otp(initial));
    assert.equal(after.resendCount, 1);
    assert.equal(after.failedAttempts, 0);
    assert.equal(await ledger().countDocuments(), 2);
    assert.equal(captured.messages.size, 1);
    assert.equal((await quota()).count, 2);
    assert.match([...captured.messages.values()][0].text, new RegExp(otp(initial)));
  }
});
test('parallel distinct sends preserve provider burst one: two logical commits but only one transport acceptance', async () => {
  await reset();
  const fixture = make();
  const results = await Promise.allSettled(
    ['a', 'b'].map((name) => fixture.service.requestCode({ email: `${name}@college.invalid` }, ip)),
  );
  assert.equal(results.filter((item) => item.status === 'fulfilled').length, 1);
  assert.equal(
    results.filter(
      (item) =>
        item.status === 'rejected' && item.reason.errorCode === 'EMAIL_DELIVERY_UNAVAILABLE',
    ).length,
    1,
  );
  assert.equal(await slots().countDocuments(), 2);
  assert.equal(await ledger().countDocuments(), 2);
  assert.equal((await quota()).count, 2);
  assert.equal(fixture.fake.messages.size, 1);
  assert.equal(await ledger().countDocuments({ status: 'failed', reason: 'admission' }), 1);
});
test('personal/class/total quota denial rolls back complete inner bundle and preserves typed Retry-After and outer debt', async () => {
  for (const kind of ['personal', 'class', 'total']) {
    await reset();
    const fixture = make();
    const policy = {
      personal: policies.otpSendingEmail,
      class: policies.otpHourly,
      total: policies.emailHourly,
    }[kind];
    const subject =
      kind === 'personal'
        ? { kind: 'email', value: address }
        : { kind: 'global', value: 'application' };
    for (let index = 0; index < policy.limit; index++)
      assert.equal((await fixture.rate.reserve([{ policy, subject }])).allowed, true);
    const before = await quotas().find({}).sort({ _id: 1 }).toArray();
    const response = await request(fixture, 'request-code', { email: address });
    assert.equal(response.status, 429);
    assert.equal(response.headers['retry-after'], '3600');
    assert.equal(response.body.code, 'RATE_LIMIT_EXCEEDED');
    assert.equal(await slots().countDocuments(), 0);
    assert.equal(await ledger().countDocuments(), 0);
    assert.deepEqual(await quotas().find({}).sort({ _id: 1 }).toArray(), before);
    assert.equal(await row(policies.requestCodeEmail, 'email', address), null);
    assert.ok(await row(policies.requestCodeIp, 'ip', ip));
    // Preserve existing precedence: inner budget denial can mask unsupported domain or locked/cooldown state.
    if (kind === 'class')
      assert.equal(
        (await request(fixture, 'request-code', { email: 'owner@unsupported.invalid' })).body.code,
        'RATE_LIMIT_EXCEEDED',
      );
  }
});
test('account states and disabled registration never affect request/resend and do not cause User reads or writes', async (context) => {
  for (const status of ['missing', 'active', 'incomplete', 'suspended', 'deleted']) {
    await reset();
    await Institution.updateOne(
      { slug: 'synthetic-otp-request' },
      { $set: { registrationEnabled: false } },
    );
    if (status !== 'missing')
      await db()
        .collection('users')
        .insertOne({
          _id: new mongoose.Types.ObjectId(),
          email: address,
          status: status === 'incomplete' ? 'active' : status,
          onboardingCompletedAt: status === 'incomplete' ? null : new Date(epoch - 1000),
        });
    const before = await db().collection('users').find({}).toArray();
    const hooks = ['findOne', 'find', 'aggregate', 'updateOne', 'insertOne'].map((method) => {
      const native = mongoose.mongo.Collection.prototype[method];
      return context.mock.method(mongoose.mongo.Collection.prototype, method, function (...args) {
        assert.notEqual(this.collectionName, 'users');
        return native.apply(this, args);
      });
    });
    try {
      const fixture = make();
      const response = await request(fixture, 'request-code', { email: address });
      assert.equal(response.status, 200);
      assert.equal(response.body.data.expiresAt, '2035-01-01T00:10:00.000Z');
      clock += 60000;
      const resend = await request(fixture, 'resend-code', {
        challengeId: response.body.data.challengeId,
      });
      assert.equal(resend.status, 200);
      assert.equal(resend.body.data.expiresAt, response.body.data.expiresAt);
      assert.equal((await quota()).count, 2);
    } finally {
      hooks.forEach((hook) => hook.mock.restore());
    }
    assert.deepEqual(await db().collection('users').find({}).toArray(), before);
  }
});
test('downstream business storage failure rolls back slot/ledger/inner limits without refunding outer IP', async (context) => {
  await reset();
  const fixture = make();
  const native = mongoose.mongo.Collection.prototype.insertOne;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'insertOne',
    async function (...args) {
      const result = await native.apply(this, args);
      if (this.collectionName === deliveriesCollection)
        throw new mongoose.mongo.MongoServerError({
          code: 8,
          errmsg: 'synthetic post-ledger storage failure',
        });
      return result;
    },
  );
  try {
    const response = await request(fixture, 'request-code', { email: address });
    assert.equal(response.body.code, 'AUTHENTICATION_UNAVAILABLE');
  } finally {
    hook.mock.restore();
  }
  assert.equal(await slots().countDocuments(), 0);
  assert.equal(await ledger().countDocuments(), 0);
  assert.equal(await quotas().countDocuments(), 0);
  assert.equal(await row(policies.requestCodeEmail, 'email', address), null);
  assert.ok(await row(policies.requestCodeIp, 'ip', ip));
  assert.equal(fixture.fake.messages.size, 0);
});
test('outer/inner commit ambiguity retries only the same commit; unresolved inner commit never sends', async (context) => {
  const start = mongoose.connection.startSession.bind(mongoose.connection);
  for (const target of ['outer', 'inner'])
    for (const mode of ['once', 'unresolved']) {
      await reset();
      const fixture = make();
      let sessionsStarted = 0,
        commits = 0;
      const hook = context.mock.method(mongoose.connection, 'startSession', async (...args) => {
        const session = await start(...args),
          position = ++sessionsStarted,
          commit = session.commitTransaction.bind(session);
        if (position === (target === 'outer' ? 1 : 2))
          session.commitTransaction = async () => {
            await commit();
            commits++;
            if (mode === 'unresolved' || commits === 1) {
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
        const response = await request(fixture, 'request-code', { email: address });
        assert.equal(response.status, mode === 'once' ? 200 : 503);
        if (mode === 'unresolved') assert.equal(response.body.code, 'AUTHENTICATION_UNAVAILABLE');
      } finally {
        hook.mock.restore();
      }
      assert.equal(commits, mode === 'once' ? 2 : 3);
      assert.ok(await row(policies.requestCodeIp, 'ip', ip));
      assert.equal(
        await slots().countDocuments(),
        target === 'outer' && mode === 'unresolved' ? 0 : 1,
      );
      assert.equal(fixture.fake.messages.size, mode === 'once' ? 1 : 0);
      if (target === 'inner' && mode === 'unresolved')
        assert.equal((await ledger().findOne({})).status, 'reserved');
    }
});
test('inner callback retry never doubles committed logical delivery or post-commit sending', async (context) => {
  await reset();
  const fixture = make();
  const native = mongoose.mongo.Collection.prototype.insertOne;
  let attempts = 0;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'insertOne',
    async function (...args) {
      const result = await native.apply(this, args);
      if (this.collectionName === deliveriesCollection && ++attempts === 1) {
        const error = new mongoose.mongo.MongoServerError({
          code: 112,
          errmsg: 'synthetic conflict',
        });
        error.addErrorLabel('TransientTransactionError');
        throw error;
      }
      return result;
    },
  );
  try {
    assert.equal((await request(fixture, 'request-code', { email: address })).status, 200);
  } finally {
    hook.mock.restore();
  }
  assert.equal(attempts, 2);
  assert.equal(await slots().countDocuments(), 1);
  assert.equal(await ledger().countDocuments(), 1);
  assert.equal((await quota()).count, 1);
  assert.equal(fixture.fake.messages.size, 1);
});
test('new service instances preserve limiter debt and lost-response metadata without replaying delivery', async () => {
  await reset();
  const initial = make();
  const first = await initial.service.requestCode({ email: address }, '::ffff:192.0.2.100');
  const fresh = make();
  assert.deepEqual(await fresh.service.requestCode({ email: address }, ip), first);
  assert.equal(fresh.fake.messages.size, 0);
  assert.equal(await ledger().countDocuments(), 1);
  for (let index = 2; index < 4; index++)
    assert.deepEqual(await fresh.service.requestCode({ email: address }, ip), first);
  assert.equal(fresh.fake.messages.size, 0);
  await assert.rejects(
    fresh.service.requestCode({ email: address }, ip),
    code('RATE_LIMIT_EXCEEDED'),
  );
  assert.equal((await quota()).count, 1);
  // Explicit resend uses independent IP policy and the original challenge, not implicit request replay.
  clock += 60000;
  const resent = await fresh.service.resendCode({ challengeId: first.challengeId }, ip);
  assert.equal(resent.challengeId, first.challengeId);
  assert.equal(resent.expiresAt, first.expiresAt);
});
test('HTTP validation/preflight spend no limiter capacity; explicit proxy configuration controls req.ip key', async () => {
  await reset();
  const fixture = make();
  const before = await states().find({}).toArray();
  for (const requestOptions of [
    { method: 'POST', headers: {}, body: '{"email":"owner@college.invalid"}' },
    { method: 'POST', headers: browser, body: '{invalid' },
    { method: 'POST', headers: browser, body: '{"email":"bad"}' },
    { method: 'POST', headers: { ...browser, 'content-type': 'text/plain' }, body: '{}' },
    { method: 'POST', headers: browser, body: JSON.stringify({ data: 'x'.repeat(9000) }) },
    {
      method: 'OPTIONS',
      headers: { origin: browser.origin, 'access-control-request-method': 'POST' },
    },
  ]) {
    const response = await dispatch(fixture.app, {
      url: '/api/auth/request-code',
      remoteAddress: ip,
      ...requestOptions,
    });
    assert.ok(response.status >= 400 || response.status === 204);
  }
  assert.deepEqual(await states().find({}).toArray(), before);
  assert.equal(await slots().countDocuments(), 0);
  const trusted = make({ trustProxy: ['127.0.0.1/32'] });
  assert.equal(
    (
      await request(
        trusted,
        'request-code',
        { email: address },
        { 'x-forwarded-for': '198.51.100.77' },
        '127.0.0.1',
      )
    ).status,
    200,
  );
  assert.ok(await row(policies.requestCodeIp, 'ip', '198.51.100.77'));
  assert.equal(await row(policies.requestCodeIp, 'ip', '127.0.0.1'), null);
});

test('locked, expired and replaced handles preserve lifecycle errors and cannot bypass shared budgets', async () => {
  await reset();
  const fixture = make();
  const first = await fixture.service.requestCode({ email: address }, ip);
  const initial = await slots().findOne({ challengeId: first.challengeId });
  const wrong = otp(initial) === '000000' ? '000001' : '000000';
  for (let index = 0; index < 5; index++)
    assert.equal((await fixture.challenges.verify(first.challengeId, wrong)).kind, 'rejected');
  const locked = await slots().findOne({ challengeId: first.challengeId });
  const denied = await request(fixture, 'resend-code', { challengeId: first.challengeId });
  assert.equal(denied.body.code, 'OTP_CHALLENGE_LOCKED');
  assert.equal(denied.headers['retry-after'], '300');
  assert.deepEqual(await slots().findOne({ challengeId: first.challengeId }), locked);
  assert.equal((await quota()).count, 1);
  // Exhausted inner sending policy takes precedence over a known locked handle; rollback preserves the lock.
  for (let index = 1; index < 10; index++)
    assert.equal(
      (
        await fixture.rate.reserve([
          { policy: policies.otpSendingEmail, subject: { kind: 'email', value: address } },
        ])
      ).allowed,
      true,
    );
  const masked = await request(fixture, 'resend-code', { challengeId: first.challengeId });
  assert.equal(masked.body.code, 'RATE_LIMIT_EXCEEDED');
  assert.equal(masked.headers['retry-after'], '3600');
  assert.deepEqual(await slots().findOne({ challengeId: first.challengeId }), locked);
  await reset();
  const fresh = make();
  const original = await fresh.service.requestCode({ email: address }, ip);
  clock += 600000;
  const expired = await request(fresh, 'resend-code', { challengeId: original.challengeId });
  assert.equal(expired.status, 410);
  assert.equal(expired.body.code, 'OTP_EXPIRED');
  assert.equal((await quota()).count, 1);
  const replacement = await fresh.service.requestCode({ email: address }, ip);
  assert.notEqual(replacement.challengeId, original.challengeId);
  const stale = await request(fresh, 'resend-code', { challengeId: original.challengeId });
  assert.equal(stale.body.code, 'OTP_INVALID');
  assert.equal((await quota()).count, 2);
  assert.equal(await slots().countDocuments(), 1);
});
test('active metadata retry charges email GCRA and reports its own Retry-After rather than resend cooldown', async () => {
  await reset();
  const fixture = make();
  const first = await request(fixture, 'request-code', { email: address });
  assert.equal(first.status, 200);
  for (let index = 1; index < 4; index++) {
    const retry = await request(fixture, 'request-code', { email: address });
    assert.equal(retry.status, 200);
    assert.deepEqual(retry.body.data, first.body.data);
  }
  const fifth = await request(fixture, 'request-code', { email: address });
  assert.equal(fifth.status, 429);
  assert.equal(fifth.body.code, 'RATE_LIMIT_EXCEEDED');
  assert.equal(fifth.headers['retry-after'], '240');
  clock += 239999;
  const beforeRefill = await request(fixture, 'request-code', { email: address });
  assert.equal(beforeRefill.status, 429);
  assert.equal(beforeRefill.headers['retry-after'], '1');
  clock += 1;
  const refilled = await request(fixture, 'request-code', { email: address });
  assert.equal(refilled.status, 200);
  assert.deepEqual(refilled.body.data, first.body.data);
  assert.equal(fixture.fake.messages.size, 1);
  assert.equal(await ledger().countDocuments(), 1);
  assert.equal((await quota()).count, 1);
  assert.equal(
    (await slots().findOne({ email: address })).challengeId,
    first.body.data.challengeId,
  );
});
