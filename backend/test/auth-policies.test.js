/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Retains account/admin/owner policy regressions with current facts and narrow P5 native projections.
 */
const assert = require('node:assert/strict'),
  { test } = require('node:test'),
  { Types } = require('mongoose');
const { requireActiveAccount, canUpdateEvent } = require('../dist/shared/authorization');
const {
  validateSessionAccount,
  loadSessionAccount,
  sessionAccountProjection,
} = require('../dist/modules/users/users.auth-facts');
const id = new Types.ObjectId(),
  now = new Date(),
  source = {
    _id: id,
    email: 'current@college.invalid',
    status: 'active',
    admin: false,
    onboardingCompletedAt: null,
  };
test('current missing/deleted/suspended/unknown accounts and nonboolean admin fail closed without coercion', () => {
  for (const raw of [
    null,
    { ...source, status: 'deleted' },
    { ...source, status: 'suspended' },
    { ...source, status: undefined },
    { ...source, admin: 'true' },
    { ...source, admin: 1 },
  ])
    assert.throws(() => validateSessionAccount(raw, id, now));
  assert.equal(validateSessionAccount(source, id, now).actor.admin, false);
  assert.equal(validateSessionAccount({ ...source, admin: true }, id, now).actor.admin, true);
  assert.throws(() => requireActiveAccount(null));
});
test('current account load uses exact narrow projection once and storage failures remain distinguishable', async () => {
  let calls = 0;
  const connection = {
    db: {
      collection: (name) => {
        assert.equal(name, 'users');
        return {
          findOne: async (filter, options) => {
            calls++;
            assert.deepEqual(filter, { _id: id });
            assert.deepEqual(options.projection, sessionAccountProjection);
            return source;
          },
        };
      },
    },
  };
  assert.equal((await loadSessionAccount(connection, id, now)).actor.email, source.email);
  assert.equal(calls, 1);
  connection.db.collection = () => {
    throw new Error('synthetic storage error');
  };
  await assert.rejects(loadSessionAccount(connection, id, now), /synthetic storage error/);
});
test('malformed persisted facts are not repaired by hydration/normalization defaults', () => {
  for (const change of [
    { email: ' CURRENT@college.invalid ' },
    { onboardingCompletedAt: undefined },
    { onboardingCompletedAt: new Date(+now + 1000) },
    { _id: 'invalid' },
  ])
    assert.throws(() => validateSessionAccount({ ...source, ...change }, id, now));
});
test('Event policy retains valid matching owner only, regardless of administrative role', () => {
  for (const admin of [true, false]) {
    assert.equal(canUpdateEvent({ id: id.toHexString(), admin }, id.toHexString()), true);
    assert.equal(
      canUpdateEvent({ id: new Types.ObjectId().toHexString(), admin }, id.toHexString()),
      false,
    );
    for (const owner of [undefined, null, 'invalid'])
      assert.equal(canUpdateEvent({ id: id.toHexString(), admin }, owner), false);
  }
});
