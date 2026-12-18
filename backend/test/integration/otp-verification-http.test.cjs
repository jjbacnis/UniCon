/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves unmounted verification HTTP, genuine transactions and response-gated Fake Security delivery.
 */
const assert = require('node:assert/strict');
const express = require('express');
const { dispatch } = require('../support/http.cjs');
const { createOtpVerificationRouter } = require('../../dist/modules/auth/otp-verification.http');
const { createBrowserCors } = require('../../dist/middleware/browser-security');
const { requestContext } = require('../../dist/middleware/request-context');
const { errorHandler } = require('../../dist/middleware/error-handler');
const { createEmailService } = require('../../dist/shared/email/email.service');
const { createFakeEmailAdapter } = require('../../dist/shared/email/fake-email-adapter');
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
const limiter = (policy, kind, value) =>
  db()
    .collection(stateCollectionName)
    .findOne({ _id: keys.key(policy.id, { kind, value }) });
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
  const fake = createFakeEmailAdapter('test');
  const emailService = createEmailService({
    connection: mongoose.connection,
    environment: 'test',
    settings: settings.email,
    policies: settings.policies,
    rateLimits: rate,
    adapter: options.adapter ?? fake.adapter,
    resolveOtpCode: async () => {
      throw new Error('Unexpected OTP delivery');
    },
    testClock: () => new Date(clock),
  });
  const deliveries = [];
  const app = express();
  app.set('trust proxy', false);
  app.use(requestContext);
  app.use(createBrowserCors(settings.browser));
  app.use(
    '/api/auth',
    createOtpVerificationRouter({
      service: options.service ?? service,
      environment: 'test',
      browser: settings.browser,
      email: {
        sendSecurityEvent: (id) => {
          const operation = options.sendSecurityEvent
            ? options.sendSecurityEvent(id, emailService)
            : emailService.sendSecurityEvent(id);
          deliveries.push(operation);
          return operation;
        },
      },
    }),
  );
  app.use(errorHandler);
  return {
    rate,
    challenges,
    identities,
    creation,
    writer,
    service,
    app,
    fake,
    emailService,
    deliveries,
  };
}
async function reset() {
  clock = epoch;
  for (const name of [
    'users',
    'sessions',
    otpCollectionName,
    securityEventsCollection,
    quotaCollectionName,
    deliveriesCollection,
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
  },
  { timeout: 20000 },
);

const browser = { origin: settings.browser.origins[0], 'x-unicon-client': 'web' };
async function post(fixture, input, values = {}) {
  return dispatch(fixture.app, {
    method: 'POST',
    url: '/api/auth/verify-code',
    headers: browser,
    body: JSON.stringify(input),
    remoteAddress: ip,
    ...values,
  });
}
async function settle(fixture) {
  await new Promise((resolve) => setImmediate(resolve));
  await Promise.all(fixture.deliveries);
  await new Promise((resolve) => setImmediate(resolve));
}

test('real first-registration HTTP returns restricted credentials and fixed deadline cookie without an event or email', async () => {
  await reset();
  const fixture = make(),
    proof = await challenge(fixture),
    reply = await post(fixture, proof.input);
  assert.equal(reply.status, 200);
  assert.deepEqual(Object.keys(reply.body.data).sort(), ['accessToken', 'expiresIn', 'scope']);
  assert.equal(reply.body.data.scope, 'onboarding');
  assert.ok(reply.body.data.expiresIn > 0 && reply.body.data.expiresIn <= 900);
  const saved = await sessions().findOne({}),
    owner = await users().findOne({});
  assert.equal(saved.idleExpiresAt - saved.createdAt, 86400000);
  assert.deepEqual(saved.idleExpiresAt, saved.onboardingExpiresAt);
  assert.match(String(reply.headers['set-cookie']), /HttpOnly/);
  assert.match(String(reply.headers['set-cookie']), /SameSite=Strict/);
  assert.ok(
    String(reply.headers['set-cookie']).includes(`Expires=${saved.idleExpiresAt.toUTCString()}`),
  );
  const claims = require('jsonwebtoken').verify(reply.body.data.accessToken, jwtSecret, {
    algorithms: ['HS256'],
    clockTimestamp: clock / 1000,
    issuer: settings.access.issuer,
    audience: settings.access.audience,
  });
  assert.equal(claims.sub, owner._id.toHexString());
  assert.equal(claims.sid, saved._id.toHexString());
  assert.equal(claims.purpose, 'onboarding');
  assert.equal(claims.credentialVersion, 1);
  await settle(fixture);
  assert.equal(fixture.deliveries.length, 0);
  assert.equal(await events().countDocuments(), 0);
  assert.equal((await slots().findOne({})).state, 'CONSUMED');
  assert.equal(owner.sessionMutationVersion, 1);
});
test('existing full/incomplete authentication finishes before Fake delivery and deduplicates the logical alert', async () => {
  for (const full of [true, false]) {
    await reset();
    await existing({ onboardingCompletedAt: full ? new Date(clock - 500) : null });
    await db()
      .collection('institutions')
      .updateOne({ _id: institutionId }, { $set: { registrationEnabled: false } });
    let release,
      finished = false;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const fixture = make({
      sendSecurityEvent: async (id, emailService) => {
        assert.equal(finished, true);
        await gate;
        return emailService.sendSecurityEvent(id);
      },
    });
    fixture.app.use((_req, _res, next) => next());
    // Observe the actual response event before the route's delivery watcher is attached.
    const original = fixture.app.handle.bind(fixture.app);
    fixture.app.handle = (req, res, callback) => {
      res.once('finish', () => {
        finished = true;
      });
      return original(req, res, callback);
    };
    const proof = await challenge(fixture),
      reply = await post(fixture, proof.input);
    assert.equal(reply.status, 200);
    assert.equal(reply.body.data.scope, full ? 'full' : 'onboarding');
    assert.equal(fixture.fake.messages.size, 0);
    assert.equal(fixture.deliveries.length, 1);
    const event = await events().findOne({});
    assert.equal(event.emailState, 'pending');
    assert.equal(await sessions().countDocuments(), 1);
    release();
    await settle(fixture);
    assert.equal(fixture.fake.messages.size, 1);
    assert.equal(fixture.fake.messages.values().next().value.to, email);
    const sent = await events().findOne({});
    assert.equal(sent.emailState, 'reserved');
    const delivery = await db().collection(deliveriesCollection).findOne({});
    assert.equal(delivery.status, 'accepted');
    await fixture.emailService.sendSecurityEvent(event._id);
    assert.equal(fixture.fake.messages.size, 1);
    assert.equal(await db().collection(deliveriesCollection).countDocuments(), 1);
    assert.equal((await sessions().findOne({})).currentGeneration, 0);
  }
});
test('HTTP wrong proof commits its counters; inactive proof rolls back and error paths never mutate cookie', async () => {
  for (const mode of ['wrong', 'suspended', 'deleted', 'capacity']) {
    await reset();
    const owner = await existing({
        status: ['suspended', 'deleted'].includes(mode) ? mode : 'active',
      }),
      fixture = make();
    if (mode === 'capacity')
      for (let i = 0; i < 20; i++)
        await fixture.creation.create({ userId: owner._id.toHexString() });
    const proof = await challenge(fixture),
      reply = await post(fixture, mode === 'wrong' ? proof.wrong : proof.input, {
        headers: { ...browser, cookie: 'unicon-refresh-dev=existing' },
      });
    assert.equal(
      reply.body.code,
      mode === 'wrong'
        ? 'OTP_INVALID'
        : mode === 'capacity'
          ? 'SESSION_LIMIT_REACHED'
          : 'ACCOUNT_INACTIVE',
    );
    assert.equal(reply.headers['set-cookie'], undefined);
    assert.equal(reply.headers['cache-control'], 'private, no-store');
    assert.equal((await slots().findOne({})).state, 'ACTIVE');
    assert.equal((await slots().findOne({})).failedAttempts, mode === 'wrong' ? 1 : 0);
    assert.equal(await sessions().countDocuments(), mode === 'capacity' ? 20 : 0);
    assert.equal(await events().countDocuments(), 0);
    assert.equal(fixture.deliveries.length, 0);
    assert.ok(await limiter(policies.verifyCodeIp, 'ip', ip));
  }
});
test('HTTP browser/syntax/preflight paths spend no budget or reveal account state; IP exhaustion maps Retry-After', async () => {
  await reset();
  const fixture = make(),
    proof = await challenge(fixture);
  for (const headers of [
    {},
    { origin: 'null', 'x-unicon-client': 'web' },
    { ...browser, 'content-type': 'text/plain' },
  ]) {
    const reply = await post(fixture, proof.input, { headers });
    assert.ok([403, 415].includes(reply.status));
    assert.equal(await limiter(policies.verifyCodeIp, 'ip', ip), null);
  }
  const invalid = await post(fixture, { ...proof.input, email });
  assert.equal(invalid.body.code, 'VALIDATION_ERROR');
  const preflight = await dispatch(fixture.app, {
    method: 'OPTIONS',
    url: '/api/auth/verify-code',
    headers: { origin: browser.origin, 'access-control-request-method': 'POST' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(await limiter(policies.verifyCodeIp, 'ip', ip), null);
  assert.equal(await users().countDocuments(), 0);
  for (let i = 0; i < 20; i++)
    await fixture.rate.reserve([
      { policy: policies.verifyCodeIp, subject: { kind: 'ip', value: ip } },
    ]);
  const denied = await post(fixture, proof.input);
  assert.equal(denied.status, 429);
  assert.equal(denied.headers['retry-after'], '6');
  assert.equal(denied.headers['set-cookie'], undefined);
  assert.equal((await slots().findOne({})).state, 'ACTIVE');
  assert.equal(await sessions().countDocuments(), 0);
});
test('confirmed event is dispatched after error response when post-commit issuance fails, with committed slot preserved', async () => {
  await reset();
  await existing();
  let monotonic = 0;
  const base = make(),
    fixture = make({
      testMonotonicClock: () => monotonic,
      events: {
        record: async (...args) => {
          const id = await base.writer.record(...args);
          monotonic = 30001;
          return id;
        },
      },
    });
  const proof = await challenge(fixture),
    reply = await post(fixture, proof.input);
  assert.equal(reply.status, 503);
  assert.equal(reply.headers['set-cookie'], undefined);
  await settle(fixture);
  assert.equal(fixture.deliveries.length, 1);
  assert.equal(fixture.fake.messages.size, 1);
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal((await slots().findOne({})).state, 'CONSUMED');
  assert.equal((await db().collection(deliveriesCollection).findOne({})).status, 'accepted');
  const replay = await post(fixture, proof.input);
  assert.equal(replay.body.code, 'OTP_INVALID');
  assert.equal(fixture.deliveries.length, 1);
});
test('provider failure or unavailable ledger cannot turn committed authentication into error or duplicate Sessions', async () => {
  for (const mode of ['failed', 'unknown', 'missingLedger']) {
    await reset();
    await existing();
    let attempts = 0;
    const fixture = make({
        adapter: {
          kind: 'fake',
          send: async () => {
            attempts++;
            return { status: mode, reason: 'transport' };
          },
        },
      }),
      proof = await challenge(fixture);
    if (mode === 'missingLedger') await db().collection(deliveriesCollection).drop();
    try {
      const reply = await post(fixture, proof.input);
      assert.equal(reply.status, 200);
      assert.ok(reply.headers['set-cookie']);
      await settle(fixture);
      assert.equal(await sessions().countDocuments(), 1);
      assert.equal(await events().countDocuments(), 1);
      assert.equal((await slots().findOne({})).state, 'CONSUMED');
      assert.equal(fixture.deliveries.length, 1);
      if (mode === 'missingLedger') assert.equal(attempts, 0);
      else assert.equal((await db().collection(deliveriesCollection).findOne({})).status, mode);
    } finally {
      if (mode === 'missingLedger') await ensureEmailIndexes(mongoose.connection);
    }
  }
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
test('response closed before real confirmed commit triggers one later alert and receives no credentials', async () => {
  await reset();
  await existing();
  const entered = deferred(),
    release = deferred(),
    sending = deferred(),
    base = make();
  const fixture = make({
      events: {
        record: async (...args) => {
          const id = await base.writer.record(...args);
          entered.resolve();
          await release.promise;
          return id;
        },
      },
      sendSecurityEvent: (id, emailService) => {
        sending.resolve();
        return emailService.sendSecurityEvent(id);
      },
    }),
    proof = await challenge(fixture);
  const { Duplex } = require('node:stream'),
    { IncomingMessage, ServerResponse } = require('node:http');
  const socket = new Duplex({
    read() {},
    write(_chunk, _encoding, done) {
      done();
    },
  });
  Object.defineProperty(socket, 'remoteAddress', { value: ip });
  const req = new IncomingMessage(socket),
    body = JSON.stringify(proof.input);
  Object.assign(req, {
    method: 'POST',
    url: '/api/auth/verify-code',
    httpVersion: '1.1',
    httpVersionMajor: 1,
    httpVersionMinor: 1,
    headers: {
      ...browser,
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(body)),
    },
  });
  req.rawHeaders = Object.entries(req.headers).flat();
  req.once('end', () => {
    req.complete = true;
  });
  const res = new ServerResponse(req);
  res.assignSocket(socket);
  fixture.app(req, res);
  req.push(body);
  req.push(null);
  await entered.promise;
  assert.equal(await events().countDocuments(), 0);
  assert.equal(await sessions().countDocuments(), 0);
  const closed = new Promise((resolve) => res.once('close', resolve));
  res.destroy();
  await closed;
  assert.equal(fixture.deliveries.length, 0);
  release.resolve();
  await sending.promise;
  await settle(fixture);
  assert.equal(await events().countDocuments(), 1);
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal((await slots().findOne({})).state, 'CONSUMED');
  assert.equal(fixture.fake.messages.size, 1);
  assert.equal(fixture.deliveries.length, 1);
  assert.equal(res.getHeader('Set-Cookie'), undefined);
  assert.equal(res.writableEnded, false);
  socket.destroy();
});
test('process cap exhaustion leaves the fifth committed event pending; actual settlement releases slots without replay', async () => {
  await reset();
  await existing();
  const jobs = [],
    seen = [];
  const fixture = make({
    sendSecurityEvent: (id) => {
      seen.push(id);
      const job = deferred();
      jobs.push(job);
      return job.promise;
    },
  });
  try {
    for (let i = 0; i < 5; i++) {
      if (i) clock += 720000;
      const proof = await challenge(fixture),
        reply = await post(fixture, proof.input);
      assert.equal(reply.status, 200);
    }
    assert.equal(jobs.length, 4);
    assert.equal(await sessions().countDocuments(), 5);
    assert.equal(await events().countDocuments(), 5);
    const omitted = await events().findOne({ _id: { $nin: seen } });
    assert.ok(omitted);
    assert.equal(omitted.emailState, 'pending');
    assert.equal(await db().collection(deliveriesCollection).countDocuments(), 0);
    for (const job of jobs) job.resolve({ status: 'unknown' });
    await settle(fixture);
    assert.equal(seen.length, 4);
    assert.equal((await events().findOne({ _id: omitted._id })).emailState, 'pending');
    clock += 720000;
    const proof = await challenge(fixture),
      reply = await post(fixture, proof.input);
    assert.equal(reply.status, 200);
    assert.equal(jobs.length, 5);
  } finally {
    for (const job of jobs) job.resolve({ status: 'unknown' });
    await settle(fixture);
  }
});
test('unresolved business commit returns safe error without cookie or dispatch even when Session/event persisted', async (context) => {
  await reset();
  await existing();
  const fixture = make(),
    proof = await challenge(fixture);
  const start = mongoose.connection.startSession.bind(mongoose.connection);
  let started = 0;
  const hook = context.mock.method(mongoose.connection, 'startSession', async (...args) => {
    const session = await start(...args),
      commit = session.commitTransaction.bind(session);
    if (++started === 2)
      session.commitTransaction = async () => {
        await commit();
        const error = new mongoose.mongo.MongoServerError({
          code: 91,
          errmsg: 'synthetic unresolved commit',
        });
        error.addErrorLabel('UnknownTransactionCommitResult');
        throw error;
      };
    return session;
  });
  let reply;
  try {
    reply = await post(fixture, proof.input);
  } finally {
    hook.mock.restore();
  }
  assert.equal(reply.status, 503);
  assert.equal(reply.body.code, 'AUTHENTICATION_UNAVAILABLE');
  assert.equal(reply.headers['set-cookie'], undefined);
  await settle(fixture);
  assert.equal(fixture.deliveries.length, 0);
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal(await events().countDocuments(), 1);
  assert.equal((await events().findOne({})).emailState, 'pending');
  assert.equal((await slots().findOne({})).state, 'CONSUMED');
});
