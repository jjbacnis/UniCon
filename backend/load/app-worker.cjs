/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Runs the unchanged app on verified disposable storage with bounded synthetic fixtures and numeric telemetry only.
 */
const mongoose = require('mongoose');
const { observeTransactions } = require('./transaction-telemetry.cjs');
const { randomBytes } = require('node:crypto');
const { performance, monitorEventLoopDelay } = require('node:perf_hooks');
const { databaseTarget, verifyContainer } = require('../test/support/docker.cjs');
const { verifyBorrowedDatabase } = require('../test/support/owned-app-worker.cjs');
const { authenticationEnvironment } = require('../test/support/authentication-config.cjs');
const { manifestSchema, capacityPolicies } = require('./manifest.cjs');
const { parseAuthenticationSettings } = require('../dist/config/authentication');
const { applyAuthenticationIndexes } = require('../dist/operator/auth-indexes');
const { verifyAuthenticationStorage } = require('../dist/shared/database/authentication-storage');
const { createDatabaseClock } = require('../dist/shared/database/database-clock');
const { createRateLimitService } = require('../dist/shared/rate-limit/rate-limit.service');
const {
  createAuthenticationRateLimitPolicies,
} = require('../dist/shared/rate-limit/rate-limit.policies');
const { createSessionService } = require('../dist/modules/sessions/sessions.service');
const { createAccessTokens } = require('../dist/modules/auth/access-token');
const { sessionRecordSchema } = require('../dist/modules/sessions/sessions.model');
const { createInstitution } = require('../dist/modules/institutions/institutions.service');
const { deriveOtp } = require('../dist/modules/auth/otp-code');
const User = require('../dist/modules/users/users.model');
const Event = require('../dist/modules/events/events.model');
const createApplication = require('../dist/config/express');
const numeric = (value) =>
  typeof value === 'number' && Number.isFinite(value)
    ? value
    : typeof value?.toNumber === 'function'
      ? value.toNumber()
      : null;

async function start(input) {
  if (
    process.env.NODE_ENV !== 'test' ||
    !input ||
    Object.keys(input).sort().join(',') !== 'manifest,run,testId'
  )
    throw new Error('Invalid local load input');
  const manifest = manifestSchema.parse(input.manifest);
  const target = databaseTarget(input.run, input.testId);
  verifyContainer(input.run);
  if (mongoose.connection.readyState !== 0)
    throw new Error('Load worker connection already active');
  await mongoose.connect(target.uri, {
    dbName: target.databaseName,
    autoCreate: false,
    autoIndex: false,
    bufferCommands: false,
    serverSelectionTimeoutMS: 3000,
    socketTimeoutMS: 5000,
  });
  const connection = mongoose.connection,
    db = connection.db;
  const hello = await db.admin().command({ hello: 1 });
  if (hello.setName !== input.run.replicaSet || !hello.isWritablePrimary)
    throw new Error('Load topology rejected');
  await db
    .collection('_unicon_test_owner')
    .insertOne({ _id: 'owner', runId: input.run.runId, testId: input.testId });
  await verifyBorrowedDatabase(connection, input.run, input.testId);
  if ((await applyAuthenticationIndexes(connection)).status !== 'ready')
    throw new Error('Load storage preparation failed');
  const secret = () => randomBytes(32).toString('hex');
  const jwtSecret = secret();
  const ring = (id) => JSON.stringify({ activeKeyId: id, keys: [{ id, secret: secret() }] });
  const settings = parseAuthenticationSettings(
    authenticationEnvironment({
      NODE_ENV: 'test',
      EMAIL_ADAPTER: 'fake',
      OTP_KEYS_JSON: ring('otp-load'),
      REFRESH_KEYS_JSON: ring('refresh-load'),
      RATE_LIMIT_KEY: secret(),
      ...(manifest.mode === 'capacity'
        ? { AUTH_POLICIES_JSON: JSON.stringify(capacityPolicies) }
        : {}),
    }),
    'test',
    jwtSecret,
  );
  const rate = createRateLimitService({
    connection,
    environment: 'test',
    pseudonymKey: settings.rateLimitKey,
  });
  const creation = createSessionService({
    connection,
    environment: 'test',
    settings,
    transactions: rate,
  });
  const clock = createDatabaseClock({ connection, environment: 'test' });
  const tokens = createAccessTokens({
    secret: jwtSecret,
    issuer: settings.access.issuer,
    audience: settings.access.audience,
    lifetimeSeconds: 900,
  });
  const institution = await createInstitution({
    name: 'Synthetic Load College',
    shortName: 'Synthetic',
    slug: 'load-college',
    emailDomains: ['load.invalid'],
    registrationEnabled: true,
  });
  const count = manifest.vus;
  const fixtures = [],
    initial = [];
  const userCount = manifest.fixture === 'shared_user' ? Math.ceil(count / 20) : count;
  const userIds = [];
  const proof = await clock.sample();
  for (let index = 0; index < userCount; index++) {
    const at = new Date(+proof - 900000);
    const [user] = await User.create(
      [
        {
          email: `synthetic-${index}@load.invalid`,
          institutionId: institution._id,
          emailVerifiedAt: at,
          onboardingCompletedAt: at,
          firstName: 'Synthetic',
          status: 'active',
          admin: false,
          createdAt: at,
          updatedAt: at,
        },
      ],
      { timestamps: false },
    );
    userIds.push(user._id);
  }
  for (let index = 0; index < count; index++) {
    const userId = userIds[manifest.fixture === 'shared_user' ? Math.floor(index / 20) : index];
    const created = await creation.create({
      userId: userId.toHexString(),
      browser: 'Synthetic Load',
      os: 'Synthetic',
    });
    const id = new mongoose.Types.ObjectId(created.id);
    if (manifest.operation === 'activity_read') {
      const now = await clock.sample(),
        at = new Date(+now - 600000);
      // Historical synthetic seed only, before measurement; no test clock or live activity resets.
      await db.collection('sessions').updateOne(
        { _id: id },
        {
          $set: {
            createdAt: at,
            lastActiveAt: new Date(+now - 301000),
            idleExpiresAt: new Date(+at + 2592000000),
            managementAllowedAt: new Date(+at + 86400000),
          },
        },
      );
    }
    const row = sessionRecordSchema.parse(
      await db.collection('sessions', { promoteBuffers: true }).findOne({ _id: id }),
    );
    const now = await clock.sample();
    const access = tokens.issue({
      userId: userId.toHexString(),
      sessionId: created.id,
      purpose: 'full',
      credentialVersion: row.credentialVersion,
      now,
      deadline: row.idleExpiresAt,
    });
    fixtures.push({ token: access.accessToken, refresh: created.refreshToken });
    initial.push(row);
  }
  const event = await Event.create({
    title: 'Synthetic load event',
    description: 'Synthetic local fixture',
    date: new Date(+proof + 86400000),
    lat: 0,
    lng: 0,
    status: 'published',
    createdBy: userIds[0],
  });
  await verifyAuthenticationStorage(connection);
  const server = createApplication({
    NODE_ENV: 'test',
    JWT_SECRET: jwtSecret,
    authentication: settings,
  }).listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  let smoke;
  if (manifest.operation === 'smoke') {
    const headers = {
      origin: 'http://localhost:5173',
      'x-unicon-client': 'web',
      'content-type': 'application/json',
    };
    const email = 'otp-smoke@load.invalid';
    const requested = await fetch(base + '/api/auth/request-code', {
      method: 'POST',
      headers,
      body: JSON.stringify({ email }),
      signal: AbortSignal.timeout(5000),
    });
    if (requested.status !== 200) throw new Error('OTP smoke request failed');
    const requestedBody = await requested.json();
    const slot = await db.collection('otpChallenges').findOne({ email });
    const code = deriveOtp(
      {
        challengeId: slot.challengeId,
        email,
        institutionId: slot.institutionId.toHexString(),
        keyId: slot.keyId,
        purpose: slot.purpose,
        createdAt: slot.createdAt,
      },
      settings.otpKeys,
    );
    const verified = await fetch(base + '/api/auth/verify-code', {
      method: 'POST',
      headers,
      body: JSON.stringify({ challengeId: requestedBody.data.challengeId, code }),
      signal: AbortSignal.timeout(5000),
    });
    const result = await verified.json();
    if (verified.status !== 200 || result.data?.scope !== 'onboarding')
      throw new Error('OTP smoke verification failed');
    const loggedOut = await fetch(base + '/api/auth/logout', {
      method: 'POST',
      headers: {
        origin: headers.origin,
        'x-unicon-client': 'web',
        cookie: verified.headers.get('set-cookie').split(';')[0],
      },
      signal: AbortSignal.timeout(5000),
    });
    if (loggedOut.status !== 204) throw new Error('OTP smoke logout failed');
    smoke = {
      requestStatus: 200,
      verifyStatus: 200,
      scope: 'onboarding',
      logoutStatus: 204,
      automatedEmail: 'fake',
    };
  }
  const transactions = observeTransactions(connection);
  const delay = monitorEventLoopDelay({ resolution: 20 });
  delay.enable();
  const pools = { checkouts: 0, failed: 0, totalMs: 0, maxMs: 0 };
  connection.getClient().on('connectionCheckedOut', (event) => {
    pools.checkouts++;
    const ms = numeric(event.durationMS) ?? 0;
    pools.totalMs += ms;
    pools.maxMs = Math.max(pools.maxMs, ms);
  });
  connection.getClient().on('connectionCheckOutFailed', () => {
    pools.failed++;
  });
  const cpuStart = process.cpuUsage(),
    timeStart = performance.now();
  async function snapshot() {
    const status = await db.admin().command({ serverStatus: 1 }, { timeoutMS: 3000 });
    const cpu = process.cpuUsage(cpuStart),
      elapsedMs = performance.now() - timeStart;
    return {
      elapsedMs,
      cpuMs: (cpu.user + cpu.system) / 1000,
      rssBytes: process.memoryUsage().rss,
      eventLoopP99Ms: delay.percentile(99) / 1e6,
      pool: { ...pools },
      mongo: {
        writeConflicts: numeric(status.metrics?.operation?.writeConflicts),
        transactionsAborted: numeric(status.transactions?.totalAborted),
        transactionsCommitted: numeric(status.transactions?.totalCommitted),
        queued: numeric(status.globalLock?.currentQueue?.total),
      },
      transactions: transactions.snapshot(),
      effectivePoolSize: connection.getClient().options.maxPoolSize,
    };
  }
  async function verify() {
    await verifyBorrowedDatabase(connection, input.run, input.testId);
    verifyContainer(input.run);
    const rows = await db
      .collection('sessions', { promoteBuffers: true })
      .find({ _id: { $in: initial.map((row) => row._id) } })
      .toArray();
    if (rows.length !== initial.length) throw new Error('Load Session membership changed');
    let generations = 0,
      touches = 0;
    for (const raw of rows) {
      const row = sessionRecordSchema.parse(raw),
        before = initial.find((item) => item._id.equals(row._id));
      for (const key of [
        'userId',
        'scope',
        'credentialVersion',
        'createdAt',
        'managementAllowedAt',
        'onboardingExpiresAt',
        'name',
        'browser',
        'os',
      ])
        if (JSON.stringify(row[key]) !== JSON.stringify(before[key]))
          throw new Error('Load Session invariant failed');
      if (row.revokedAt !== null || row.recentConsumptions.length > 8)
        throw new Error('Load credential invariant failed');
      if (row.currentGeneration < before.currentGeneration)
        throw new Error('Load generation rollback');
      generations += row.currentGeneration - before.currentGeneration;
      if (+row.lastActiveAt > +before.lastActiveAt) touches++;
    }
    const groups = await db
      .collection('sessions')
      .aggregate([
        { $match: { revokedAt: null, idleExpiresAt: { $gt: await clock.sample() } } },
        { $group: { _id: '$userId', count: { $sum: 1 } } },
      ])
      .toArray();
    if (groups.some((group) => group.count > 20)) throw new Error('Load active Session overflow');
    if ((await db.collection('authSecurityEvents').countDocuments()) !== 0)
      throw new Error('Load produced an unexpected alert');
    if (
      (await db.collection('emailDeliveries').countDocuments()) !==
      (manifest.operation === 'smoke' ? 1 : 0)
    )
      throw new Error('Load delivery count changed');
    return {
      checkedSessions: rows.length,
      generationIncrements: generations,
      activityUpdates: touches,
      hardLimitPreserved: true,
      immutableFactsPreserved: true,
    };
  }
  async function limiter() {
    const policy = createAuthenticationRateLimitPolicies(settings.policies).refreshIp;
    const start = performance.now(),
      counts = { admitted: 0, rejected_rate: 0, unavailable: 0 },
      latency = { admitted: [], rejected_rate: [], unavailable: [] };
    await Promise.all(
      Array.from({ length: manifest.vus }, async (_, index) => {
        while (performance.now() - start < (manifest.seconds + manifest.warmupSeconds) * 1000) {
          const at = performance.now();
          let result;
          try {
            result = (
              await rate.reserve([
                {
                  policy,
                  subject: {
                    kind: 'ip',
                    value: `198.51.100.${manifest.keyShape === 'shared' ? 1 : index + 1}`,
                  },
                },
              ])
            ).allowed
              ? 'admitted'
              : 'rejected_rate';
          } catch {
            result = 'unavailable';
          }
          if (performance.now() - start >= manifest.warmupSeconds * 1000) {
            counts[result]++;
            latency[result].push(performance.now() - at);
          }
          if (Object.values(counts).reduce((a, b) => a + b, 0) > 20000)
            throw new Error('Limiter sample budget exceeded');
          await new Promise((resolve) =>
            setTimeout(resolve, Math.max(0, manifest.pacingMs - (performance.now() - at))),
          );
        }
      }),
    );
    const elapsedMs = performance.now() - start - manifest.warmupSeconds * 1000;
    const outcomes = {};
    for (const [name, values] of Object.entries(latency)) {
      values.sort((a, b) => a - b);
      const percentile = (p) =>
        values.length
          ? values[Math.min(values.length - 1, Math.ceil(values.length * p) - 1)]
          : null;
      outcomes[name] = {
        samples: counts[name],
        actualRps: counts[name] / (elapsedMs / 1000),
        p50Ms: percentile(0.5),
        p95Ms: percentile(0.95),
        p99Ms: percentile(0.99),
      };
    }
    return { elapsedMs, outcomes };
  }
  return {
    privateInput: { base, eventId: event.id, fixtures, manifest },
    population: { syntheticAccounts: userCount, preparedSessions: count },
    smoke,
    snapshot,
    verify,
    limiter,
    async close() {
      delay.disable();
      server.closeAllConnections();
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await mongoose.disconnect();
    },
  };
}
if (require.main === module) {
  let worker,
    finishing = false;
  const watchdog = setTimeout(() => process.exit(1), 240000);
  async function close(code) {
    if (finishing) return;
    finishing = true;
    const timer = setTimeout(() => process.exit(1), 5000);
    try {
      if (worker) await worker.close();
      else await mongoose.disconnect();
      clearTimeout(watchdog);
      clearTimeout(timer);
      process.exit(code);
    } catch {
      process.exit(1);
    }
  }
  process.on('disconnect', () => {
    void close(1);
  });
  process.on('SIGTERM', () => {
    void close(0);
  });
  process.once('message', async (input) => {
    try {
      worker = await start(input);
      process.send({
        type: 'ready',
        privateInput: worker.privateInput,
        population: worker.population,
        smoke: worker.smoke,
      });
      process.on('message', async (message) => {
        try {
          if (!['snapshot', 'verify', 'limiter'].includes(message.type)) throw new Error();
          const value = await worker[message.type]();
          process.send({ type: message.type, value });
        } catch {
          process.send({ type: 'failed' });
        }
      });
    } catch {
      if (process.connected) process.send({ type: 'failed' });
      await close(1);
    }
  });
}
module.exports = { start };
