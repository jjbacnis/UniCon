/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies limiter math, pseudonyms and bounded transaction outcomes without sockets or a database.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const {
  evaluateGcra,
  retryAfterSeconds,
  maximumDateMs,
} = require('../dist/shared/rate-limit/gcra');
const {
  evaluateRolling,
  evaluateCooldown,
  evaluateQuota,
  utcPeriod,
  logicalTime,
} = require('../dist/shared/rate-limit/rate-limit.algorithms');
const { canonicalIp, createRateLimitKeys } = require('../dist/shared/rate-limit/rate-limit.keys');
const {
  createAuthenticationRateLimitPolicies,
} = require('../dist/shared/rate-limit/rate-limit.policies');
const { authenticationPoliciesSchema } = require('../dist/config/authentication-policies');
const { createRateLimitService } = require('../dist/shared/rate-limit/rate-limit.service');
const {
  MongoRateLimitStore,
  RateLimitStorageError,
} = require('../dist/shared/rate-limit/mongo-rate-limit.store');
const { ApplicationError } = require('../dist/shared/errors');
const secret = 'synthetic-rate-key-only-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const base = Date.parse('2035-01-01T00:00:00Z');
const policy = { id: 'synthetic.gcra', algorithm: 'gcra', requests: 5, periodMs: 1000, burst: 5 };
const requests = [{ policy, subject: { kind: 'email', value: 'synthetic@college.invalid' } }];

test('GCRA accepts exactly B simultaneous arrivals and honors refill/fully rested boundaries', () => {
  let tat;
  for (let index = 0; index < 5; index++) {
    const result = evaluateGcra(base, tat, policy);
    assert.equal(result.allowed, true);
    tat = result.nextTatUnits;
  }
  assert.deepEqual(evaluateGcra(base, tat, policy), { allowed: false, retryAfterMs: 200 });
  assert.equal(evaluateGcra(base + 199, tat, policy).allowed, false);
  assert.equal(evaluateGcra(base + 200, tat, policy).allowed, true);
  let rested = tat;
  for (let index = 0; index < 5; index++) {
    const result = evaluateGcra(base + 1000, rested, policy);
    assert.equal(result.allowed, true);
    rested = result.nextTatUnits;
  }
});

test('fractional GCRA intervals accumulate exact scaled integers at large epoch timestamps', () => {
  const fractional = { requests: 7, periodMs: 1000, burst: 10000 };
  let tat;
  for (let index = 0; index < 10000; index++)
    tat = evaluateGcra(base, tat, fractional).nextTatUnits;
  assert.equal(tat, BigInt(base) * 7n + 10000n * 1000n);
  const denied = evaluateGcra(base, tat, fractional);
  assert.equal(denied.allowed, false);
  assert.equal(denied.retryAfterMs, 143);
  assert.equal(evaluateGcra(base + 142, tat, fractional).allowed, false);
  assert.equal(evaluateGcra(base + 143, tat, fractional).allowed, true);
});

test('Retry-After rounds up, never zero, and unsupported time horizons fail closed', () => {
  for (const [ms, seconds] of [
    [0, 1],
    [1, 1],
    [999, 1],
    [1000, 1],
    [1001, 2],
  ])
    assert.equal(retryAfterSeconds(ms), seconds);
  assert.throws(
    () => retryAfterSeconds(32 * 86400000),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
  assert.throws(() => evaluateGcra(maximumDateMs, undefined, policy));
});

test('rolling limits are strict and expire entries at the exact cutoff, unlike GCRA averages', () => {
  assert.deepEqual(evaluateRolling(999, [0, 100], 2, 1000), { allowed: false, retryAfterMs: 1 });
  assert.deepEqual(evaluateRolling(1000, [0, 100], 2, 1000), {
    allowed: true,
    arrivals: [100, 1000],
    endsAt: 2000,
  });
  assert.equal(evaluateRolling(1099, [100, 1000], 2, 1000).allowed, false);
  assert.equal(evaluateRolling(1100, [100, 1000], 2, 1000).allowed, true);
});

test('logical time clamps small backward movement and rejects excessive rollback', () => {
  assert.equal(logicalTime(base - 1, [base], 5000), base);
  assert.equal(logicalTime(base, [base + 5000, base + 20], 5000), base + 5000);
  assert.throws(
    () => logicalTime(base, [base + 5001], 5000),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
  assert.throws(() => logicalTime(NaN, [], 5000));
});

test('cooldowns and UTC hour/day/month counters have exact boundaries including leap months', () => {
  assert.deepEqual(evaluateCooldown(99, 100, 10), { allowed: false, retryAfterMs: 1 });
  assert.deepEqual(evaluateCooldown(100, 100, 10), { allowed: true, untilMs: 110 });
  const leap = Date.parse('2036-02-29T23:59:59.999Z');
  assert.deepEqual(utcPeriod(leap, 'month'), {
    startMs: Date.parse('2036-02-01T00:00:00Z'),
    endMs: Date.parse('2036-03-01T00:00:00Z'),
  });
  for (const period of ['hour', 'day', 'month']) {
    const end = utcPeriod(base, period).endMs;
    assert.equal(evaluateQuota(end - 1, 1, end, 1, period).allowed, false);
    assert.equal(evaluateQuota(end, 1, end, 1, period).count, 1);
  }
  assert.equal(
    utcPeriod(Date.parse('2035-12-31T23:59:59Z'), 'month').endMs,
    Date.parse('2036-01-01T00:00:00Z'),
  );
});

test('keys reuse email normalization, preserve aliases, separate policy/type/environment and hide identity', () => {
  const keys = createRateLimitKeys(secret, 'test');
  const email = { kind: 'email', value: ' A.B+Tag@SYNTHETIC.INVALID ' };
  const key = keys.key('request.email', email);
  assert.equal(
    key,
    keys.key('request.email', { kind: 'email', value: 'a.b+tag@synthetic.invalid' }),
  );
  assert.notEqual(
    key,
    keys.key('request.email', { kind: 'email', value: 'ab+tag@synthetic.invalid' }),
  );
  assert.notEqual(key, keys.key('other.email', email));
  assert.notEqual(key, createRateLimitKeys(secret, 'development').key('request.email', email));
  assert.match(key, /^rl:v1:[a-f0-9]{64}$/);
  assert.equal(key.includes('synthetic'), false);
  assert.equal(
    keys.key('entity', { kind: 'session', value: 'a'.repeat(24) }) ===
      keys.key('entity', { kind: 'user', value: 'a'.repeat(24) }),
    false,
  );
  assert.throws(() => keys.key('request.email', { kind: 'email', value: 'a@synthetic.invalid\n' }));
});

test('IP canonicalization handles compressed/expanded/mapped IPv6 and rejects header-like input', () => {
  assert.equal(canonicalIp('2001:0DB8:0:0:0:0:0:1'), '2001:db8::1');
  assert.equal(canonicalIp('::ffff:192.0.2.1'), '192.0.2.1');
  assert.equal(canonicalIp('::FFFF:C000:0201'), '192.0.2.1');
  const keys = createRateLimitKeys(secret, 'test');
  assert.equal(
    keys.key('ip', { kind: 'ip', value: '192.0.2.1' }),
    keys.key('ip', { kind: 'ip', value: '::ffff:c000:201' }),
  );
  for (const value of [
    undefined,
    '',
    '192.0.2.1, 10.0.0.1',
    ' 192.0.2.1',
    '192.0.2.1:80',
    '127.1',
    '192.000.2.1',
    'fe80::1%eth0',
  ])
    assert.throws(() => canonicalIp(value));
});

test('authentication policy adapter preserves reviewed rates, windows and total/OTP quota separation', () => {
  const result = createAuthenticationRateLimitPolicies(authenticationPoliciesSchema.parse({}));
  assert.deepEqual(result.requestCodeEmail, {
    id: 'request-code.email',
    algorithm: 'gcra',
    requests: 15,
    periodMs: 3600000,
    burst: 4,
  });
  assert.equal(result.otpSendingEmail.limit, 10);
  assert.equal(result.securitySendingUser.limit, 5);
  assert.equal(result.emailHourly.limit, 30);
  assert.equal(result.otpHourly.limit, 24);
  assert.equal(result.emailMonthly.limit, 2700);
  assert.equal(result.otpMonthly.limit, 2160);
});

function harness(context, overrides = {}, options = {}) {
  const calls = { work: 0, reserve: 0, commits: 0, aborts: 0, ended: 0 };
  const session = {
    active: false,
    inTransaction() {
      return this.active;
    },
    startTransaction() {
      this.active = true;
    },
    async commitTransaction() {
      calls.commits++;
      this.active = false;
    },
    async abortTransaction() {
      calls.aborts++;
      this.active = false;
    },
    async endSession() {
      calls.ended++;
    },
  };
  Object.assign(session, overrides);
  context.mock.method(MongoRateLimitStore.prototype, 'ready', async () => {});
  const handlers = {
    reserve: async () => {
      calls.reserve++;
      return new Date(base);
    },
  };
  context.mock.method(MongoRateLimitStore.prototype, 'reserveInTransaction', (...args) =>
    handlers.reserve(...args),
  );
  const service = createRateLimitService({
    connection: { startSession: async () => session },
    environment: 'test',
    pseudonymKey: secret,
    ...options,
  });
  return { service, calls, session, handlers };
}
function driverError(label) {
  const error = new mongoose.mongo.MongoServerError({
    code: 91,
    errmsg: 'synthetic-sensitive-driver-sentinel',
  });
  error.addErrorLabel(label);
  return error;
}

test('unknown commit retries only commit, never reservation or business callback', async (context) => {
  let tries = 0;
  const { service, calls, session } = harness(context, {
    async commitTransaction() {
      calls.commits++;
      if (tries++ === 0) throw driverError('UnknownTransactionCommitResult');
      this.active = false;
    },
  });
  const value = await service.withReservations(requests, async () => {
    calls.work++;
    return 'committed';
  });
  assert.equal(value, 'committed');
  assert.equal(calls.work, 1);
  assert.equal(calls.reserve, 1);
  assert.equal(calls.commits, 2);
  assert.equal(calls.ended, 1);
  assert.equal(session.inTransaction(), false);
});

test('unresolved commit fails closed without replaying the callback', async (context) => {
  const { service, calls } = harness(context, {
    async commitTransaction() {
      calls.commits++;
      throw driverError('UnknownTransactionCommitResult');
    },
  });
  await assert.rejects(
    service.withReservations(requests, async () => {
      calls.work++;
    }),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE' && error.cause === undefined,
  );
  assert.equal(calls.work, 1);
  assert.equal(calls.commits, 3);
  assert.equal(calls.reserve, 1);
});

test('known transient transaction errors retry with a fresh transaction and a bounded attempt count', async (context) => {
  const { service, calls, handlers } = harness(
    context,
    {},
    { operational: { maxTransactionAttempts: 2 } },
  );
  handlers.reserve = async () => {
    calls.reserve++;
    throw new RateLimitStorageError(true);
  };
  await assert.rejects(
    service.withReservations(requests, async () => {
      calls.work++;
    }),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
  assert.equal(calls.reserve, 2);
  assert.equal(calls.work, 0);
  assert.equal(calls.commits, 0);
});

test('caller-owned rejection aborts the session and cannot be silently committed as partial spending', async (context) => {
  const { service, session, calls, handlers } = harness(context);
  session.startTransaction();
  handlers.reserve = async () => {
    throw new ApplicationError('RATE_LIMIT_EXCEEDED', { retryAfterSeconds: 2 });
  };
  await assert.rejects(
    service.reserveInTransaction(session, requests),
    (error) => error.errorCode === 'RATE_LIMIT_EXCEEDED',
  );
  assert.equal(calls.aborts, 1);
  assert.equal(session.inTransaction(), false);
  assert.equal(calls.commits, 0);
});

test('duplicate keys, invalid policies, production test clocks and unsafe operational settings fail before I/O', async (context) => {
  const { service, calls } = harness(context);
  await assert.rejects(
    service.reserve([...requests, ...requests]),
    (error) => error.errorCode === 'INTERNAL_ERROR',
  );
  await assert.rejects(service.reserve([{ ...requests[0], policy: { ...policy, requests: 0 } }]));
  assert.equal(calls.reserve, 0);
  assert.throws(() =>
    createRateLimitService({
      connection: {},
      environment: 'production',
      pseudonymKey: secret,
      testClock: () => new Date(base),
    }),
  );
  assert.throws(() =>
    createRateLimitService({
      connection: {},
      environment: 'test',
      pseudonymKey: secret,
      operational: { cleanupGraceMs: 1, maxClockRollbackMs: 100 },
    }),
  );
});

test('an unlabelled first-key duplicate is explicitly retryable and exposes no raw driver error', async (context) => {
  context.mock.method(MongoRateLimitStore.prototype, 'ready', async () => {});
  let aborted = 0;
  const duplicate = new mongoose.mongo.MongoServerError({
    code: 11000,
    errmsg: 'synthetic-duplicate-driver-sentinel',
  });
  const connection = {
    readyState: 1,
    db: {
      collection: () => ({
        findOne: async () => null,
        insertOne: async () => {
          throw duplicate;
        },
      }),
    },
  };
  const service = createRateLimitService({ connection, environment: 'test', pseudonymKey: secret });
  const session = {
    active: true,
    inTransaction() {
      return this.active;
    },
    async abortTransaction() {
      aborted++;
      this.active = false;
    },
  };
  await assert.rejects(
    service.reserveInTransaction(session, requests),
    (error) =>
      error instanceof RateLimitStorageError &&
      error.retryable &&
      error.errorCode === 'AUTHENTICATION_UNAVAILABLE' &&
      error.cause === undefined &&
      !error.message.includes('sentinel'),
  );
  assert.equal(aborted, 1);
});

test('check-only mode is restricted to rolling guards and uses the same canonical key', async (context) => {
  const { service, calls, handlers } = harness(context);
  await assert.rejects(
    service.reserve([{ ...requests[0], mode: 'check' }]),
    (error) => error.errorCode === 'INTERNAL_ERROR',
  );
  assert.equal(calls.reserve, 0);
  let captured;
  handlers.reserve = async (_session, prepared) => {
    captured = prepared;
    return new Date(base);
  };
  const policy = { id: 'check.only', algorithm: 'rolling', limit: 15, windowMs: 3600000 };
  await service.reserve([{ policy, subject: requests[0].subject, mode: 'check' }]);
  const checkedKey = captured[0].key;
  assert.equal(captured[0].mode, 'check');
  await service.reserve([{ policy, subject: requests[0].subject }]);
  assert.equal(captured[0].key, checkedKey);
});
