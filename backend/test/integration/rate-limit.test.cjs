/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves limiter atomicity, persistent timing, quota safety and bundle rollback in an owned replica set.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const mongoose = require('mongoose');
const { spawn } = require('node:child_process');
const { resolve } = require('node:path');
const { childEnvironment } = require('../support/docker.cjs');
const { useTestDatabase } = require('../support/database.cjs');
const { createRateLimitService } = require('../../dist/shared/rate-limit/rate-limit.service');
const {
  ensureRateLimitIndexes,
  stateCollectionName,
  quotaCollectionName,
} = require('../../dist/shared/rate-limit/rate-limit.model');
const { createRateLimitKeys } = require('../../dist/shared/rate-limit/rate-limit.keys');
const { authenticationPoliciesSchema } = require('../../dist/config/authentication-policies');
const {
  createAuthenticationRateLimitPolicies,
} = require('../../dist/shared/rate-limit/rate-limit.policies');
const { ApplicationError } = require('../../dist/shared/errors');
const context = useTestDatabase();
const secret = 'synthetic-rate-key-only-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const epoch = Date.parse('2035-01-01T00:00:00Z');
const keys = createRateLimitKeys(secret, 'test');
const subject = { kind: 'global', value: 'application' };
const gcra = (id, extra = {}) => ({
  id,
  algorithm: 'gcra',
  requests: 5,
  periodMs: 1000,
  burst: 5,
  ...extra,
});
const request = (policy) => ({ policy, subject });
function fixture(extra = {}) {
  const clock = { now: epoch };
  const service = createRateLimitService({
    connection: context.mongoose.connection,
    environment: 'test',
    pseudonymKey: secret,
    testClock: () => new Date(clock.now),
    ...extra,
  });
  return { clock, service };
}
const states = () => context.mongoose.connection.db.collection(stateCollectionName);
const quotas = () => context.mongoose.connection.db.collection(quotaCollectionName);
const state = (policy) => states().findOne({ _id: keys.key(policy.id, subject) });

before(
  async () => {
    await context.ready;
    await ensureRateLimitIndexes(context.mongoose.connection);
    for (const collection of [states(), quotas()]) {
      const indexes = await collection.listIndexes().toArray();
      assert.equal(indexes.find((index) => index.name === 'limiter_cleanup').expireAfterSeconds, 0);
      assert.ok(indexes.find((index) => index.name === '_id_'));
    }
    await context.mongoose.connection.db.createCollection('_limiter_business_probe');
  },
  { timeout: 15000 },
);

test(
  '100 concurrent first-key reservations at frozen time admit exactly five, without storage failures',
  { timeout: 30000 },
  async () => {
    const { service } = fixture();
    const policy = gcra('race.five');
    const settled = await Promise.allSettled(
      Array.from({ length: 100 }, () => service.reserve([request(policy)])),
    );
    const rejected = settled.filter((item) => item.status === 'rejected');
    assert.equal(
      rejected.length,
      0,
      JSON.stringify({ retryable: rejected.map((item) => item.reason.retryable) }),
    );
    const results = settled.map((item) => item.value);
    assert.equal(results.filter((result) => result.allowed).length, 5);
    assert.equal(results.filter((result) => !result.allowed).length, 95);
    const stored = await state(policy);
    assert.equal(BigInt(stored.tatUnits.toString()), BigInt(epoch) * 5n + 5000n);
    assert.ok(stored.cleanupAt.getTime() > epoch + 1000);
    assert.equal(await states().countDocuments({ _id: stored._id }), 1);
  },
);

test(
  'fractional GCRA pipelines match exact rational math and interval boundaries',
  { timeout: 15000 },
  async () => {
    const { service, clock } = fixture();
    const policy = gcra('fractional.boundary', { requests: 7, burst: 3 });
    for (let index = 0; index < 3; index++)
      assert.equal((await service.reserve([request(policy)])).allowed, true);
    assert.deepEqual(await service.reserve([request(policy)]), {
      allowed: false,
      retryAfterSeconds: 1,
    });
    clock.now += 142;
    assert.equal((await service.reserve([request(policy)])).allowed, false);
    clock.now++;
    assert.equal((await service.reserve([request(policy)])).allowed, true);
    assert.equal(BigInt((await state(policy)).tatUnits.toString()), BigInt(epoch) * 7n + 4000n);
  },
);

test(
  'strict rolling reservations remain bounded under concurrency and prune exactly at cutoff',
  { timeout: 15000 },
  async () => {
    const { service, clock } = fixture();
    const policy = { id: 'rolling.concurrent', algorithm: 'rolling', limit: 3, windowMs: 1000 };
    const results = await Promise.all(
      Array.from({ length: 25 }, () => service.reserve([request(policy)])),
    );
    assert.equal(results.filter((result) => result.allowed).length, 3);
    assert.equal((await state(policy)).arrivals.length, 3);
    clock.now += 999;
    assert.equal((await service.reserve([request(policy)])).allowed, false);
    clock.now++;
    assert.equal((await service.reserve([request(policy)])).allowed, true);
    assert.deepEqual((await state(policy)).arrivals, [new Date(clock.now)]);
  },
);

test(
  'inner denial rolls back all keys; independently accepted outer IP budget stays spent',
  { timeout: 15000 },
  async () => {
    const { service } = fixture();
    const short = { id: 'bundle.short', algorithm: 'cooldown', durationMs: 3000 };
    const long = { id: 'bundle.long', algorithm: 'cooldown', durationMs: 7000 };
    const fresh = gcra('bundle.fresh');
    const outer = request(gcra('bundle.outer', { burst: 1 }));
    assert.equal((await service.reserve([outer])).allowed, true);
    await service.reserve([request(short), request(long)]);
    const before = await states()
      .find({ _id: { $in: [keys.key(short.id, subject), keys.key(long.id, subject)] } })
      .sort({ _id: 1 })
      .toArray();
    assert.deepEqual(await service.reserve([request(long), request(fresh), request(short)]), {
      allowed: false,
      retryAfterSeconds: 7,
    });
    assert.equal(await state(fresh), null);
    assert.deepEqual(
      await states()
        .find({ _id: { $in: before.map((value) => value._id) } })
        .sort({ _id: 1 })
        .toArray(),
      before,
    );
    assert.equal((await service.reserve([outer])).allowed, false);
  },
);

test(
  'business rollback and caller-owned rejection cannot commit partial reservations or business writes',
  { timeout: 15000 },
  async () => {
    const { service } = fixture();
    const business = context.mongoose.connection.db.collection('_limiter_business_probe');
    const rollback = gcra('business.rollback');
    await assert.rejects(
      service.withReservations([request(rollback)], async ({ session }) => {
        await business.insertOne({ _id: 'rolled-back' }, { session });
        throw new ApplicationError('INTERNAL_ERROR');
      }),
      (error) => error.errorCode === 'INTERNAL_ERROR',
    );
    assert.equal(await state(rollback), null);
    assert.equal(await business.findOne({ _id: 'rolled-back' }), null);
    const blocked = { id: 'business.blocked', algorithm: 'cooldown', durationMs: 10000 };
    await service.reserve([request(blocked)]);
    const session = await context.mongoose.startSession();
    try {
      session.startTransaction();
      await business.insertOne({ _id: 'caller-rollback' }, { session });
      await assert.rejects(
        service.reserveInTransaction(session, [request(blocked)]),
        (error) => error.errorCode === 'RATE_LIMIT_EXCEEDED',
      );
      assert.equal(session.inTransaction(), false);
      await assert.rejects(session.commitTransaction());
      assert.equal(await business.findOne({ _id: 'caller-rollback' }), null);
    } finally {
      await session.endSession();
    }
  },
);

test(
  'UTC hour/day/month quotas roll forward atomically, including leap month boundary',
  { timeout: 15000 },
  async () => {
    const { service, clock } = fixture();
    clock.now = Date.parse('2036-02-29T23:59:59.999Z');
    const policies = ['hour', 'day', 'month'].map((period) => ({
      id: `calendar.${period}`,
      algorithm: 'quota',
      limit: 1,
      period,
    }));
    const operations = policies.map(request);
    assert.equal((await service.reserve(operations)).allowed, true);
    const results = await Promise.all(
      Array.from({ length: 10 }, () => service.reserve(operations)),
    );
    assert.ok(results.every((result) => !result.allowed));
    clock.now++;
    assert.equal((await service.reserve(operations)).allowed, true);
    for (const policy of policies) {
      const stored = await quotas().findOne({ _id: keys.key(policy.id, subject) });
      assert.equal(stored.count, 1);
      assert.equal(stored.periodStart.getTime(), clock.now);
      assert.ok(stored.cleanupAt.getTime() > stored.periodEnd.getTime());
    }
  },
);

test(
  'small clock rollback is conservative and excessive rollback fails closed without spending',
  { timeout: 15000 },
  async () => {
    const { service, clock } = fixture();
    const policy = gcra('clock.rollback', { requests: 1, burst: 1 });
    await service.reserve([request(policy)]);
    const before = await state(policy);
    clock.now -= 2;
    assert.deepEqual(await service.reserve([request(policy)]), {
      allowed: false,
      retryAfterSeconds: 2,
    });
    assert.deepEqual(await state(policy), before);
    clock.now = epoch - 5001;
    await assert.rejects(
      service.reserve([request(policy)]),
      (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
    );
    clock.now = epoch + 1000;
    assert.equal((await service.reserve([request(policy)])).allowed, true);
  },
);

test(
  'delayed TTL cleanup is not expiration authority and recreated services keep restrictions',
  { timeout: 15000 },
  async () => {
    const { service, clock } = fixture();
    const policy = gcra('restart.persistence', { requests: 1, burst: 1 });
    await service.reserve([request(policy)]);
    const restarted = createRateLimitService({
      connection: context.mongoose.connection,
      environment: 'test',
      pseudonymKey: secret,
      testClock: () => new Date(clock.now),
    });
    assert.equal((await restarted.reserve([request(policy)])).allowed, false);
    clock.now += 5000;
    const prior = await state(policy);
    assert.ok(prior);
    assert.equal((await restarted.reserve([request(policy)])).allowed, true);
    assert.equal((await state(policy))._id, prior._id);
  },
);

for (const { name, policyKey, previousRates, target, expected } of [
  {
    name: 'refresh IP 120-to-300',
    policyKey: 'refreshIp',
    previousRates: { requests: 120 },
    target: { kind: 'ip', value: '198.51.100.231' },
    expected: { requests: 300, periodMs: 60000, burst: 20 },
  },
  {
    name: 'request email 5/B2-to-15/B4',
    policyKey: 'requestCodeEmail',
    previousRates: { requests: 5, burst: 2 },
    target: { kind: 'email', value: 'transition@college.invalid' },
    expected: { requests: 15, periodMs: 3600000, burst: 4 },
  },
])
  test(
    `${name} transition preserves key binding and fails closed until the persisted cleanup horizon`,
    { timeout: 15000 },
    async () => {
      const { createHash } = require('node:crypto');
      const { service, clock } = fixture();
      const changed = createAuthenticationRateLimitPolicies(authenticationPoliciesSchema.parse({}))[
        policyKey
      ];
      const previous = { ...changed, ...previousRates };
      const id = keys.key(previous.id, target);
      assert.equal(changed.requests, expected.requests);
      assert.equal(changed.periodMs, expected.periodMs);
      assert.equal(changed.burst, expected.burst);
      assert.equal(keys.key(changed.id, target), id);
      const read = () => states().findOne({ _id: id });
      for (let index = 0; index < previous.burst; index++)
        assert.equal(
          (await service.reserve([{ policy: previous, subject: target }])).allowed,
          true,
        );
      assert.equal((await service.reserve([{ policy: previous, subject: target }])).allowed, false);
      const before = await read();
      const binding = await states().findOne({ _id: keys.binding.id });
      const other = fixture({
        pseudonymKey: 'synthetic-replacement-key-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      }).service;
      await assert.rejects(
        other.reserve([{ policy: changed, subject: target }]),
        (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
      );
      const restarted = createRateLimitService({
        connection: context.mongoose.connection,
        environment: 'test',
        pseudonymKey: secret,
        testClock: () => new Date(clock.now),
      });
      for (const at of [epoch, before.cleanupAt.getTime() - 1]) {
        clock.now = at;
        await assert.rejects(
          restarted.reserve([{ policy: changed, subject: target }]),
          (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
        );
        assert.deepEqual(await read(), before);
        assert.deepEqual(await states().findOne({ _id: keys.binding.id }), binding);
      }
      clock.now = before.cleanupAt.getTime();
      assert.equal((await restarted.reserve([{ policy: changed, subject: target }])).allowed, true);
      const after = await read();
      assert.equal(after._id, id);
      assert.equal(after.version, before.version + 1);
      assert.equal(
        after.signature,
        createHash('sha256').update(JSON.stringify(changed)).digest('hex'),
      );
      assert.notEqual(after.signature, before.signature);
      assert.deepEqual(await states().findOne({ _id: keys.binding.id }), binding);
      assert.equal(binding.cleanupAt, undefined);
      assert.equal(binding.signature, keys.binding.commitment);
      assert.equal(await states().countDocuments({ _id: id }), 1);
      await assert.rejects(
        service.reserve([{ policy: previous, subject: target }]),
        (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
      );
      assert.deepEqual(await read(), after);
    },
  );

test(
  'quota bundles preserve reserved Security capacity from OTP exhaustion',
  { timeout: 15000 },
  async () => {
    const { service } = fixture();
    const policies = createAuthenticationRateLimitPolicies(authenticationPoliciesSchema.parse({}));
    for (let index = 0; index < 24; index++)
      assert.equal(
        (await service.reserve([request(policies.emailHourly), request(policies.otpHourly)]))
          .allowed,
        true,
      );
    assert.equal(
      (await service.reserve([request(policies.emailHourly), request(policies.otpHourly)])).allowed,
      false,
    );
    for (let index = 0; index < 6; index++)
      assert.equal((await service.reserve([request(policies.emailHourly)])).allowed, true);
    assert.equal((await service.reserve([request(policies.emailHourly)])).allowed, false);
    assert.equal(
      (await quotas().findOne({ _id: keys.key(policies.emailHourly.id, subject) })).count,
      30,
    );
    assert.equal(
      (await quotas().findOne({ _id: keys.key(policies.otpHourly.id, subject) })).count,
      24,
    );
  },
);

test(
  'production time comes from MongoDB and corruption/storage unavailability are safe 503',
  { timeout: 15000 },
  async () => {
    const db = context.mongoose.connection.db;
    const before = (await db.admin().command({ hello: 1 })).localTime;
    const service = createRateLimitService({
      connection: context.mongoose.connection,
      environment: 'test',
      pseudonymKey: secret,
    });
    const result = await service.reserve([request(gcra('db.authority'))]);
    const after = (await db.admin().command({ hello: 1 })).localTime;
    assert.ok(result.reservedAt >= before && result.reservedAt <= after);
    const policy = gcra('corruption.closed');
    const isolated = fixture().service;
    await isolated.reserve([request(policy)]);
    await states().updateOne(
      { _id: keys.key(policy.id, subject) },
      { $set: { tatUnits: mongoose.mongo.Decimal128.fromString('1.5') } },
    );
    await assert.rejects(
      isolated.reserve([request(policy)]),
      (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE' && error.cause === undefined,
    );
    const disconnected = createRateLimitService({
      connection: { readyState: 0 },
      environment: 'test',
      pseudonymKey: secret,
    });
    await assert.rejects(
      disconnected.reserve([request(gcra('disconnected'))]),
      (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
    );
  },
);

test(
  'a fresh process sees the same persisted exhausted key through verified run-owned targeting',
  { timeout: 15000 },
  async () => {
    const { service } = fixture();
    const policy = gcra('process.persistence', { requests: 1, burst: 1 });
    assert.equal((await service.reserve([request(policy)])).allowed, true);
    const result = await new Promise((resolveResult, reject) => {
      const child = spawn(
        process.execPath,
        [resolve(__dirname, '../support/rate-limit-worker.cjs'), context.databaseName],
        {
          env: {
            ...childEnvironment(),
            NODE_ENV: 'test',
            UNICON_INTEGRATION_RUN: process.env.UNICON_INTEGRATION_RUN,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 10000,
        },
      );
      let stdout = '',
        stderr = '';
      child.stdout.on('data', (chunk) => {
        stdout += chunk;
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk;
      });
      child.once('error', reject);
      child.once('close', (code) => resolveResult({ code, stdout, stderr }));
    });
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { allowed: false, retryAfterSeconds: 1 });
  },
);

test(
  'check-only rolling guards keep capacity/cleanup and serialize against concurrent consumption',
  { timeout: 15000 },
  async () => {
    const { service, clock } = fixture();
    const policy = { id: 'check.rolling', algorithm: 'rolling', limit: 3, windowMs: 1000 };
    const consume = request(policy),
      check = { ...consume, mode: 'check' };
    await service.reserve([consume]);
    await service.reserve([consume]);
    const before = await state(policy);
    for (let index = 0; index < 3; index++)
      assert.equal((await service.reserve([check])).allowed, true);
    const after = await state(policy);
    assert.equal(after._id, before._id);
    assert.equal(after.signature, before.signature);
    assert.deepEqual(after.arrivals, before.arrivals);
    assert.deepEqual(after.cleanupAt, before.cleanupAt);
    assert.ok(after.version > before.version);
    const [consumed] = await Promise.all([service.reserve([consume]), service.reserve([check])]);
    assert.equal(consumed.allowed, true);
    assert.equal((await state(policy)).arrivals.length, 3);
    assert.equal((await service.reserve([check])).allowed, false);
    clock.now += 1000;
    assert.equal((await service.reserve([check])).allowed, true);
    assert.equal((await service.reserve([consume])).allowed, true);
    assert.equal((await state(policy)).arrivals.length, 1);
  },
);
