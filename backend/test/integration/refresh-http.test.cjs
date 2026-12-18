/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves unmounted refresh HTTP transport over real guarded rotation, containment and commit outcomes.
 */
const assert = require('node:assert/strict');
const express = require('express');
const { dispatch } = require('../support/http.cjs');
const { createRefreshRouter } = require('../../dist/modules/auth/auth.refresh.http');
const { createBrowserCors } = require('../../dist/middleware/browser-security');
const { requestContext } = require('../../dist/middleware/request-context');
const { errorHandler } = require('../../dist/middleware/error-handler');
const { createRateLimitKeys } = require('../../dist/shared/rate-limit/rate-limit.keys');
const {
  createAuthenticationRateLimitPolicies,
} = require('../../dist/shared/rate-limit/rate-limit.policies');
const { before, test } = require('node:test');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { authenticationEnvironment } = require('../support/authentication-config.cjs');
const { parseAuthenticationSettings } = require('../../dist/config/authentication');
const { createRateLimitService } = require('../../dist/shared/rate-limit/rate-limit.service');
const {
  ensureRateLimitIndexes,
  stateCollectionName,
  quotaCollectionName,
} = require('../../dist/shared/rate-limit/rate-limit.model');
const { ensureSessionIndexes } = require('../../dist/modules/sessions/sessions.model');
const {
  ensureEmailIndexes,
  securityEventsCollection,
  deliveriesCollection,
} = require('../../dist/shared/email/email-delivery.model');
const { createSessionService } = require('../../dist/modules/sessions/sessions.service');
const { createRefreshService } = require('../../dist/modules/sessions/refresh.service');
const {
  deploymentAudience,
  parseRefreshCredential,
  prepareRefresh,
  refreshMacInput,
} = require('../../dist/modules/sessions/refresh-credential');
const User = require('../../dist/modules/users/users.model');
const context = useTestDatabase();
const jwtSecret = 'synthetic-refresh-jwt-key-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
const baseVariables = authenticationEnvironment();
const settings = parseAuthenticationSettings(baseVariables, 'test', jwtSecret);
const epoch = Date.parse('2035-01-01T00:00:00.000Z');
let clock = epoch;
const db = () => mongoose.connection.db;
const sessions = () => db().collection('sessions', { promoteBuffers: true });
const users = () => db().collection('users');
const events = () => db().collection(securityEventsCollection);
const rate = createRateLimitService({
  connection: mongoose.connection,
  environment: 'test',
  pseudonymKey: settings.rateLimitKey,
  testClock: () => new Date(clock),
});
const creation = createSessionService({
  connection: mongoose.connection,
  environment: 'test',
  settings,
  transactions: rate,
  testClock: () => new Date(clock),
});
const audience = deploymentAudience('test', settings.access.audience);
const key = settings.refreshKeys.keys[0];
const ip = '192.0.2.10';
function service(overrides = {}) {
  return createRefreshService({
    connection: mongoose.connection,
    environment: 'test',
    settings,
    jwtSecret,
    rateLimits: rate,
    sendSecurityEvent: async () => {},
    testClock: () => new Date(clock),
    ...overrides,
  });
}
async function reset() {
  clock = epoch;
  for (const name of [
    'sessions',
    'users',
    securityEventsCollection,
    deliveriesCollection,
    stateCollectionName,
    quotaCollectionName,
  ])
    await db()
      .collection(name)
      .deleteMany(name === stateCollectionName ? { _id: { $ne: keys.binding.id } } : {});
}
async function pair(complete = true) {
  const user = {
    _id: new mongoose.Types.ObjectId(),
    email: `${new mongoose.Types.ObjectId()}@college.invalid`,
    status: 'active',
    admin: false,
    emailVerifiedAt: new Date(clock - 1000),
    institutionId: new mongoose.Types.ObjectId(),
    onboardingCompletedAt: complete ? new Date(clock - 500) : null,
  };
  await users().insertOne(user);
  const created = await creation.create({
    userId: user._id.toHexString(),
    browser: 'Synthetic Browser',
    os: 'Synthetic OS',
  });
  return {
    user,
    created,
    token: created.refreshToken,
    id: new mongoose.Types.ObjectId(created.id),
  };
}
const load = (fixture) => sessions().findOne({ _id: fixture.id });
const sign = (candidate, secret = key.secret) =>
  `${candidate.body}.${crypto.createHmac('sha256', secret).update(refreshMacInput(candidate.body, audience)).digest('base64url')}`;
const fieldInvariant = (row) => ({
  id: row._id,
  userId: row.userId,
  name: row.name,
  createdAt: row.createdAt,
  managementAllowedAt: row.managementAllowedAt,
  credentialVersion: row.credentialVersion,
  scope: row.scope,
  lastActiveAt: row.lastActiveAt,
});
function unknown() {
  const error = new mongoose.mongo.MongoServerError({
    code: 91,
    errmsg: 'synthetic ambiguous commit',
  });
  error.addErrorLabel('UnknownTransactionCommitResult');
  return error;
}
before(
  async () => {
    await context.ready;
    await User.createCollection();
    await User.createIndexes();
    await ensureRateLimitIndexes(mongoose.connection);
    await ensureSessionIndexes(mongoose.connection);
    await ensureEmailIndexes(mongoose.connection);
    assert.equal(
      (await events().listIndexes().toArray()).find(
        (entry) => entry.name === 'security_session_kind_unique',
      ).unique,
      true,
    );
  },
  { timeout: 20000 },
);

const policies = createAuthenticationRateLimitPolicies(settings.policies),
  keys = createRateLimitKeys(settings.rateLimitKey, 'test');
const browser = {
  origin: settings.browser.origins[0],
  'x-unicon-client': 'web',
  'x-unicon-context': 'a'.repeat(32),
};
function app(refresh = service()) {
  const instance = express();
  instance.set('trust proxy', false);
  instance.use(requestContext);
  instance.use(createBrowserCors(settings.browser));
  instance.use(
    '/api/auth',
    createRefreshRouter({ service: refresh, environment: 'test', browser: settings.browser }),
  );
  instance.use(errorHandler);
  return instance;
}
const post = (application, token, values = {}) =>
  dispatch(application, {
    method: 'POST',
    url: '/api/auth/refresh',
    headers: {
      ...browser,
      ...(token === undefined
        ? {}
        : { cookie: `unicon-refresh-dev-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa=${token}` }),
    },
    remoteAddress: ip,
    ...values,
  });
const limiter = (policy, kind, value) =>
  db()
    .collection(stateCollectionName)
    .findOne({ _id: keys.key(policy.id, { kind, value }) });

test('HTTP full/onboarding rotation emits matching current credentials and effective deadline without changing Session identity/activity', async () => {
  for (const full of [true, false]) {
    await reset();
    const fixture = await pair(full),
      before = await load(fixture);
    clock += 1000;
    const reply = await post(app(), fixture.token),
      after = await load(fixture);
    assert.equal(reply.status, 200);
    assert.deepEqual(Object.keys(reply.body.data).sort(), ['accessToken', 'expiresIn', 'scope']);
    assert.equal(reply.body.data.scope, full ? 'full' : 'onboarding');
    const claims = require('jsonwebtoken').verify(reply.body.data.accessToken, jwtSecret, {
      algorithms: ['HS256'],
      clockTimestamp: clock / 1000,
      issuer: settings.access.issuer,
      audience: settings.access.audience,
    });
    assert.equal(claims.sid, fixture.created.id);
    assert.equal(claims.sub, fixture.user._id.toHexString());
    assert.equal(claims.credentialVersion, 1);
    const cookie = String(reply.headers['set-cookie']),
      raw = cookie.split(';')[0].split('=')[1];
    assert.notEqual(raw, fixture.token);
    assert.equal(parseRefreshCredential(raw).generation, 1);
    assert.equal(after.currentGeneration, 1);
    assert.deepEqual(fieldInvariant(after), fieldInvariant(before));
    assert.equal(
      after.idleExpiresAt.getTime(),
      full ? clock + 30 * 86400000 : before.idleExpiresAt.getTime(),
    );
    assert.ok(cookie.includes(`Expires=${after.idleExpiresAt.toUTCString()}`));
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    assert.equal(await events().countDocuments(), 0);
    assert.equal(await sessions().countDocuments(), 1);
    assert.ok(await limiter(policies.refreshIp, 'ip', ip));
    assert.ok(await limiter(policies.refreshSession, 'session', fixture.created.id));
  }
});
test('two concurrent HTTP refreshes commit one successor; losing consumed request never sets or clears cookie', async () => {
  await reset();
  const fixture = await pair(),
    application = app();
  const replies = await Promise.all([
    post(application, fixture.token),
    post(application, fixture.token),
  ]);
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 409]);
  const loser = replies.find((reply) => reply.status === 409);
  assert.equal(loser.body.code, 'REFRESH_CONFLICT');
  assert.equal(loser.headers['set-cookie'], undefined);
  const saved = await load(fixture);
  assert.equal(saved.currentGeneration, 1);
  assert.equal(saved.recentConsumptions.length, 1);
  assert.equal(saved.revokedAt, null);
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal(await events().countDocuments(), 0);
});
test('HTTP individual inclusive grace boundary maps conflict versus targeted reuse and retains awaited compromise delivery', async () => {
  for (const delay of [4999, 5000, 5001]) {
    await reset();
    const fixture = await pair();
    let entered, release;
    const started = new Promise((resolve) => {
        entered = resolve;
      }),
      pending = new Promise((resolve) => {
        release = resolve;
      });
    let sends = 0;
    const application = app(
      service({
        sendSecurityEvent: async (id) => {
          sends++;
          assert.equal((await load(fixture)).revocationReason, 'refreshReuse');
          assert.equal((await events().findOne({}))._id, id);
          entered();
          await pending;
        },
      }),
    );
    assert.equal((await post(application, fixture.token)).status, 200);
    clock += delay;
    let completed = false;
    const request = post(application, fixture.token).then((reply) => {
      completed = true;
      return reply;
    });
    if (delay === 5001) {
      await started;
      assert.equal(completed, false);
      release();
    }
    const reply = await request;
    assert.equal(reply.status, delay <= 5000 ? 409 : 401);
    assert.equal(reply.body.code, delay <= 5000 ? 'REFRESH_CONFLICT' : 'REFRESH_TOKEN_INVALID');
    assert.equal(reply.headers['set-cookie'], undefined);
    assert.equal(sends, delay <= 5000 ? 0 : 1);
    assert.equal((await load(fixture)).revokedAt === null, delay <= 5000);
    assert.equal(await events().countDocuments(), delay <= 5000 ? 0 : 1);
  }
});
test('invalid/duplicate/missing cookie and unknown credentials do not revoke; syntax rejection precedes outer admission', async () => {
  for (const mode of ['missing', 'malformed', 'duplicate', 'badMac', 'unknownKey', 'future']) {
    await reset();
    const fixture = await pair(),
      application = app();
    let token = fixture.token,
      values = {};
    if (mode === 'missing') token = undefined;
    if (mode === 'malformed') token = 'bad';
    if (mode === 'duplicate')
      values = {
        headers: {
          ...browser,
          cookie: `unicon-refresh-dev-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa=${token}; unicon-refresh-dev-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa=${token}`,
        },
      };
    if (mode === 'badMac')
      token = token.slice(0, token.lastIndexOf('.') + 1) + Buffer.alloc(32).toString('base64url');
    if (mode === 'unknownKey') token = token.replace('refresh-test', 'unknown-key');
    if (mode === 'future')
      token = sign(prepareRefresh(fixture.created.id, 1, 4, settings.refreshKeys, audience));
    const reply = await post(application, token, values);
    assert.equal(reply.status, 401);
    assert.equal(reply.headers['set-cookie'], undefined);
    assert.equal((await load(fixture)).revokedAt, null);
    assert.equal((await load(fixture)).currentGeneration, 0);
    assert.equal(await events().countDocuments(), 0);
    assert.equal(
      (await limiter(policies.refreshIp, 'ip', ip)) !== null,
      !['missing', 'malformed', 'duplicate'].includes(mode),
    );
  }
});
test('browser/body/envelope checks are before admission; Session/IP throttles preserve typed HTTP Retry-After', async () => {
  await reset();
  const fixture = await pair(),
    application = app();
  for (const values of [
    { headers: {} },
    { headers: { origin: 'null', 'x-unicon-client': 'web' } },
    { body: '{}', headers: { ...browser, 'content-type': 'text/plain' } },
    { url: '/api/auth/refresh?extra=1' },
  ]) {
    const reply = await post(application, fixture.token, values);
    assert.ok([400, 403].includes(reply.status));
    assert.equal(await limiter(policies.refreshIp, 'ip', ip), null);
  }
  for (let i = 0; i < 2; i++)
    await rate.reserve([
      { policy: policies.refreshSession, subject: { kind: 'session', value: fixture.created.id } },
    ]);
  const denied = await post(application, fixture.token);
  assert.equal(denied.status, 429);
  assert.equal(denied.headers['retry-after'], '10');
  assert.equal(denied.headers['set-cookie'], undefined);
  assert.equal((await load(fixture)).currentGeneration, 0);
  assert.ok(await limiter(policies.refreshIp, 'ip', ip));
  await reset();
  const second = await pair();
  for (let i = 0; i < 20; i++)
    await rate.reserve([{ policy: policies.refreshIp, subject: { kind: 'ip', value: ip } }]);
  const ipDenied = await post(app(), second.token);
  assert.equal(ipDenied.status, 429);
  assert.equal(ipDenied.headers['retry-after'], '1');
  assert.equal(await limiter(policies.refreshSession, 'session', second.created.id), null);
});
test('expired/revoked/inactive HTTP results leave cookies unchanged and preserve admitted classification spending', async () => {
  for (const mode of ['expired', 'revoked', 'inactive']) {
    await reset();
    const fixture = await pair();
    if (mode === 'expired') clock += 30 * 86400000;
    if (mode === 'revoked')
      await sessions().updateOne(
        { _id: fixture.id },
        { $set: { revokedAt: new Date(clock), revocationReason: 'userRevoked' } },
      );
    if (mode === 'inactive')
      await users().updateOne({ _id: fixture.user._id }, { $set: { status: 'suspended' } });
    const reply = await post(app(), fixture.token);
    assert.equal(reply.status, mode === 'inactive' ? 403 : 401);
    assert.equal(reply.headers['set-cookie'], undefined);
    assert.equal((await load(fixture)).currentGeneration, 0);
    assert.ok(await limiter(policies.refreshIp, 'ip', ip));
    assert.ok(await limiter(policies.refreshSession, 'session', fixture.created.id));
    assert.equal(await events().countDocuments(), 0);
  }
});
test('rollback, unresolved persisted commit and post-commit issuance failure return no cookie or recovery', async (context) => {
  for (const mode of ['rollback', 'unresolved', 'issuance']) {
    await reset();
    const fixture = await pair();
    let elapsed = 0;
    let hook;
    if (mode === 'rollback') {
      const native = mongoose.mongo.Collection.prototype.findOneAndUpdate;
      hook = context.mock.method(
        mongoose.mongo.Collection.prototype,
        'findOneAndUpdate',
        async function (...args) {
          if (this.collectionName === 'sessions')
            throw new mongoose.mongo.MongoServerError({
              code: 91,
              errmsg: 'synthetic Session storage failure',
            });
          return native.apply(this, args);
        },
      );
    } else if (mode === 'unresolved') {
      const start = mongoose.connection.startSession.bind(mongoose.connection);
      let started = 0;
      hook = context.mock.method(mongoose.connection, 'startSession', async (...args) => {
        const session = await start(...args),
          commit = session.commitTransaction.bind(session);
        if (++started === 2)
          session.commitTransaction = async () => {
            await commit();
            throw unknown();
          };
        return session;
      });
    } else {
      const native = mongoose.mongo.Collection.prototype.findOne;
      hook = context.mock.method(
        mongoose.mongo.Collection.prototype,
        'findOne',
        async function (...args) {
          const row = await native.apply(this, args);
          if (args[1]?.readConcern?.level === 'majority') elapsed = 30001;
          return row;
        },
      );
    }
    let reply;
    try {
      reply = await post(app(service({ testMonotonicClock: () => elapsed })), fixture.token);
    } finally {
      hook.mock.restore();
    }
    assert.equal(reply.status, 503);
    assert.equal(reply.body.code, 'AUTHENTICATION_UNAVAILABLE');
    assert.equal(reply.headers['set-cookie'], undefined);
    assert.equal((await load(fixture)).currentGeneration, mode === 'rollback' ? 0 : 1);
    assert.equal(await sessions().countDocuments(), 1);
    assert.equal((await load(fixture)).revokedAt, null);
    assert.equal(await events().countDocuments(), 0);
    assert.ok(await limiter(policies.refreshIp, 'ip', ip));
  }
});

test('real committed rotation after response close preserves one counted Session without cookie or automatic recovery', async () => {
  await reset();
  const fixture = await pair();
  let entered, release;
  const started = new Promise((resolve) => {
      entered = resolve;
    }),
    pending = new Promise((resolve) => {
      release = resolve;
    });
  const stalled = {
    ...rate,
    withTransaction: (work) =>
      rate.withTransaction(async (session) => {
        const value = await work(session);
        entered();
        await pending;
        return value;
      }),
  };
  let settled;
  const done = new Promise((resolve) => {
    settled = resolve;
  });
  const rotation = service({ rateLimits: stalled });
  const application = app({
    refresh: async (...args) => {
      try {
        return await rotation.refresh(...args);
      } finally {
        settled();
      }
    },
  });
  const { Duplex } = require('node:stream'),
    { IncomingMessage, ServerResponse } = require('node:http');
  const socket = new Duplex({
    read() {},
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  Object.defineProperty(socket, 'remoteAddress', { value: ip });
  const req = new IncomingMessage(socket);
  Object.assign(req, {
    method: 'POST',
    url: '/api/auth/refresh',
    httpVersion: '1.1',
    httpVersionMajor: 1,
    httpVersionMinor: 1,
    headers: {
      ...browser,
      cookie: `unicon-refresh-dev-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa=${fixture.token}`,
    },
  });
  req.rawHeaders = Object.entries(req.headers).flat();
  req.once('end', () => {
    req.complete = true;
  });
  const res = new ServerResponse(req);
  res.assignSocket(socket);
  application(req, res);
  req.push(null);
  await started;
  assert.equal((await load(fixture)).currentGeneration, 0);
  const closed = new Promise((resolve) => res.once('close', resolve));
  res.destroy();
  await closed;
  release();
  await done;
  await new Promise((resolve) => setImmediate(resolve));
  const saved = await load(fixture);
  assert.equal(saved.currentGeneration, 1);
  assert.equal(saved.revokedAt, null);
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal(await events().countDocuments(), 0);
  assert.equal(res.getHeader('Set-Cookie'), undefined);
  assert.equal(res.writableEnded, false);
  socket.destroy();
});
