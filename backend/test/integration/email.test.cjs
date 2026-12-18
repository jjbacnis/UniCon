/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves durable send reservations, OTP consistency and security deduplication in the guarded replica set.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { authenticationEnvironment } = require('../support/authentication-config.cjs');
const { parseAuthenticationSettings } = require('../../dist/config/authentication');
const { authenticationPoliciesSchema } = require('../../dist/config/authentication-policies');
const { createRateLimitService } = require('../../dist/shared/rate-limit/rate-limit.service');
const {
  ensureRateLimitIndexes,
  stateCollectionName,
  quotaCollectionName,
} = require('../../dist/shared/rate-limit/rate-limit.model');
const { createRateLimitKeys } = require('../../dist/shared/rate-limit/rate-limit.keys');
const {
  createAuthenticationRateLimitPolicies,
} = require('../../dist/shared/rate-limit/rate-limit.policies');
const {
  ensureEmailIndexes,
  deliveriesCollection,
  securityEventsCollection,
} = require('../../dist/shared/email/email-delivery.model');
const { createEmailService } = require('../../dist/shared/email/email.service');
const { createFakeEmailAdapter } = require('../../dist/shared/email/fake-email-adapter');
const { createOtpEmailService } = require('../../dist/modules/auth/otp-email.service');
const { createOtpChallengeService } = require('../../dist/modules/auth/otp-challenge.service');
const {
  ensureOtpIndexes,
  otpCollectionName,
} = require('../../dist/modules/auth/otp-challenge.model');
const Institution = require('../../dist/modules/institutions/institutions.model');
const {
  createInstitution,
  findInstitutionByEmail,
} = require('../../dist/modules/institutions/institutions.service');
const { deriveOtp } = require('../../dist/modules/auth/otp-code');
const context = useTestDatabase();
const epoch = Date.parse('2035-01-01T00:00:00Z');
const settings = parseAuthenticationSettings(
  authenticationEnvironment(),
  'test',
  'synthetic-application-key-xxxxxxxxxxxxxxxxxxxx',
);
const policy = authenticationPoliciesSchema.parse({
  gcra: { requestCodeEmail: { requests: 100, periodSeconds: 3600, burst: 20 } },
});
let clock = epoch;
const db = () => mongoose.connection.db;
const ledger = () => db().collection(deliveriesCollection);
const events = () => db().collection(securityEventsCollection);
const slots = () => db().collection(otpCollectionName);
const limits = createAuthenticationRateLimitPolicies(policy);
const keys = createRateLimitKeys(settings.rateLimitKey, 'test');
const rate = createRateLimitService({
  connection: mongoose.connection,
  environment: 'test',
  pseudonymKey: settings.rateLimitKey,
  testClock: () => new Date(clock),
});
const base = {
  connection: mongoose.connection,
  environment: 'test',
  settings: { ...settings, policies: policy },
  rateLimits: rate,
  testClock: () => new Date(clock),
};
const make = (adapter = createFakeEmailAdapter('test').adapter) => {
  const challenges = createOtpChallengeService({
    connection: mongoose.connection,
    environment: 'test',
    keys: settings.otpKeys,
    pseudonymKey: settings.rateLimitKey,
    policies: policy,
    rateLimits: rate,
    findInstitutionByEmail,
    testClock: () => new Date(clock),
  });
  return createOtpEmailService({ ...base, challenges, adapter });
};
const security = (adapter = createFakeEmailAdapter('test').adapter) =>
  createEmailService({
    ...base,
    settings: settings.email,
    policies: policy,
    adapter,
    resolveOtpCode: async () => {
      throw new Error('not OTP');
    },
  });
const accepted = {
  kind: 'fake',
  send: async (_message, id, admit) =>
    (await admit())
      ? { status: 'accepted', providerId: `fake-${id}` }
      : { status: 'failed', reason: 'admission' },
};
const globalCounter = (limit) =>
  db()
    .collection(quotaCollectionName)
    .findOne({ _id: keys.key(limit.id, { kind: 'global', value: 'application' }) });
async function reset() {
  clock = epoch;
  for (const name of [
    deliveriesCollection,
    securityEventsCollection,
    otpCollectionName,
    stateCollectionName,
    quotaCollectionName,
  ])
    await db().collection(name).deleteMany({});
}
async function recordEvent(service, values = {}) {
  return rate.withTransaction((session) =>
    service.recordSecurityEventInTransaction(session, {
      userId: new mongoose.Types.ObjectId().toHexString(),
      sessionId: new mongoose.Types.ObjectId().toHexString(),
      kind: 'newSignIn',
      to: 'security@college.invalid',
      occurredAt: new Date(clock),
      browser: 'Synthetic Browser',
      os: 'Synthetic OS',
      ...values,
    }),
  );
}
before(
  async () => {
    await context.ready;
    await Institution.createCollection();
    await Institution.createIndexes();
    await createInstitution({
      name: 'Synthetic Mail College',
      shortName: 'Mail',
      slug: 'synthetic-mail',
      emailDomains: ['college.invalid'],
      registrationEnabled: true,
    });
    await ensureRateLimitIndexes(mongoose.connection);
    await ensureOtpIndexes(mongoose.connection);
    await ensureEmailIndexes(mongoose.connection);
    assert.equal(
      (await events().listIndexes().toArray()).find(
        (item) => item.name === 'security_session_kind_unique',
      ).unique,
      true,
    );
    await db().createCollection('_email_business_probe');
  },
  { timeout: 20000 },
);

test('concurrent first OTP requests create one slot/delivery and commit before provider call; repeat does not send', async () => {
  await reset();
  const fake = createFakeEmailAdapter('test');
  const service = make({
    kind: 'fake',
    send: async (...args) => {
      assert.equal(await ledger().countDocuments({ status: 'sending' }), 1);
      assert.equal(await slots().countDocuments({ state: 'ACTIVE' }), 1);
      return fake.adapter.send(...args);
    },
  });
  const results = await Promise.all(
    Array.from({ length: 6 }, () => service.request('same@college.invalid')),
  );
  assert.equal(new Set(results.map((item) => item.challengeId)).size, 1);
  assert.equal(fake.messages.size, 1);
  assert.equal(await ledger().countDocuments(), 1);
  assert.equal((await globalCounter(limits.emailHourly)).count, 1);
  assert.equal((await globalCounter(limits.otpHourly)).count, 1);
  assert.equal(await db().collection('users').countDocuments(), 0);
});

test('intentional resend has a new delivery identity but the same code and original expiry; rejected cooldown rolls budgets back', async () => {
  await reset();
  const fake = createFakeEmailAdapter('test'),
    service = make(fake.adapter);
  const first = await service.request('resend@college.invalid');
  await assert.rejects(
    service.resend(first.challengeId),
    (error) => error.errorCode === 'RATE_LIMIT_EXCEEDED',
  );
  assert.equal((await globalCounter(limits.emailHourly)).count, 1);
  clock += 60000;
  const resends = await Promise.allSettled(
    Array.from({ length: 6 }, () => service.resend(first.challengeId)),
  );
  assert.equal(resends.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(fake.messages.size, 2);
  const messages = [...fake.messages.values()];
  assert.equal(messages[0].html, messages[1].html);
  assert.equal(messages[0].text, messages[1].text);
  assert.equal((await slots().findOne()).expiresAt.toISOString(), first.expiresAt);
  assert.equal((await globalCounter(limits.emailHourly)).count, 2);
});

test('failed/unknown delivery preserves challenge, charges sending budget, stores no OTP and does not silently retry', async () => {
  for (const status of ['failed', 'unknown']) {
    await reset();
    let calls = 0;
    const service = make({
      kind: 'fake',
      send: async () => {
        calls++;
        return { status, reason: 'provider' };
      },
    });
    await assert.rejects(
      service.request('failure@college.invalid'),
      (error) => error.errorCode === 'EMAIL_DELIVERY_UNAVAILABLE',
    );
    const slot = await slots().findOne(),
      row = await ledger().findOne();
    const code = deriveOtp(
      { ...slot, institutionId: slot.institutionId.toHexString() },
      settings.otpKeys,
    );
    assert.equal(row.status, status);
    assert.equal(slot.state, 'ACTIVE');
    assert.equal(slot.failedAttempts, 0);
    assert.equal(slot.resendCount, 0);
    assert.equal((await globalCounter(limits.emailHourly)).count, 1);
    assert.doesNotMatch(JSON.stringify(row), /"code"|"html"|"text"|"apiKey"/);
    assert.ok(!JSON.stringify(row).includes(`"${code}"`));
    assert.equal((await service.request(slot.email)).challengeId, slot.challengeId);
    await service.email.deliver(row._id);
    assert.equal(calls, 1);
  }
});

test('email, slot and all quota reservations roll back on a later business error', async () => {
  await reset();
  const service = security();
  await assert.rejects(
    rate.withTransaction(async (session) => {
      const at = await service.reserveBudgetsInTransaction(
        session,
        'newSignIn',
        '000000000000000000000001',
      );
      await service.recordInTransaction(session, {
        to: 'rollback@college.invalid',
        reservedAt: at,
        content: {
          kind: 'newSignIn',
          securityEventId: '000000000000000000000002',
          occurredAt: at.toISOString(),
          browser: 'Browser',
          os: 'OS',
        },
      });
      await db().collection('_email_business_probe').insertOne({ synthetic: true }, { session });
      throw new Error('synthetic business failure');
    }),
  );
  assert.equal(await ledger().countDocuments(), 0);
  assert.equal(await db().collection(quotaCollectionName).countDocuments(), 0);
  assert.equal(await db().collection('_email_business_probe').countDocuments(), 0);
  const broken = make();
  const original = broken.email.recordInTransaction;
  // The OTP service closure resolves the same method at use time, so force a post-slot write failure.
  broken.email.recordInTransaction = async (...args) => {
    await original(...args);
    throw new Error('post-slot failure');
  };
  await assert.rejects(broken.request('slot-rollback@college.invalid'));
  assert.equal(await ledger().countDocuments(), 0);
  assert.equal(await slots().countDocuments(), 0);
  assert.equal(await db().collection(quotaCollectionName).countDocuments(), 0);
});

test('concurrent OTP sending cannot exceed 24/hour; 20 percent total capacity remains for security mail', async () => {
  await reset();
  const service = make(accepted);
  // Chunk below the bounded retry contention limit; each chunk still contains competing reservations.
  const results = [];
  for (let start = 0; start < 30; start += 5)
    results.push(
      ...(await Promise.allSettled(
        Array.from({ length: 5 }, (_, i) => service.request(`quota${start + i}@college.invalid`)),
      )),
    );
  assert.equal(await ledger().countDocuments(), 24);
  assert.equal((await globalCounter(limits.emailHourly)).count, 24);
  assert.equal((await globalCounter(limits.otpHourly)).count, 24);
  assert.equal(await slots().countDocuments(), 24);
  assert.equal(
    results.filter(
      (result) => result.status === 'rejected' && result.reason.errorCode === 'RATE_LIMIT_EXCEEDED',
    ).length,
    6,
  );
  const alerts = security(accepted);
  for (let i = 0; i < 6; i++) {
    clock += 1000;
    assert.equal((await alerts.sendSecurityEvent(await recordEvent(alerts))).status, 'accepted');
  }
  assert.equal((await globalCounter(limits.emailHourly)).count, 30);
  assert.equal((await globalCounter(limits.otpHourly)).count, 24);
  const denied = await alerts.sendSecurityEvent(await recordEvent(alerts));
  assert.ok(['unknown', 'suppressed'].includes(denied.status));
  assert.equal((await globalCounter(limits.emailHourly)).count, 30);
});

test('personal OTP quota persists through challenge replacement and security emails do not spend it', async () => {
  await reset();
  const service = make(accepted);
  for (let group = 0; group < 3; group++) {
    if (group) clock = epoch + group * 600001;
    const challenge = await service.request('personal@college.invalid');
    for (let resend = 0; resend < (group === 2 ? 1 : 3); resend++) {
      clock += 60000;
      await service.resend(challenge.challengeId);
    }
  }
  const current = await slots().findOne();
  clock += 60000;
  await assert.rejects(
    service.resend(current.challengeId),
    (error) => error.errorCode === 'RATE_LIMIT_EXCEEDED',
  );
  assert.equal(await ledger().countDocuments(), 10);
  const state = await db()
    .collection(stateCollectionName)
    .findOne({
      _id: keys.key(limits.otpSendingEmail.id, {
        kind: 'email',
        value: 'personal@college.invalid',
      }),
    });
  assert.equal(state.arrivals.length, 10);
  const snapshot = JSON.stringify(state.arrivals);
  clock += 1000;
  const alerts = security(accepted);
  await alerts.sendSecurityEvent(await recordEvent(alerts, { to: 'personal@college.invalid' }));
  assert.equal(
    JSON.stringify(
      (await db().collection(stateCollectionName).findOne({ _id: state._id })).arrivals,
    ),
    snapshot,
  );
});

test('Security events deduplicate Session+kind and concurrent delivery consumes one budget and one send', async () => {
  await reset();
  const fake = createFakeEmailAdapter('test'),
    alerts = security(fake.adapter);
  const input = {
    userId: new mongoose.Types.ObjectId().toHexString(),
    sessionId: new mongoose.Types.ObjectId().toHexString(),
  };
  const id = await recordEvent(alerts, input);
  assert.equal(await recordEvent(alerts, input), id);
  const outcomes = await Promise.all(Array.from({ length: 6 }, () => alerts.sendSecurityEvent(id)));
  assert.ok(outcomes.some((result) => result.status === 'accepted'));
  assert.equal(await events().countDocuments(), 1);
  assert.equal(await ledger().countDocuments(), 1);
  assert.equal(fake.messages.size, 1);
  assert.equal((await globalCounter(limits.emailHourly)).count, 1);
  assert.equal((await events().findOne()).category, 'Security');
});

test('security failure stays post-commit, per-user cap is five, events and ledger have 30-day cleanup', async () => {
  await reset();
  const alerts = security({
    kind: 'fake',
    send: async () => ({ status: 'failed', reason: 'provider' }),
  });
  const userId = new mongoose.Types.ObjectId().toHexString();
  for (let i = 0; i < 6; i++) {
    const id = await recordEvent(alerts, { userId });
    const outcome = await alerts.sendSecurityEvent(id);
    assert.ok(
      i < 5 ? outcome.status === 'failed' : ['unknown', 'suppressed'].includes(outcome.status),
    );
  }
  assert.equal(await events().countDocuments(), 6);
  assert.equal(await ledger().countDocuments(), 5);
  assert.equal((await globalCounter(limits.emailHourly)).count, 5);
  for (const row of await ledger().find().toArray())
    assert.equal(row.cleanupAt.getTime() - row.reservedAt.getTime(), 30 * 86400000);
  for (const row of await events().find().toArray())
    assert.equal(row.cleanupAt.getTime() - row.occurredAt.getTime(), 30 * 86400000);
});

test('expired reservation is suppressed with no provider call; sending after crash is never auto-reclaimed', async () => {
  await reset();
  let calls = 0;
  const alerts = security({
    kind: 'fake',
    send: async () => {
      calls++;
      return { status: 'unknown', reason: 'transport' };
    },
  });
  const deliveryId = await rate.withTransaction(async (session) => {
    const at = await alerts.reserveBudgetsInTransaction(
      session,
      'newSignIn',
      '000000000000000000000001',
    );
    return alerts.recordInTransaction(session, {
      to: 'expiry@college.invalid',
      reservedAt: at,
      content: {
        kind: 'newSignIn',
        securityEventId: '000000000000000000000002',
        occurredAt: at.toISOString(),
        browser: 'Browser',
        os: 'OS',
      },
    });
  });
  clock += 3600000;
  assert.equal((await alerts.deliver(deliveryId)).status, 'suppressed');
  assert.equal(calls, 0);
  await ledger().updateOne({ _id: deliveryId }, { $set: { status: 'sending' } });
  assert.equal((await alerts.deliver(deliveryId)).status, 'sending');
  assert.equal(calls, 0);
});

test('concurrent security event creation resolves one Session+kind identity with real unique indexes', async () => {
  await reset();
  const alerts = security();
  const input = {
    userId: new mongoose.Types.ObjectId().toHexString(),
    sessionId: new mongoose.Types.ObjectId().toHexString(),
  };
  const ids = await Promise.all(Array.from({ length: 6 }, () => recordEvent(alerts, input)));
  assert.equal(new Set(ids).size, 1);
  assert.equal(await events().countDocuments(), 1);
});

test('unknown commit retries only commit: confirmed outcome sends once, unresolved outcome never sends', async (context) => {
  const originalStart = mongoose.connection.startSession.bind(mongoose.connection);
  for (const unresolved of [false, true]) {
    await reset();
    let commits = 0;
    const fake = createFakeEmailAdapter('test');
    const service = make(fake.adapter);
    const mock = context.mock.method(mongoose.connection, 'startSession', async (...args) => {
      const session = await originalStart(...args);
      const commit = session.commitTransaction.bind(session);
      session.commitTransaction = async () => {
        await commit();
        commits++;
        if (unresolved || commits === 1) {
          const error = new mongoose.mongo.MongoServerError({
            code: 91,
            errmsg: 'synthetic unknown outcome',
          });
          error.addErrorLabel('UnknownTransactionCommitResult');
          throw error;
        }
      };
      return session;
    });
    try {
      if (unresolved)
        await assert.rejects(
          service.request('commit@college.invalid'),
          (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
        );
      else await service.request('commit@college.invalid');
    } finally {
      mock.mock.restore();
    }
    assert.equal(await ledger().countDocuments(), 1);
    assert.equal(await slots().countDocuments(), 1);
    assert.equal((await globalCounter(limits.emailHourly)).count, 1);
    assert.equal(fake.messages.size, unresolved ? 0 : 1);
    assert.equal((await ledger().findOne()).status, unresolved ? 'reserved' : 'accepted');
    assert.ok(commits >= 2);
  }
});

test('OTP request/reuse/resend reserve one complete limiter bundle before slot writes', async (context) => {
  await reset();
  const original = rate.reserveInTransaction.bind(rate);
  const bundles = [];
  const mock = context.mock.method(rate, 'reserveInTransaction', (session, requests) => {
    bundles.push(requests.map((request) => request.policy.id));
    return original(session, requests);
  });
  try {
    const service = make(accepted);
    const first = await service.request('ordering@college.invalid');
    assert.equal(bundles.length, 1);
    assert.equal(bundles[0].length, 8);
    assert.ok(bundles[0].includes(limits.requestCodeEmail.id));
    assert.ok(bundles[0].includes(limits.emailHourly.id));
    assert.ok(bundles[0].includes(limits.otpSendingEmail.id));
    bundles.length = 0;
    await service.request('ordering@college.invalid');
    assert.deepEqual(bundles, [[limits.requestCodeEmail.id]]);
    bundles.length = 0;
    clock += 60000;
    await service.resend(first.challengeId);
    assert.equal(bundles.length, 1);
    assert.equal(bundles[0].length, 7);
  } finally {
    mock.mock.restore();
  }
});

test('expiry between read-only classification and reservation retries without creating an unsent replacement', async (context) => {
  await reset();
  const service = make(accepted);
  const first = await service.request('classification@college.invalid');
  clock += 599999;
  const original = rate.reserveInTransaction.bind(rate);
  let crossed = false;
  const mock = context.mock.method(rate, 'reserveInTransaction', (session, requests) => {
    if (!crossed) {
      crossed = true;
      clock += 2;
    }
    return original(session, requests);
  });
  try {
    const replacement = await service.request('classification@college.invalid');
    assert.notEqual(replacement.challengeId, first.challengeId);
    assert.equal(await ledger().countDocuments(), 2);
    assert.equal((await globalCounter(limits.emailHourly)).count, 2);
    assert.equal((await globalCounter(limits.otpHourly)).count, 2);
    assert.equal((await slots().findOne()).challengeId, replacement.challengeId);
  } finally {
    mock.mock.restore();
  }
});

test('current burst-one provider admission accepts one simultaneous send and fails the other without refunds', async () => {
  await reset();
  const fake = createFakeEmailAdapter('test'),
    service = make(fake.adapter);
  const outcomes = await Promise.allSettled([
    service.request('burst-a@college.invalid'),
    service.request('burst-b@college.invalid'),
  ]);
  assert.equal(outcomes.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(fake.messages.size, 1);
  assert.equal(await ledger().countDocuments({ status: 'accepted' }), 1);
  assert.equal(await ledger().countDocuments({ status: 'failed', reason: 'admission' }), 1);
  assert.equal((await globalCounter(limits.emailHourly)).count, 2);
});
