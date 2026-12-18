/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves mounted OTP authentication with the true User model in a run-owned replica set.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { applicationSettings } = require('../support/authentication-config.cjs');
const { dispatch } = require('../support/http.cjs');
const { document, assertResponse } = require('../support/openapi.cjs');
const createApplication = require('../../dist/config/express');
const { applyAuthenticationIndexes } = require('../../dist/operator/auth-indexes');
const {
  authenticationStorageInventory,
} = require('../../dist/shared/database/authentication-storage');
const { createInstitution } = require('../../dist/modules/institutions/institutions.service');
const { deriveOtp } = require('../../dist/modules/auth/otp-code');
const { createUserProvisioner } = require('../../dist/modules/users/users.provision');
const { lockUserForSessionMutation } = require('../../dist/modules/users/users.session-fence');
const { ApplicationError } = require('../../dist/shared/errors');
const User = require('../../dist/modules/users/users.model');
const context = useTestDatabase();
const config = applicationSettings();
const app = createApplication(config);
const db = () => mongoose.connection.db;
const browser = { origin: 'http://localhost:5173', 'x-unicon-client': 'web' };
let institution;
const collection = (name) => db().collection(name);
const call = async (url, { body, token, cookie, method = 'POST' } = {}) => {
  const reply = await dispatch(app, {
    url,
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      ...browser,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { cookie } : {}),
    },
  });
  const path = url.replace(/\/sessions\/[a-f0-9]{24}$/, '/sessions/{id}');
  if (document.paths[path]?.[method.toLowerCase()]) assertResponse(method, path, reply);
  return reply;
};
async function reset() {
  for (const { name } of authenticationStorageInventory) await collection(name).deleteMany({});
  institution = await createInstitution({
    name: 'Synthetic College',
    shortName: 'Synthetic',
    slug: 'synthetic-college',
    emailDomains: ['college.invalid'],
    registrationEnabled: true,
  });
}
async function challenge(email = 'owner@college.invalid') {
  const reply = await call('/api/auth/request-code', { body: { email } });
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  const slot = await collection('otpChallenges').findOne({
    challengeId: reply.body.data.challengeId,
  });
  assert.ok(slot);
  const code = deriveOtp(
    {
      challengeId: slot.challengeId,
      email: slot.email,
      institutionId: slot.institutionId.toHexString(),
      keyId: slot.keyId,
      purpose: slot.purpose,
      createdAt: slot.createdAt,
    },
    config.authentication.otpKeys,
  );
  return { challengeId: slot.challengeId, code };
}
async function login(email) {
  const reply = await call('/api/auth/verify-code', { body: await challenge(email) });
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  return {
    token: reply.body.data.accessToken,
    cookie: String(reply.headers['set-cookie']).split(';')[0],
    reply,
  };
}
before(async () => {
  await context.ready;
  assert.deepEqual(await applyAuthenticationIndexes(mongoose.connection), { status: 'ready' });
});
test('mounted registration persists real-model identity/defaults and authoritative timestamps; native fences leave updatedAt unchanged', async () => {
  await reset();
  const credentials = await login();
  const user = await collection('users').findOne({ email: 'owner@college.invalid' });
  const slot = await collection('otpChallenges').findOne({ email: user.email });
  for (const key of ['createdAt', 'updatedAt', 'emailVerifiedAt'])
    assert.deepEqual(user[key], slot.consumedAt);
  assert.equal(user.institutionId.toHexString(), institution.id);
  assert.equal(user.admin, false);
  assert.equal(user.status, 'active');
  assert.equal(user.onboardingCompletedAt, null);
  assert.equal(user.sessionMutationVersion, 1);
  for (const key of ['hashed_password', 'qrToken', 'password']) assert.equal(user[key], undefined);
  const self = await call('/api/users/me', { method: 'GET', token: credentials.token });
  assert.equal(self.status, 200, JSON.stringify(self.body));
  assert.equal(self.body.data.onboardingState, 'incomplete');
  assert.equal(self.body.data.institution.id, institution.id);
  assert.equal(self.body.data.admin, undefined);
  const session = await mongoose.connection.startSession();
  try {
    await session.withTransaction(() =>
      lockUserForSessionMutation({
        connection: mongoose.connection,
        session,
        userId: user._id,
        environment: 'test',
      }),
    );
  } finally {
    await session.endSession();
  }
  const after = await collection('users').findOne({ _id: user._id });
  assert.deepEqual(after.updatedAt, user.updatedAt);
  assert.equal(after.sessionMutationVersion, 2);
});
test('real Mongoose timestamp middleware preserves synthetic DB proof time rather than host time, including duplicate index errors', async () => {
  await reset();
  const verifiedAt = new Date('2035-01-01T12:00:00.123Z');
  const draft = {
    userId: new mongoose.Types.ObjectId().toHexString(),
    email: 'draft@college.invalid',
    institutionId: institution.id,
    emailVerifiedAt: verifiedAt,
    status: 'active',
    admin: false,
    onboardingCompletedAt: null,
    sessionMutationVersion: 0,
  };
  const session = await mongoose.connection.startSession();
  try {
    await session.withTransaction(() => createUserProvisioner(mongoose.connection)(draft, session));
    const persisted = await collection('users').findOne({ email: draft.email });
    for (const key of ['createdAt', 'updatedAt', 'emailVerifiedAt'])
      assert.deepEqual(persisted[key], verifiedAt);
    assert.equal(persisted.sessionMutationVersion, 0);
    await assert.rejects(
      session.withTransaction(() =>
        createUserProvisioner(mongoose.connection)(
          { ...draft, userId: new mongoose.Types.ObjectId().toHexString() },
          session,
        ),
      ),
      (error) =>
        error instanceof mongoose.mongo.MongoServerError &&
        error.code === 11000 &&
        error.keyPattern.email === 1,
    );
  } finally {
    await session.endSession();
  }
  assert.equal(await User.countDocuments(), 1);
});
test('mounted Session list is read-only, rotation preserves onboarding deadline, logout immediately invalidates Access', async () => {
  await reset();
  const credentials = await login();
  const beforeUser = await collection('users').findOne({});
  const beforeSession = await collection('sessions').findOne({});
  const list = await call('/api/sessions', { method: 'GET', token: credentials.token });
  assert.equal(list.status, 200, JSON.stringify(list.body));
  assert.equal(list.body.data.activeCount, list.body.data.sessions.length);
  assert.equal(list.body.data.currentSessionId, beforeSession._id.toHexString());
  assert.deepEqual(await collection('users').findOne({}), beforeUser);
  assert.deepEqual(await collection('sessions').findOne({}), beforeSession);
  const renamed = await call(`/api/sessions/${beforeSession._id}`, {
    method: 'PATCH',
    token: credentials.token,
    body: { name: 'Synthetic browser' },
  });
  assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
  assert.equal(renamed.body.data.name, 'Synthetic browser');
  const afterRename = await collection('sessions').findOne({});
  assert.equal(afterRename.name, 'Synthetic browser');
  assert.deepEqual({ ...afterRename, name: beforeSession.name }, beforeSession);
  const restricted = await call('/api/sessions/revoke-others', { token: credentials.token });
  assert.equal(restricted.status, 403);
  const denied = await call('/api/events', { method: 'GET', token: credentials.token });
  assert.equal(denied.status, 403);
  assert.equal(denied.body.code, 'ONBOARDING_REQUIRED');
  const rotated = await call('/api/auth/refresh', { cookie: credentials.cookie });
  assert.equal(rotated.status, 200, JSON.stringify(rotated.body));
  const afterSession = await collection('sessions').findOne({});
  assert.deepEqual(afterSession.onboardingExpiresAt, beforeSession.onboardingExpiresAt);
  assert.deepEqual(afterSession.createdAt, beforeSession.createdAt);
  const logout = await call('/api/auth/logout', {
    cookie: String(rotated.headers['set-cookie']).split(';')[0],
  });
  assert.equal(logout.status, 204);
  assert.match(String(logout.headers['set-cookie']), /Expires=Thu, 01 Jan 1970/);
  assert.ok((await collection('sessions').findOne({})).revokedAt);
  assert.equal(
    (await call('/api/users/me', { method: 'GET', token: rotated.body.data.accessToken })).status,
    401,
  );
});
test('concurrent mounted verification consumes one challenge and creates exactly one actual User and Session', async () => {
  await reset();
  const proof = await challenge();
  const results = await Promise.all(
    Array.from({ length: 6 }, () => call('/api/auth/verify-code', { body: proof })),
  );
  assert.equal(
    results.filter((reply) => reply.status === 200).length,
    1,
    JSON.stringify(results.map((reply) => reply.body.code)),
  );
  assert.equal(await User.countDocuments(), 1);
  assert.equal(await collection('sessions').countDocuments(), 1);
  assert.equal(await collection('authSecurityEvents').countDocuments(), 0);
  assert.equal((await collection('otpChallenges').findOne({})).state, 'CONSUMED');
});
test('downstream Session failure rolls back real model provisioning, Institution fence and challenge consumption', async (t) => {
  await reset();
  const proof = await challenge();
  const original = mongoose.mongo.Collection.prototype.insertOne;
  t.mock.method(mongoose.mongo.Collection.prototype, 'insertOne', async function (...args) {
    const result = await original.apply(this, args);
    if (this.collectionName === 'sessions')
      throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
    return result;
  });
  const reply = await call('/api/auth/verify-code', { body: proof });
  assert.equal(reply.status, 503, JSON.stringify(reply.body));
  assert.equal(reply.headers['set-cookie'], undefined);
  assert.equal(await User.countDocuments(), 0);
  assert.equal(await collection('sessions').countDocuments(), 0);
  assert.equal((await collection('otpChallenges').findOne({})).state, 'ACTIVE');
  assert.equal((await collection('institutions').findOne({})).registrationMutationVersion, 0);
});
test('lean self DTO rejects malformed stored profile facts without defaults or private data leakage', async () => {
  await reset();
  const credentials = await login();
  await collection('users').updateOne({}, { $set: { firstName: null } });
  const reply = await call('/api/users/me', { method: 'GET', token: credentials.token });
  assert.equal(reply.status, 503);
  assert.equal(reply.body.code, 'AUTHENTICATION_UNAVAILABLE');
  assert.equal(reply.body.data, undefined);
});
test('full mounted Access uses current MongoDB roles/status and preserves Event ownership/public/history contracts', async () => {
  await reset();
  const verifiedAt = new Date(Date.now() - 1000);
  const owner = await User.create({
    email: 'owner@college.invalid',
    institutionId: institution._id,
    emailVerifiedAt: verifiedAt,
    firstName: 'Synthetic Owner',
    onboardingCompletedAt: verifiedAt,
  });
  const admin = await User.create({
    email: 'admin@college.invalid',
    institutionId: institution._id,
    emailVerifiedAt: verifiedAt,
    firstName: 'Synthetic Administrator',
    onboardingCompletedAt: verifiedAt,
    admin: true,
  });
  const ownerCredentials = await login(owner.email);
  // Preserve the real shared provider-HTTP burst of one, including the owner's Security alert.
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const adminCredentials = await login(admin.email);
  const created = await call('/api/events', {
    token: ownerCredentials.token,
    body: {
      title: 'Synthetic mounted event',
      description: 'Safe integration fixture',
      date: '2035-01-01T12:00:00Z',
      lat: 0,
      lng: 0,
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.event.id;
  const publicRead = await call(`/api/public/events/${id}`, { method: 'GET' });
  assert.equal(publicRead.status, 200);
  assert.equal(publicRead.body.event.createdBy, undefined);
  assert.equal(publicRead.body.event.userId, undefined);
  const foreignEdit = await call(`/api/events/${id}`, {
    method: 'PATCH',
    token: adminCredentials.token,
    body: { title: 'Forbidden' },
  });
  assert.equal(foreignEdit.status, 403);
  assert.equal(foreignEdit.body.code, 'EVENT_FORBIDDEN');
  const cancelled = await call(`/api/events/${id}`, {
    method: 'PATCH',
    token: ownerCredentials.token,
    body: { status: 'cancelled' },
  });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.event.status, 'cancelled');
  assert.equal(
    (await call(`/api/events/${id}`, { method: 'DELETE', token: ownerCredentials.token })).status,
    404,
  );
  assert.equal(
    (await call(`/api/events/${id}/history`, { method: 'GET', token: ownerCredentials.token }))
      .status,
    403,
  );
  assert.equal(
    (await call(`/api/events/${id}/history`, { method: 'GET', token: adminCredentials.token }))
      .status,
    200,
  );
  assert.equal(
    (await call('/api/users', { method: 'GET', token: adminCredentials.token })).status,
    200,
  );
  await collection('users').updateOne({ _id: admin._id }, { $set: { admin: false } });
  assert.equal(
    (await call('/api/users', { method: 'GET', token: adminCredentials.token })).status,
    403,
  );
  await collection('users').updateOne({ _id: owner._id }, { $set: { status: 'suspended' } });
  assert.equal(
    (await call('/api/events', { method: 'GET', token: ownerCredentials.token })).status,
    403,
  );
  await collection('users').updateOne({ _id: owner._id }, { $set: { status: 'deleted' } });
  assert.notEqual(
    (await call('/api/users/me', { method: 'GET', token: ownerCredentials.token })).status,
    200,
  );
});

test('real OTP identity restores restricted Session, completes it, and fresh OTP resumes the same completed User', async () => {
  await reset();
  const first = await login();
  const userBefore = await collection('users').findOne({});
  const sessionBefore = await collection('sessions').findOne({});
  const restored = await call('/api/auth/refresh', { cookie: first.cookie });
  assert.equal(restored.status, 200);
  assert.equal(restored.body.data.scope, 'onboarding');
  const restoredCookie = String(restored.headers['set-cookie']).split(';')[0];
  const completed = await call('/api/users/me/complete-onboarding', {
    token: restored.body.data.accessToken,
    cookie: restoredCookie,
    body: { firstName: 'Synthetic Resume' },
  });
  assert.equal(completed.status, 200, JSON.stringify(completed.body));
  assert.equal(completed.body.data.scope, 'full');
  const sessionAfter = await collection('sessions').findOne({ _id: sessionBefore._id });
  assert.equal(sessionAfter.credentialVersion, sessionBefore.credentialVersion + 1);
  assert.equal(sessionAfter.currentGeneration, 0);
  assert.deepEqual(sessionAfter.recentConsumptions, []);
  assert.deepEqual(sessionAfter.managementAllowedAt, sessionBefore.managementAllowedAt);
  assert.equal(await collection('sessions').countDocuments(), 1);
  assert.equal(await collection('authSecurityEvents').countDocuments(), 0);
  const fullCookie = String(completed.headers['set-cookie']).split(';')[0];
  assert.equal((await call('/api/auth/logout', { cookie: fullCookie })).status, 204);
  const saved = await collection('users').findOne({ _id: userBefore._id });
  // A second real OTP delivery observes the unchanged provider-HTTP burst of one.
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const resumed = await login();
  assert.equal(resumed.reply.body.data.scope, 'full');
  assert.equal(await collection('users').countDocuments(), 1);
  const current = await collection('users').findOne({ _id: userBefore._id });
  assert.equal(current.firstName, 'Synthetic Resume');
  assert.deepEqual(current.onboardingCompletedAt, saved.onboardingCompletedAt);
  assert.deepEqual(current.updatedAt, saved.updatedAt);
});
