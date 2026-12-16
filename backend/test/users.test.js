/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies projected lean self/admin reads, exact DTOs and fail-closed persistence facts without profile writes.
 */
const assert = require('node:assert/strict'),
  { test } = require('node:test'),
  { Types } = require('mongoose');
const { profilePrivacyDefaults } = require('../dist/modules/users/users.profile.validation');
const User = require('../dist/modules/users/users.model'),
  Institution = require('../dist/modules/institutions/institutions.model'),
  service = require('../dist/modules/users/users.service');
const uid = new Types.ObjectId(),
  iid = new Types.ObjectId(),
  now = new Date('2035-01-01T00:00:00Z');
const college = {
  _id: iid,
  name: 'Synthetic College',
  shortName: 'Synthetic',
  slug: 'synthetic-college',
};
const user = {
  _id: uid,
  email: 'self@college.invalid',
  emailVerifiedAt: now,
  institutionId: iid,
  status: 'active',
  admin: false,
  onboardingCompletedAt: null,
};
function query(value) {
  return {
    maxTimeMS(ms) {
      assert.equal(ms, 5000);
      return this;
    },
    lean: async () => value,
  };
}
test('self read uses only inclusive projections and lean; exact identity/onboarding DTO excludes mutable admin/counters', async (context) => {
  context.mock.method(User, 'findById', (id, projection) => {
    assert.equal(id, uid.toHexString());
    assert.deepEqual(projection, service.selfUserProjection);
    return query({ ...user, sessionMutationVersion: 10 });
  });
  context.mock.method(Institution, 'findById', (id, projection) => {
    assert.ok(id.equals(iid));
    assert.deepEqual(projection, { _id: 1, name: 1, shortName: 1, slug: 1 });
    return query({ ...college, emailDomains: ['private.invalid'] });
  });
  assert.deepEqual(await service.me(uid.toHexString()), {
    id: uid.toHexString(),
    email: user.email,
    emailVerifiedAt: now.toISOString(),
    institution: {
      id: iid.toHexString(),
      name: college.name,
      shortName: college.shortName,
      slug: college.slug,
    },
    onboardingCompletedAt: null,
    onboardingState: 'incomplete',
    birthday: null,
    bio: null,
    education: { program: null, semester: null, expectedGraduation: null },
    lifestyle: { homeCountry: null, city: null, housing: null, languages: null },
    privacy: profilePrivacyDefaults,
  });
});
test('administrator listing uses its independent narrow projection and retains empty list behavior', async (context) => {
  let rows = [{ ...user, admin: true, firstName: 'Synthetic' }];
  context.mock.method(User, 'find', (filter, projection) => {
    assert.deepEqual(filter, {});
    assert.deepEqual(projection, service.adminUserProjection);
    return query(rows);
  });
  assert.deepEqual(await service.usersList(), [
    {
      id: uid.toHexString(),
      email: user.email,
      admin: true,
      status: 'active',
      firstName: 'Synthetic',
      fullName: 'Synthetic',
    },
  ]);
  rows = [];
  assert.deepEqual(await service.usersList(), []);
});
test('missing/inactive/malformed self and admin data fail closed rather than receiving hydration defaults', async (context) => {
  let row = user,
    organization = college;
  context.mock.method(User, 'findById', () => query(row));
  context.mock.method(Institution, 'findById', () => query(organization));
  context.mock.method(User, 'find', () => query([row]));
  for (const change of [
    { emailVerifiedAt: undefined },
    { institutionId: 'bad' },
    { firstName: null },
    { onboardingCompletedAt: undefined },
    { avatarUrl: 123 },
  ]) {
    row = { ...user, ...change };
    await assert.rejects(service.me(uid.toHexString()));
  }
  for (const status of ['deleted', 'suspended']) {
    row = { ...user, status };
    await assert.rejects(service.me(uid.toHexString()));
  }
  row = null;
  await assert.rejects(
    service.me(uid.toHexString()),
    (error) => error.errorCode === 'ACCOUNT_UNAVAILABLE',
  );
  row = user;
  for (const bad of [
    null,
    { ...college, name: ' Synthetic College ' },
    { ...college, _id: new Types.ObjectId() },
  ]) {
    organization = bad;
    await assert.rejects(service.me(uid.toHexString()));
  }
  row = { ...user, admin: 'true' };
  await assert.rejects(
    service.usersList(),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
});
test('database read failures propagate and no update/delete capability remains', async (context) => {
  const failure = new Error('synthetic database failure');
  context.mock.method(User, 'findById', () => {
    throw failure;
  });
  await assert.rejects(service.me(uid.toHexString()), (error) => error === failure);
  assert.equal(service.updateMe, undefined);
  assert.equal(service.softDeleteMe, undefined);
});
