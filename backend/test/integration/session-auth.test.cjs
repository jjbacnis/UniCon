/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies unmounted P5 bearer authorization and atomic telemetry against isolated owned MongoDB state.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { authenticationEnvironment } = require('../support/authentication-config.cjs');
const { dispatch } = require('../support/http.cjs');
const { parseAuthenticationSettings } = require('../../dist/config/authentication');
const { ensureRateLimitIndexes } = require('../../dist/shared/rate-limit/rate-limit.model');
const { createRateLimitService } = require('../../dist/shared/rate-limit/rate-limit.service');
const {
  ensureSessionIndexes,
  sessionRecordSchema,
} = require('../../dist/modules/sessions/sessions.model');
const { createSessionService } = require('../../dist/modules/sessions/sessions.service');
const {
  createSessionAuthorization,
  applicableSessionDeadline,
} = require('../../dist/modules/sessions/sessions.auth-facts');
const { canManageOtherSessions } = require('../../dist/modules/sessions/sessions.policy');
const { createAccessTokens } = require('../../dist/modules/auth/access-token');
const { createSessionAuthenticate } = require('../../dist/middleware/session-authenticate');
const {
  requireFullSession,
  requireOtherSessionManagement,
} = require('../../dist/middleware/session-scope');
const requireAdmin = require('../../dist/middleware/require-admin');
const { errorHandler } = require('../../dist/middleware/error-handler');
const User = require('../../dist/modules/users/users.model');
const context = useTestDatabase();
const secret = 'synthetic-access-test-only-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
const settings = parseAuthenticationSettings(authenticationEnvironment(), 'test', secret);
const epoch = Date.parse('2035-01-01T00:00:00.000Z');
let clock = epoch;
const db = () => mongoose.connection.db;
const users = () => db().collection('users');
const sessions = () => db().collection('sessions', { promoteBuffers: true });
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
const authorization = createSessionAuthorization({
  connection: mongoose.connection,
  environment: 'test',
  activityUpdateSeconds: settings.policies.sessions.activityUpdateSeconds,
  testClock: () => new Date(clock),
});
const tokens = createAccessTokens({
  secret,
  issuer: settings.access.issuer,
  audience: settings.access.audience,
  lifetimeSeconds: settings.policies.sessions.accessTokenSeconds,
});
function harness() {
  const app = express();
  app.use(createSessionAuthenticate(tokens, authorization));
  app.get('/me', (req, res) =>
    res.json({ success: true, data: { id: req.actor.id, scope: req.authSession.scope } }),
  );
  app.get('/resource', requireFullSession, (_req, res) => res.json({ success: true }));
  app.get('/admin', requireFullSession, requireAdmin, (_req, res) => res.json({ success: true }));
  app.get('/manage', requireOtherSessionManagement, (_req, res) => res.json({ success: true }));
  app.use(errorHandler);
  return app;
}
async function reset() {
  clock = epoch;
  await sessions().deleteMany({});
  await users().deleteMany({});
}
async function pair(complete = true, admin = false) {
  const user = {
    _id: new mongoose.Types.ObjectId(),
    email: `${new mongoose.Types.ObjectId()}@college.invalid`,
    status: 'active',
    admin,
    emailVerifiedAt: new Date(clock - 1000),
    institutionId: new mongoose.Types.ObjectId(),
    onboardingCompletedAt: complete ? new Date(clock - 500) : null,
    hashed_password: 'synthetic-field-must-not-be-projected',
    firstName: 'synthetic-profile-must-not-be-projected',
    qrToken: `synthetic-qr-${new mongoose.Types.ObjectId()}`,
  };
  await users().insertOne(user);
  const created = await creation.create({
    userId: user._id.toHexString(),
    browser: 'Synthetic Browser',
    os: 'Synthetic OS',
  });
  const row = await sessions().findOne({ _id: new mongoose.Types.ObjectId(created.id) });
  const issued = issue(row);
  return { user, row, token: issued.accessToken, claims: tokens.verify(issued.accessToken) };
}
function issue(row) {
  return tokens.issue({
    userId: row.userId.toHexString(),
    sessionId: row._id.toHexString(),
    purpose: row.scope,
    credentialVersion: row.credentialVersion,
    now: new Date(clock),
    deadline:
      row.scope === 'onboarding'
        ? new Date(Math.min(row.idleExpiresAt, row.onboardingExpiresAt))
        : row.idleExpiresAt,
  });
}
const request = (token, url = '/me') =>
  dispatch(harness(), { url, headers: { authorization: `Bearer ${token}` } });
const stored = (row) => sessions().findOne({ _id: row._id });
function withoutActivity(row) {
  const stable = { ...row };
  delete stable.lastActiveAt;
  return stable;
}
before(
  async () => {
    await context.ready;
    await User.createCollection();
    await User.createIndexes();
    await ensureRateLimitIndexes(mongoose.connection);
    await ensureSessionIndexes(mongoose.connection);
    await authorization.ready();
  },
  { timeout: 20000 },
);

test('unmounted HTTP middleware authenticates current full/onboarding state and retains scope/admin boundaries', async () => {
  await reset();
  const restricted = await pair(false, true);
  assert.equal((await request(restricted.token)).status, 200);
  for (const url of ['/resource', '/admin'])
    assert.equal((await request(restricted.token, url)).body.code, 'ONBOARDING_REQUIRED');
  assert.equal(
    (await request(restricted.token, '/manage')).body.code,
    'SESSION_MANAGEMENT_RESTRICTED',
  );
  const full = await pair();
  assert.equal((await request(full.token, '/resource')).status, 200);
  assert.equal((await request(full.token, '/admin')).body.code, 'ADMIN_REQUIRED');
  await users().updateOne({ _id: full.user._id }, { $set: { admin: true } });
  assert.equal((await request(full.token, '/admin')).status, 200);
  await users().updateOne({ _id: full.user._id }, { $set: { admin: false } });
  assert.equal((await request(full.token, '/admin')).body.code, 'ADMIN_REQUIRED');
  const result = await request(full.token);
  assert.doesNotMatch(
    JSON.stringify(result.body),
    /hashed_password|currentTokenDigest|firstName|qrToken|refreshToken/,
  );
});
test('revoked/expired/missing/mismatched Sessions reject otherwise signed credentials', async () => {
  await reset();
  const fixture = await pair();
  await sessions().updateOne(
    { _id: fixture.row._id },
    { $set: { revokedAt: new Date(clock), revocationReason: 'synthetic revocation' } },
  );
  assert.equal((await request(fixture.token)).body.code, 'SESSION_REVOKED');
  await reset();
  const expired = await pair();
  clock = expired.row.idleExpiresAt.getTime();
  assert.equal((await request(expired.token)).body.code, 'SESSION_EXPIRED');
  clock = epoch;
  for (const patch of [
    { sid: new mongoose.Types.ObjectId().toHexString() },
    { sub: new mongoose.Types.ObjectId().toHexString() },
    { credentialVersion: 2 },
    { purpose: 'onboarding' },
  ]) {
    const token = jwt.sign({ ...expired.claims, ...patch }, secret, { algorithm: 'HS256' });
    const response = await request(token);
    assert.equal(response.body.code, patch.sid ? 'SESSION_EXPIRED' : 'ACCESS_TOKEN_INVALID');
  }
});
test('User status/missing/incomplete facts are current and JWT cannot carry admin/status authority', async () => {
  await reset();
  const fixture = await pair();
  for (const [status, code] of [
    ['suspended', 'ACCOUNT_INACTIVE'],
    ['deleted', 'ACCOUNT_UNAVAILABLE'],
    ['unknown', 'ACCOUNT_INACTIVE'],
  ]) {
    await users().updateOne({ _id: fixture.user._id }, { $set: { status } });
    assert.equal((await request(fixture.token)).body.code, code);
  }
  await users().updateOne(
    { _id: fixture.user._id },
    { $set: { status: 'active', onboardingCompletedAt: null } },
  );
  assert.equal((await request(fixture.token)).body.code, 'ONBOARDING_REQUIRED');
  const forged = jwt.sign({ ...fixture.claims, admin: true, status: 'active' }, secret, {
    algorithm: 'HS256',
  });
  assert.equal((await request(forged, '/admin')).body.code, 'ACCESS_TOKEN_MALFORMED');
  await users().deleteOne({ _id: fixture.user._id });
  assert.equal((await request(fixture.token)).body.code, 'ACCOUNT_UNAVAILABLE');
});
test('retained past onboarding deadline does not invalidate full schema/count/permissions or JWT lifetime', async () => {
  await reset();
  const fixture = await pair();
  for (let i = 1; i < 20; i++) await creation.create({ userId: fixture.user._id.toHexString() });
  const history = new Date(epoch + 86400000);
  clock = epoch + 2 * 86400000;
  await sessions().updateMany(
    { userId: fixture.user._id },
    { $set: { onboardingExpiresAt: history } },
  );
  const row = await stored(fixture.row);
  assert.equal(sessionRecordSchema.safeParse(row).success, true);
  assert.equal(canManageOtherSessions(row, new Date(clock)), true);
  await assert.rejects(
    creation.create({ userId: fixture.user._id.toHexString() }),
    (error) => error.errorCode === 'SESSION_LIMIT_REACHED',
  );
  const token = issue(row);
  assert.equal(token.expiresIn, 900);
  const fresh = tokens.verify(token.accessToken),
    state = await authorization.load(fresh);
  assert.equal(applicableSessionDeadline(state.session).getTime(), row.idleExpiresAt.getTime());
  assert.equal((await request(token.accessToken, '/manage')).status, 200);
});
test('old onboarding credentials cannot gain full permission after synthetic same-Session epoch elevation', async () => {
  await reset();
  const fixture = await pair(false);
  // Synthetic P6-style storage transition only; no completion endpoint or refresh issuance is implemented.
  await users().updateOne(
    { _id: fixture.user._id },
    { $set: { onboardingCompletedAt: new Date(clock) } },
  );
  assert.equal((await request(fixture.token)).body.data.scope, 'onboarding');
  assert.equal((await request(fixture.token, '/resource')).body.code, 'ONBOARDING_REQUIRED');
  await sessions().updateOne(
    { _id: fixture.row._id },
    {
      $set: {
        scope: 'full',
        credentialVersion: 2,
        idleExpiresAt: new Date(clock + 30 * 86400000),
        currentTokenDigest: crypto.randomBytes(32),
      },
      $inc: { mutationVersion: 1 },
    },
  );
  assert.equal((await request(fixture.token)).body.code, 'ACCESS_TOKEN_INVALID');
  assert.equal(
    (await request(issue(await stored(fixture.row)).accessToken, '/resource')).status,
    200,
  );
});
test('simultaneous due touches modify lastActiveAt exactly once and preserve every other stored field', async () => {
  await reset();
  const fixture = await pair();
  clock += 300000;
  const snapshot = await authorization.load(fixture.claims),
    before = await stored(fixture.row);
  const outcomes = await Promise.all(
    Array.from({ length: 20 }, () => authorization.touch(snapshot, fixture.claims)),
  );
  assert.equal(outcomes.filter(Boolean).length, 1);
  const after = await stored(fixture.row);
  assert.equal(after.lastActiveAt.getTime(), clock);
  assert.deepEqual(withoutActivity(after), withoutActivity(before));
  clock += 299999;
  assert.equal(
    await authorization.touch(await authorization.load(fixture.claims), fixture.claims),
    false,
  );
});
test('revoke and expiry committing between authorization read and due touch prevent mutation', async () => {
  await reset();
  const fixture = await pair();
  clock += 300000;
  const snapshot = await authorization.load(fixture.claims),
    before = await stored(fixture.row);
  await sessions().updateOne(
    { _id: fixture.row._id },
    {
      $set: { revokedAt: new Date(clock), revocationReason: 'synthetic revoke before touch' },
      $inc: { mutationVersion: 1 },
    },
  );
  await assert.rejects(
    authorization.touch(snapshot, fixture.claims),
    (error) => error.errorCode === 'SESSION_REVOKED',
  );
  assert.equal((await stored(fixture.row)).lastActiveAt.getTime(), before.lastActiveAt.getTime());
  await reset();
  const expiring = await pair(false);
  clock += 300000;
  const valid = await authorization.load(expiring.claims);
  clock = expiring.row.onboardingExpiresAt.getTime();
  await assert.rejects(
    authorization.touch(valid, expiring.claims),
    (error) => error.errorCode === 'SESSION_EXPIRED',
  );
  assert.equal((await stored(expiring.row)).lastActiveAt.getTime(), epoch);
});
test('epoch change defeats a stale touch; same-epoch refresh-state mutation remains untouched and keeps Access JWT valid', async () => {
  await reset();
  const fixture = await pair();
  clock += 300000;
  const snapshot = await authorization.load(fixture.claims);
  await sessions().updateOne(
    { _id: fixture.row._id },
    { $inc: { credentialVersion: 1, mutationVersion: 1 } },
  );
  await assert.rejects(
    authorization.touch(snapshot, fixture.claims),
    (error) => error.errorCode === 'ACCESS_TOKEN_INVALID',
  );
  assert.equal((await stored(fixture.row)).lastActiveAt.getTime(), epoch);
  await reset();
  const changedScope = await pair(false);
  clock += 300000;
  const restrictedSnapshot = await authorization.load(changedScope.claims);
  // Deliberately inconsistent synthetic transition proves purpose matching independently of epoch matching.
  await sessions().updateOne({ _id: changedScope.row._id }, { $set: { scope: 'full' } });
  await assert.rejects(
    authorization.touch(restrictedSnapshot, changedScope.claims),
    (error) => error.errorCode === 'ACCESS_TOKEN_INVALID',
  );
  assert.equal((await stored(changedScope.row)).lastActiveAt.getTime(), epoch);
  await reset();
  const refresh = await pair();
  clock += 300000;
  const current = await authorization.load(refresh.claims),
    digest = crypto.randomBytes(32);
  await Promise.all([
    authorization.touch(current, refresh.claims),
    sessions().updateOne(
      { _id: refresh.row._id },
      {
        $set: {
          currentGeneration: 1,
          currentTokenDigest: digest,
          lastRotatedAt: new Date(clock),
          lastRefreshedAt: new Date(clock),
          recentConsumptions: [
            {
              generation: 0,
              tokenDigest: refresh.row.currentTokenDigest,
              consumedAt: new Date(clock),
            },
          ],
        },
        $inc: { mutationVersion: 1 },
      },
    ),
  ]);
  const row = await stored(refresh.row);
  assert.deepEqual(row.currentTokenDigest, digest);
  assert.equal(row.currentGeneration, 1);
  assert.equal(row.mutationVersion, 2);
  assert.equal(row.credentialVersion, 1);
  assert.equal(row.idleExpiresAt.getTime(), refresh.row.idleExpiresAt.getTime());
  assert.equal(row.managementAllowedAt.getTime(), refresh.row.managementAllowedAt.getTime());
  assert.equal((await request(refresh.token)).status, 200);
});
test('expired/future/overlong JWTs cannot touch activity and do not renew Session expiration', async () => {
  await reset();
  const fixture = await pair();
  clock += 900000;
  assert.equal((await request(fixture.token)).body.code, 'ACCESS_TOKEN_EXPIRED');
  assert.equal((await stored(fixture.row)).lastActiveAt.getTime(), epoch);
  const seconds = clock / 1000;
  for (const patch of [
    { iat: seconds + 1, exp: seconds + 901 },
    { iat: seconds, exp: seconds + 901 },
  ]) {
    const response = await request(
      jwt.sign({ ...fixture.claims, ...patch }, secret, { algorithm: 'HS256' }),
    );
    assert.equal(response.body.code, 'ACCESS_TOKEN_INVALID');
  }
  assert.equal(
    (await stored(fixture.row)).idleExpiresAt.getTime(),
    fixture.row.idleExpiresAt.getTime(),
  );
});
