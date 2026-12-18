/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves mounted cross-process authentication, single-successor refresh and restart persistence under real default policies.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { fork } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { resolve } = require('node:path');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { childEnvironment, databaseTarget, verifyContainer } = require('../support/docker.cjs');
const { applicationSettings } = require('../support/authentication-config.cjs');
const { assertResponse } = require('../support/openapi.cjs');
const { applyAuthenticationIndexes } = require('../../dist/operator/auth-indexes');
const { createInstitution } = require('../../dist/modules/institutions/institutions.service');
const { deriveOtp } = require('../../dist/modules/auth/otp-code');
const { parseRefreshCredential } = require('../../dist/modules/sessions/refresh-credential');
const context = useTestDatabase();
const db = () => mongoose.connection.db;
const config = applicationSettings();
const jwtSecret = randomBytes(32).toString('hex');
let run, testId;
function startWorker(testContext, changes = {}) {
  const child = fork(resolve(__dirname, '../support/owned-app-worker.cjs'), [], {
    env: { ...childEnvironment(), NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let output = '',
    ready;
  const messages = [];
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (chunk) => {
      output = (output + chunk).slice(-16384);
    });
  const exited = new Promise((resolveExit) =>
    child.once('exit', (code, signal) => resolveExit({ code, signal })),
  );
  child.on('error', () => {});
  const initialized = new Promise((resolveReady, reject) => {
    const timer = setTimeout(() => reject(new Error('Owned app worker startup timeout')), 10000);
    child.on('message', (message) => {
      messages.push(message);
      if (message.type === 'ready') {
        ready = message;
        clearTimeout(timer);
        resolveReady(message);
      }
    });
    child.once('exit', () => {
      clearTimeout(timer);
      if (!ready) reject(new Error('Owned app worker refused startup'));
    });
    child.once('error', () => {
      clearTimeout(timer);
      reject(new Error('Owned app worker process failed'));
    });
  });
  async function stop(signal = 'SIGTERM') {
    if (child.exitCode !== null || child.signalCode !== null) return exited;
    child.kill(signal);
    let timer;
    try {
      return await Promise.race([
        exited,
        new Promise((_resolve, reject) => {
          timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(new Error('Owned app worker shutdown timeout'));
          }, 5500);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  testContext.after(() => stop());
  child.send({ run, testId, jwtSecret, ...changes });
  return { initialized, stop, exited, messages, output: () => output };
}
async function call(worker, path, { method = 'POST', body, token, cookie } = {}) {
  const { port } = await worker.initialized;
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    signal: AbortSignal.timeout(5000),
    headers: {
      origin: 'http://localhost:5173',
      'x-unicon-client': 'web',
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { cookie } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  const reply = {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: text ? JSON.parse(text) : undefined,
  };
  assertResponse(method, path, reply);
  return reply;
}
const cookieOf = (reply) => reply.headers['set-cookie'].split(';')[0];
before(async () => {
  await context.ready;
  run = JSON.parse(process.env.UNICON_INTEGRATION_RUN);
  testId = (await db().collection('_unicon_test_owner').findOne({ _id: 'owner' })).testId;
  databaseTarget(run, testId, context.databaseName);
  assert.equal((await applyAuthenticationIndexes(mongoose.connection)).status, 'ready');
  await createInstitution({
    name: 'Synthetic Process College',
    shortName: 'Synthetic',
    slug: 'process-college',
    emailDomains: ['process.invalid'],
    registrationEnabled: true,
  });
});
test(
  'two real app workers share proof/state, commit one refresh successor and preserve authority/debt across process death',
  { timeout: 30000 },
  async (testContext) => {
    const first = startWorker(testContext),
      second = startWorker(testContext);
    const [a, b] = await Promise.all([first.initialized, second.initialized]);
    assert.notEqual(a.pid, b.pid);
    assert.notEqual(a.port, b.port);
    const owner = await db().collection('_unicon_test_owner').findOne({ _id: 'owner' });
    const email = 'synthetic@process.invalid';
    const requested = await call(first, '/api/auth/request-code', { body: { email } });
    assert.equal(requested.status, 200);
    const repeated = await call(second, '/api/auth/request-code', { body: { email } });
    assert.deepEqual(repeated.body, requested.body);
    // Spend the remaining R1.2 burst across both processes without another delivery.
    for (const worker of [first, second]) {
      const retry = await call(worker, '/api/auth/request-code', { body: { email } });
      assert.equal(retry.status, 200);
      assert.deepEqual(retry.body, requested.body);
    }
    const slot = await db().collection('otpChallenges').findOne({ email });
    const code = deriveOtp(
      {
        challengeId: slot.challengeId,
        email,
        institutionId: slot.institutionId.toHexString(),
        keyId: slot.keyId,
        purpose: slot.purpose,
        createdAt: slot.createdAt,
      },
      config.authentication.otpKeys,
    );
    const verified = await call(second, '/api/auth/verify-code', {
      body: { challengeId: slot.challengeId, code },
    });
    assert.equal(verified.status, 200);
    assert.equal(verified.body.data.scope, 'onboarding');
    const originalCookie = cookieOf(verified);
    const initial = await db().collection('sessions').findOne({});
    const results = await Promise.all(
      [first, second].map((worker) =>
        call(worker, '/api/auth/refresh', { cookie: originalCookie }),
      ),
    );
    assert.deepEqual(results.map((reply) => reply.status).sort(), [200, 409]);
    const winner = results.findIndex((reply) => reply.status === 200);
    assert.equal(results[1 - winner].body.code, 'REFRESH_CONFLICT');
    assert.equal(results[1 - winner].headers['set-cookie'], undefined);
    const currentCookie = cookieOf(results[winner]),
      token = results[winner].body.data.accessToken;
    const current = await db().collection('sessions').findOne({});
    assert.equal(current.currentGeneration, 1);
    assert.equal(current.recentConsumptions.length, 1);
    const credential = parseRefreshCredential(currentCookie.slice(currentCookie.indexOf('=') + 1));
    assert.equal(credential.generation, current.currentGeneration);
    assert.deepEqual(current._id, initial._id);
    for (const key of [
      'createdAt',
      'managementAllowedAt',
      'onboardingExpiresAt',
      'credentialVersion',
    ])
      assert.deepEqual(current[key], initial[key]);
    const limiterBefore = await db()
      .collection('rateLimitStates')
      .find({})
      .sort({ _id: 1 })
      .toArray();
    const winningWorker = [first, second][winner];
    assert.equal((await winningWorker.stop('SIGKILL')).signal, 'SIGKILL');
    const restarted = startWorker(testContext);
    const fresh = await restarted.initialized;
    assert.notEqual(fresh.pid, [a, b][winner].pid);
    assert.deepEqual(
      await db().collection('rateLimitStates').find({}).sort({ _id: 1 }).toArray(),
      limiterBefore,
    );
    const me = await call(restarted, '/api/users/me', { method: 'GET', token });
    assert.equal(me.status, 200);
    assert.equal(me.body.data.id, current.userId.toHexString());
    const listed = await call(restarted, '/api/sessions', { method: 'GET', token });
    assert.equal(listed.status, 200);
    assert.equal(listed.body.data.activeCount, 1);
    assert.equal(listed.body.data.currentSessionId, current._id.toHexString());
    const limited = await call(restarted, '/api/auth/request-code', { body: { email } });
    assert.equal(limited.status, 429);
    assert.equal(limited.body.code, 'RATE_LIMIT_EXCEEDED');
    assert.ok(Number(limited.headers['retry-after']) > 0);
    assert.equal(await db().collection('users').countDocuments(), 1);
    assert.equal(await db().collection('sessions').countDocuments(), 1);
    assert.equal(await db().collection('emailDeliveries').countDocuments(), 1);
    assert.equal(await db().collection('authSecurityEvents').countDocuments(), 0);
    assert.equal((await db().collection('otpChallenges').findOne({ email })).state, 'CONSUMED');
    const logout = await call(restarted, '/api/auth/logout', { cookie: currentCookie });
    assert.equal(logout.status, 204);
    assert.ok((await db().collection('sessions').findOne({})).revokedAt);
    assert.equal(
      (await call([first, second][1 - winner], '/api/users/me', { method: 'GET', token })).status,
      401,
    );
    assert.deepEqual(await db().collection('_unicon_test_owner').findOne({ _id: 'owner' }), owner);
    verifyContainer(run);
    for (const worker of [first, second, restarted]) {
      for (const sensitive of [jwtSecret, originalCookie, currentCookie, token])
        assert.ok(!worker.output().includes(sensitive));
    }
    for (const worker of [[first, second][1 - winner], restarted])
      assert.equal((await worker.stop()).code, 0);
    assert.equal(
      await db().collection('users').countDocuments(),
      1,
      'Worker cleanup must not drop parent-owned storage',
    );
  },
);
test(
  'worker rejects a different derived database with no ownership marker before listen or DDL',
  { timeout: 15000 },
  async (testContext) => {
    const otherId = testId === 'f'.repeat(12) ? 'e'.repeat(12) : 'f'.repeat(12);
    const rejectedName = databaseTarget(run, otherId).databaseName;
    const listRejected = () =>
      db()
        .admin()
        .listDatabases({ nameOnly: true, filter: { name: rejectedName } });
    const before = await listRejected();
    const invalid = startWorker(testContext, { testId: otherId });
    await assert.rejects(invalid.initialized, /refused startup/);
    assert.equal((await invalid.exited).code, 1);
    assert.ok(!invalid.messages.some((message) => message.type === 'ready'));
    assert.deepEqual((await listRejected()).databases, before.databases);
    assert.equal(await db().collection('users').countDocuments(), 1);
  },
);
