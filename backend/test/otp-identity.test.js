/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests narrow identity contracts, registration guard predicates and callback lifetimes without DB or network.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const { createOtpIdentityResolver } = require('../dist/modules/users/users.otp-identity');
const {
  lockInstitutionForRegistration,
} = require('../dist/modules/institutions/institutions.registration-fence');
const {
  withTransactionAttempt,
  captureTransactionAttempt,
} = require('../dist/shared/database/transaction-attempt');
const Institution = require('../dist/modules/institutions/institutions.model');
const { createInstitutionSchema } = require('../dist/modules/institutions/institutions.validation');
const now = new Date('2035-01-01T00:00:00Z'),
  institutionId = new mongoose.Types.ObjectId();
const proof = {
  email: 'owner@college.invalid',
  institutionId: institutionId.toHexString(),
  verifiedAt: now,
};
const code = (expected) => (error) => error.errorCode === expected;
const session = () => {
  let active = true;
  return {
    inTransaction: () => active,
    abortTransaction: async () => {
      active = false;
    },
  };
};
function resolverFixture(
  row = null,
  indexes = true,
  institution = {
    _id: institutionId,
    emailDomains: ['college.invalid'],
    registrationEnabled: true,
  },
) {
  const seen = [];
  let inserts = 0;
  const connection = {
    readyState: 1,
    db: {
      collection: (collection) => ({
        listIndexes: () => ({
          toArray: async () =>
            indexes
              ? [{ key: { [collection === 'users' ? 'email' : 'emailDomains']: 1 }, unique: true }]
              : [],
        }),
        findOne: async (filter, options) => {
          seen.push({ collection, filter, options });
          return collection === 'institutions' ? institution : row;
        },
      }),
    },
  };
  return {
    seen,
    connection,
    resolver: createOtpIdentityResolver({
      connection,
      environment: 'test',
      insertUser: async () => {
        inserts++;
      },
    }),
    inserted: () => inserts,
  };
}
test('identity preparation normalizes once, reads narrow facts and does not provision before context.create', async () => {
  const fixture = resolverFixture(),
    caller = session();
  const prepared = await withTransactionAttempt(caller, () =>
    fixture.resolver.resolveInTransaction(caller, { ...proof, email: ' OWNER@COLLEGE.INVALID ' }),
  );
  assert.equal(prepared.kind, 'prepared');
  assert.match(prepared.userId, /^[a-f0-9]{24}$/);
  assert.equal(fixture.inserted(), 0);
  assert.deepEqual(fixture.seen[0].filter, { email: proof.email });
  assert.equal(fixture.seen[0].options.session, caller);
  assert.deepEqual(fixture.seen[0].options.projection, {
    _id: 1,
    email: 1,
    institutionId: 1,
    emailVerifiedAt: 1,
  });
  await assert.rejects(prepared.provisionNewUser(caller), code('INTERNAL_ERROR'));
});
test('existing identity returns only stable ID and never supplies first-registration flags or provisioning', async () => {
  const id = new mongoose.Types.ObjectId(),
    fixture = resolverFixture({ _id: id, email: proof.email, institutionId, emailVerifiedAt: now });
  const caller = session();
  const result = await withTransactionAttempt(caller, () =>
    fixture.resolver.resolveInTransaction(caller, proof),
  );
  assert.deepEqual(result, { kind: 'existing', userId: id.toHexString() });
  assert.equal(fixture.inserted(), 0);
});
test('malformed/mismatched projected identity facts fail closed without provisioning', async () => {
  const valid = {
    _id: new mongoose.Types.ObjectId(),
    email: proof.email,
    institutionId,
    emailVerifiedAt: now,
  };
  for (const changes of [
    { institutionId: new mongoose.Types.ObjectId() },
    { institutionId: null },
    { emailVerifiedAt: undefined },
    { emailVerifiedAt: new Date(+now + 1) },
    { emailVerifiedAt: new Date(-1) },
    { email: 'OWNER@COLLEGE.INVALID' },
    { email: 'other@college.invalid' },
    { hashed_password: 'must never be projected' },
  ]) {
    const fixture = resolverFixture({ ...valid, ...changes }),
      caller = session();
    await assert.rejects(
      withTransactionAttempt(caller, () => fixture.resolver.resolveInTransaction(caller, proof)),
      code('AUTHENTICATION_UNAVAILABLE'),
    );
    assert.equal(fixture.inserted(), 0);
  }
});
test('invalid input, missing indexes and unsafe factories fail before identity/provision writes', async () => {
  const fixture = resolverFixture(),
    caller = session();
  for (const input of [
    { ...proof, verifiedAt: new Date(-1) },
    { ...proof, institutionId: 'bad' },
    { ...proof, admin: true },
    { ...proof, email: 'bad' },
  ])
    await assert.rejects(
      withTransactionAttempt(caller, () => fixture.resolver.resolveInTransaction(caller, input)),
      code('VALIDATION_ERROR'),
    );
  assert.equal(fixture.seen.length, 0);
  const missing = resolverFixture(null, false);
  await assert.rejects(
    withTransactionAttempt(caller, () => missing.resolver.resolveInTransaction(caller, proof)),
    code('AUTHENTICATION_UNAVAILABLE'),
  );
  assert.equal(missing.seen.length, 0);
  assert.throws(
    () =>
      createOtpIdentityResolver({
        connection: {},
        environment: 'production',
        insertUser: async () => {},
        testClock: () => now,
      }),
    code('INTERNAL_ERROR'),
  );
  assert.throws(
    () => createOtpIdentityResolver({ connection: {}, environment: 'test' }),
    code('INTERNAL_ERROR'),
  );
});
test('attempt guards reject wrong session, finished work and reuse in the next attempt of the same session', async () => {
  const caller = session(),
    another = session();
  let saved;
  await withTransactionAttempt(caller, async () => {
    saved = captureTransactionAttempt(caller);
    saved.assert(caller);
    assert.throws(() => saved.assert(another), code('INTERNAL_ERROR'));
    await assert.rejects(
      withTransactionAttempt(caller, async () => {}),
      code('INTERNAL_ERROR'),
    );
  });
  assert.equal(saved.isCurrent(), false);
  await withTransactionAttempt(caller, async () => {
    assert.throws(() => saved.assert(caller), code('INTERNAL_ERROR'));
    captureTransactionAttempt(caller).assert(caller);
  });
});
test('Institution version is hidden/default zero/bounded and remains outside curated input', () => {
  const path = Institution.schema.path('registrationMutationVersion');
  assert.equal(path.options.select, false);
  assert.equal(path.defaultValue, 0);
  assert.equal(path.options.max, Number.MAX_SAFE_INTEGER - 1);
  assert.equal(path.options.validate(0.5), false);
  assert.equal(
    createInstitutionSchema.safeParse({
      name: 'Synthetic College',
      shortName: 'Synthetic',
      slug: 'synthetic',
      emailDomains: ['college.invalid'],
      registrationEnabled: true,
      registrationMutationVersion: 1,
    }).success,
    false,
  );
});
test('registration fence makes a real version increment and uses DB write time without changing business timestamps', async () => {
  for (const version of [undefined, 0, 7]) {
    const caller = session();
    let seen;
    const row = {
      _id: institutionId,
      emailDomains: ['college.invalid'],
      registrationEnabled: true,
      observedAt: now,
      ...(version === undefined ? {} : { registrationMutationVersion: version }),
    };
    const connection = {
      readyState: 1,
      db: {
        collection: () => ({
          aggregate: () => ({ toArray: async () => [row] }),
          findOneAndUpdate: async (...args) => {
            seen = args;
            return { ...row, registrationMutationVersion: (version ?? 0) + 1 };
          },
        }),
      },
    };
    assert.deepEqual(
      await lockInstitutionForRegistration({
        connection,
        session: caller,
        institutionId,
        email: proof.email,
        verifiedAt: now,
        environment: 'production',
      }),
      { observedAt: now },
    );
    assert.deepEqual(
      seen[0].registrationMutationVersion,
      version === undefined ? { $exists: false } : version,
    );
    assert.equal(seen[0].registrationEnabled, true);
    assert.equal(seen[0].emailDomains, 'college.invalid');
    assert.deepEqual(seen[1], { $inc: { registrationMutationVersion: 1 } });
    assert.equal(seen[2].session, caller);
    assert.equal(seen[2].projection.observedAt, '$$NOW');
    assert.deepEqual(seen[0].$expr, { $gte: ['$$NOW', now] });
  }
});
test('unexpected lost Institution predicate is retryable, not definite disabled-registration success', async () => {
  const caller = session();
  const connection = {
    readyState: 1,
    db: {
      collection: () => ({
        aggregate: () => ({
          toArray: async () => [
            {
              _id: institutionId,
              emailDomains: ['college.invalid'],
              registrationEnabled: true,
              registrationMutationVersion: 0,
              observedAt: now,
            },
          ],
        }),
        findOneAndUpdate: async () => null,
      }),
    },
  };
  await assert.rejects(
    lockInstitutionForRegistration({
      connection,
      session: caller,
      institutionId,
      email: proof.email,
      verifiedAt: now,
      environment: 'production',
    }),
    (error) => error.retryable === true,
  );
});

test('only actual structured matching email duplicates are converted to whole-attempt retry', async () => {
  for (const detail of [
    { keyPattern: { email: 1 }, keyValue: { email: proof.email }, expected: true },
    { keyPattern: { _id: 1 }, keyValue: { _id: new mongoose.Types.ObjectId() }, expected: false },
    { keyPattern: { email: 1 }, keyValue: { email: 'other@college.invalid' }, expected: false },
    { expected: false },
  ]) {
    const error = new mongoose.mongo.MongoServerError({
      code: 11000,
      errmsg: 'synthetic duplicate',
      ...detail,
    });
    const caller = session(),
      row = {
        _id: institutionId,
        emailDomains: ['college.invalid'],
        registrationEnabled: true,
        registrationMutationVersion: 0,
        observedAt: now,
      };
    const connection = {
      readyState: 1,
      db: {
        collection: (name) => ({
          listIndexes: () => ({
            toArray: async () => [
              { key: { [name === 'users' ? 'email' : 'emailDomains']: 1 }, unique: true },
            ],
          }),
          findOne: async () => null,
          aggregate: () => ({ toArray: async () => [row] }),
          findOneAndUpdate: async () => ({ ...row, registrationMutationVersion: 1 }),
        }),
      },
    };
    const service = createOtpIdentityResolver({
      connection,
      environment: 'test',
      testClock: () => now,
      insertUser: async () => {
        throw error;
      },
    });
    await assert.rejects(
      withTransactionAttempt(caller, async () => {
        const prepared = await service.resolveInTransaction(caller, proof);
        await prepared.provisionNewUser(caller);
      }),
      (actual) => (detail.expected ? actual.retryable === true : actual === error),
    );
    assert.equal(caller.inTransaction(), false);
  }
});

test('existing identity checks exact current Institution facts read-only in the same transaction and accepts disabled registration', async () => {
  const owner = {
    _id: new mongoose.Types.ObjectId(),
    email: proof.email,
    institutionId,
    emailVerifiedAt: now,
  };
  for (const enabled of [true, false]) {
    const fixture = resolverFixture(owner, true, {
      _id: institutionId,
      emailDomains: ['staff.invalid', 'college.invalid'],
      registrationEnabled: enabled,
    });
    const caller = session();
    assert.deepEqual(
      await withTransactionAttempt(caller, () =>
        fixture.resolver.resolveInTransaction(caller, proof),
      ),
      { kind: 'existing', userId: owner._id.toHexString() },
    );
    assert.equal(fixture.seen.length, 2);
    assert.equal(fixture.seen[1].collection, 'institutions');
    assert.deepEqual(fixture.seen[1].filter, { _id: institutionId });
    assert.deepEqual(fixture.seen[1].options.projection, {
      _id: 1,
      emailDomains: 1,
      registrationEnabled: 1,
    });
    assert.equal(fixture.seen[1].options.session, caller);
    assert.equal(fixture.inserted(), 0);
  }
});
test('existing identity rejects missing/mismatched/malformed Institution facts and domain suffixes without provisioning', async () => {
  const owner = {
    _id: new mongoose.Types.ObjectId(),
    email: proof.email,
    institutionId,
    emailVerifiedAt: now,
  };
  const valid = {
    _id: institutionId,
    emailDomains: ['college.invalid'],
    registrationEnabled: false,
  };
  for (const institution of [
    null,
    { ...valid, _id: new mongoose.Types.ObjectId() },
    { ...valid, emailDomains: [] },
    { ...valid, emailDomains: ['other.invalid'] },
    { ...valid, emailDomains: ['COLLEGE.INVALID'] },
    { ...valid, emailDomains: ['college.invalid', 'college.invalid'] },
    { ...valid, registrationEnabled: undefined },
    { ...valid, registrationEnabled: 'false' },
  ]) {
    const fixture = resolverFixture(owner, true, institution),
      caller = session();
    await assert.rejects(
      withTransactionAttempt(caller, () => fixture.resolver.resolveInTransaction(caller, proof)),
      code('AUTHENTICATION_UNAVAILABLE'),
    );
    assert.equal(fixture.inserted(), 0);
  }
  const subdomain = { ...owner, email: 'owner@sub.college.invalid' };
  const fixture = resolverFixture(subdomain, true, valid),
    caller = session();
  await assert.rejects(
    withTransactionAttempt(caller, () =>
      fixture.resolver.resolveInTransaction(caller, { ...proof, email: subdomain.email }),
    ),
    code('AUTHENTICATION_UNAVAILABLE'),
  );
});
