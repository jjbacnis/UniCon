/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves validated real-model provisioning, owner connection/transaction and authoritative initial timestamp options.
 */
const assert = require('node:assert/strict'),
  { test } = require('node:test'),
  mongoose = require('mongoose');
const User = require('../dist/modules/users/users.model');
const { createUserProvisioner } = require('../dist/modules/users/users.provision');
const draft = () => ({
  userId: new mongoose.Types.ObjectId().toHexString(),
  email: 'new@college.invalid',
  institutionId: new mongoose.Types.ObjectId().toHexString(),
  emailVerifiedAt: new Date('2035-01-01T00:00:00Z'),
  status: 'active',
  admin: false,
  onboardingCompletedAt: null,
  sessionMutationVersion: 0,
});
test('provisioner saves a validated true User with explicit identity/defaults and timestamps:false in the same transaction', async (context) => {
  const session = { inTransaction: () => true },
    input = draft();
  let calls = 0;
  context.mock.method(User.prototype, 'save', async function (options) {
    calls++;
    assert.deepEqual(options, { session, timestamps: false });
    await this.validate();
    assert.equal(this._id.toHexString(), input.userId);
    assert.equal(this.institutionId.toHexString(), input.institutionId);
    for (const key of ['createdAt', 'updatedAt', 'emailVerifiedAt'])
      assert.deepEqual(this[key], input.emailVerifiedAt);
    assert.equal(this.admin, false);
    assert.equal(this.status, 'active');
    assert.equal(this.sessionMutationVersion, 0);
    assert.equal(this.onboardingCompletedAt, null);
    return this;
  });
  assert.equal(await createUserProvisioner(mongoose.connection)(input, session), undefined);
  assert.equal(calls, 1);
});
test('provisioner refuses absent transaction, foreign model connection and malformed/privileged drafts before save', async (context) => {
  const save = context.mock.method(User.prototype, 'save', async () => {
    assert.fail('Unexpected save');
  });
  const provision = createUserProvisioner(mongoose.connection),
    session = { inTransaction: () => true };
  await assert.rejects(provision(draft(), { inTransaction: () => false }));
  await assert.rejects(createUserProvisioner({})(draft(), session));
  for (const values of [
    { admin: true },
    { status: 'suspended' },
    { sessionMutationVersion: 1 },
    { email: ' NEW@college.invalid ' },
    { emailVerifiedAt: 'invalid' },
    { password: 'forbidden' },
  ])
    await assert.rejects(provision({ ...draft(), ...values }, session));
  assert.equal(save.mock.callCount(), 0);
});
test('model save failure propagates without retry or credential issuance from provisioning', async (context) => {
  const failure = new Error('synthetic save failure');
  let calls = 0;
  context.mock.method(User.prototype, 'save', async () => {
    calls++;
    throw failure;
  });
  await assert.rejects(
    createUserProvisioner(mongoose.connection)(draft(), { inTransaction: () => true }),
    (error) => error === failure,
  );
  assert.equal(calls, 1);
});
