/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves Step 1 identity/provisioning and Institution serialization using explicit synthetic P5 fixtures on an owned replica set.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const mongoose = require('mongoose');
const { useTestDatabase } = require('../support/database.cjs');
const { syntheticOtpUser, syntheticOtpProvisioner } = require('../support/otp-identity.cjs');
const { authenticationEnvironment } = require('../support/authentication-config.cjs');
const { parseAuthenticationSettings } = require('../../dist/config/authentication');
const {
  createTransactionCoordinator,
} = require('../../dist/shared/database/transaction-coordinator');
const { operationalDefaults } = require('../../dist/shared/rate-limit/rate-limit.policies');
const { RateLimitStorageError } = require('../../dist/shared/rate-limit/mongo-rate-limit.store');
const { createOtpIdentityResolver } = require('../../dist/modules/users/users.otp-identity');
const {
  lockInstitutionForRegistration,
} = require('../../dist/modules/institutions/institutions.registration-fence');
const { createSessionService } = require('../../dist/modules/sessions/sessions.service');
const { ensureSessionIndexes } = require('../../dist/modules/sessions/sessions.model');
const { canManageOtherSessions } = require('../../dist/modules/sessions/sessions.policy');
const { toInstitutionDTO } = require('../../dist/modules/institutions/institutions.dto');
const Institution = require('../../dist/modules/institutions/institutions.model');
const { createInstitution } = require('../../dist/modules/institutions/institutions.service');
const User = require('../../dist/modules/users/users.model');
const context = useTestDatabase();
const settings = parseAuthenticationSettings(
  authenticationEnvironment(),
  'test',
  'synthetic-identity-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
);
const epoch = Date.parse('2035-01-01T00:00:00Z');
let clock = epoch,
  institutionId;
const db = () => mongoose.connection.db;
const users = () => db().collection('users');
const institutions = () => db().collection('institutions');
const sessions = () => db().collection('sessions');
const transactions = createTransactionCoordinator({
  connection: mongoose.connection,
  settings: {
    maxTransactionAttempts: operationalDefaults.maxTransactionAttempts,
    maxCommitAttempts: operationalDefaults.maxCommitAttempts,
    maxTimeMs: operationalDefaults.maxTimeMs,
  },
});
const creation = createSessionService({
  connection: mongoose.connection,
  environment: 'test',
  settings,
  transactions: { ...transactions, ready: async () => {} },
  testClock: () => new Date(clock),
});
const resolver = (options = {}) =>
  createOtpIdentityResolver({
    connection: mongoose.connection,
    environment: 'test',
    insertUser: syntheticOtpProvisioner(mongoose.connection),
    testClock: () => new Date(clock),
    ...options,
  });
const proof = (email = 'owner@college.invalid') => ({
  email,
  institutionId: institutionId.toHexString(),
  verifiedAt: new Date(clock),
});
const code = (expected) => (error) => error.errorCode === expected;
async function reset() {
  clock = epoch;
  await users().deleteMany({});
  await sessions().deleteMany({});
  await institutions().deleteMany({});
  const created = await createInstitution({
    name: 'Synthetic Identity College',
    shortName: 'Identity',
    slug: 'synthetic-identity',
    emailDomains: ['college.invalid'],
    registrationEnabled: true,
  });
  institutionId = created._id;
}
async function register(service = resolver(), input = proof()) {
  return creation.withCreation(async (context) => {
    const identity = await service.resolveInTransaction(context.session, input);
    return context.create(
      { userId: identity.userId },
      identity.kind === 'prepared' ? identity.provisionNewUser : undefined,
    );
  });
}
async function existing(values = {}) {
  const owner = syntheticOtpUser({
    userId: new mongoose.Types.ObjectId().toHexString(),
    email: 'owner@college.invalid',
    institutionId: institutionId.toHexString(),
    emailVerifiedAt: new Date(clock - 1000),
    status: 'active',
    admin: false,
    onboardingCompletedAt: null,
    sessionMutationVersion: 0,
  });
  Object.assign(owner, values);
  await users().insertOne(owner);
  return owner;
}
async function disable() {
  return transactions.withTransaction(async (session) => {
    // Synthetic internal writer only, not a new provisioning/admin command.
    const row = await institutions().findOne({ _id: institutionId }, { session });
    const write = await institutions().updateOne(
      { _id: institutionId, registrationMutationVersion: row.registrationMutationVersion },
      { $set: { registrationEnabled: false }, $inc: { registrationMutationVersion: 1 } },
      { session },
    );
    if (write.modifiedCount !== 1) throw new RateLimitStorageError(true);
  });
}
before(
  async () => {
    await context.ready;
    await User.createCollection();
    await User.createIndexes();
    await Institution.createCollection();
    await Institution.createIndexes();
    await ensureSessionIndexes(mongoose.connection);
    // Readiness checks actual unique email/domain indexes; no race starts before the awaited setup.
    await resolver().ready();
  },
  { timeout: 20000 },
);

test('resolver prepares without insertion; SessionService alone proves first registration and invokes provisioning in the same transaction', async () => {
  await reset();
  const before = await institutions().findOne({ _id: institutionId });
  let inserts = 0;
  const native = syntheticOtpProvisioner(mongoose.connection);
  const service = resolver({
    insertUser: async (draft, session) => {
      inserts++;
      assert.equal(draft.sessionMutationVersion, 0);
      assert.equal(session.inTransaction(), true);
      assert.equal(await users().countDocuments({}, { session }), 0);
      await native(draft, session);
      assert.equal(
        (await users().findOne({ _id: new mongoose.Types.ObjectId(draft.userId) }, { session }))
          .sessionMutationVersion,
        0,
      );
    },
  });
  const result = await creation.withCreation(async (context) => {
    const identity = await service.resolveInTransaction(context.session, {
      ...proof(),
      email: ' OWNER@COLLEGE.INVALID ',
    });
    assert.equal(identity.kind, 'prepared');
    assert.equal(inserts, 0);
    assert.equal(await users().countDocuments({}, { session: context.session }), 0);
    assert.equal(
      (await institutions().findOne({ _id: institutionId }, { session: context.session }))
        .registrationMutationVersion,
      0,
    );
    return context.create({ userId: identity.userId }, identity.provisionNewUser);
  });
  assert.equal(inserts, 1);
  assert.equal(result.value.isNewAccount, true);
  assert.equal(result.created.isNewAccount, true);
  const saved = await sessions().findOne({ _id: new mongoose.Types.ObjectId(result.created.id) });
  assert.equal(saved.scope, 'onboarding');
  assert.deepEqual(saved.managementAllowedAt, saved.createdAt);
  assert.equal(canManageOtherSessions(saved, new Date(clock)), false);
  const owner = await users().findOne({});
  assert.equal(owner.email, proof().email);
  assert.equal(owner.admin, false);
  assert.equal(owner.sessionMutationVersion, 1);
  assert.equal(owner.onboardingCompletedAt, null);
  assert.equal(owner.hashed_password, undefined);
  const after = await institutions().findOne({ _id: institutionId });
  assert.deepEqual({ ...after, registrationMutationVersion: 0 }, before);
  assert.equal(after.registrationMutationVersion, 1);
  assert.equal(await users().countDocuments(), 1);
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal(await db().collection('authSecurityEvents').countDocuments(), 0);
  // Event orchestration is deliberately absent; future exemption consumes SessionService's isNewAccount.
});
test('read-only prepared result cannot be provisioned after work returns, even before another transaction uses the session', async () => {
  await reset();
  const service = resolver();
  let savedSession;
  const identity = await transactions.withTransaction(async (session) => {
    savedSession = session;
    return service.resolveInTransaction(session, proof());
  });
  assert.equal(identity.kind, 'prepared');
  await assert.rejects(identity.provisionNewUser(savedSession), code('INTERNAL_ERROR'));
  assert.equal(await users().countDocuments(), 0);
  assert.equal(
    (await institutions().findOne({ _id: institutionId })).registrationMutationVersion,
    0,
  );
});
test('escaped callback is rejected on same-session retry without aborting the fresh attempt', async () => {
  await reset();
  let saved,
    attempts = 0;
  const service = resolver();
  const result = await creation.withCreation(async (context) => {
    attempts++;
    if (attempts === 1) {
      saved = await service.resolveInTransaction(context.session, proof());
      throw new RateLimitStorageError(true);
    }
    await assert.rejects(saved.provisionNewUser(context.session), code('INTERNAL_ERROR'));
    assert.equal(context.session.inTransaction(), true);
    const fresh = await service.resolveInTransaction(context.session, proof());
    assert.notEqual(fresh.userId, saved.userId);
    return context.create({ userId: fresh.userId }, fresh.provisionNewUser);
  });
  assert.equal(attempts, 2);
  assert.equal(result.created.isNewAccount, true);
  assert.equal(await users().countDocuments(), 1);
  assert.equal(
    (await institutions().findOne({ _id: institutionId })).registrationMutationVersion,
    1,
  );
});
test('existing active/incomplete identities keep stable IDs and never write Institution fence when registration is disabled', async (context) => {
  for (const complete of [false, true]) {
    await reset();
    const owner = await existing({
      onboardingCompletedAt: complete ? new Date(clock - 500) : null,
    });
    await disable();
    const before = await institutions().findOne({ _id: institutionId });
    let provisioned = 0;
    const service = resolver({
      insertUser: async () => {
        provisioned++;
        throw Error('No existing-user provisioning');
      },
    });
    const native = mongoose.mongo.Collection.prototype.findOneAndUpdate;
    const hook = context.mock.method(
      mongoose.mongo.Collection.prototype,
      'findOneAndUpdate',
      function (...args) {
        assert.notEqual(this.collectionName, 'institutions');
        return native.apply(this, args);
      },
    );
    let result;
    try {
      result = await register(service);
    } finally {
      hook.mock.restore();
    }
    assert.equal(provisioned, 0);
    assert.equal(result.created.isNewAccount, false);
    assert.equal(result.created.userId, owner._id.toHexString());
    assert.equal(result.created.scope, complete ? 'full' : 'onboarding');
    assert.equal(result.created.managementAllowedAt.getTime(), clock + 86400000);
    assert.deepEqual(await institutions().findOne({ _id: institutionId }), before);
  }
});
test('existing suspended/deleted/malformed account facts retain SessionService eligibility denial and no Institution mutation', async () => {
  for (const values of [{ status: 'suspended' }, { status: 'deleted' }, { admin: 'true' }]) {
    await reset();
    await existing(values);
    await disable();
    const before = await institutions().findOne({ _id: institutionId });
    await assert.rejects(
      register(),
      code(values.admin ? 'AUTHENTICATION_UNAVAILABLE' : 'ACCOUNT_INACTIVE'),
    );
    assert.equal(await sessions().countDocuments(), 0);
    assert.deepEqual(await institutions().findOne({ _id: institutionId }), before);
  }
});
test('identity mismatch/unverified facts fail closed before any provisioning or Institution fence', async () => {
  for (const values of [
    { institutionId: new mongoose.Types.ObjectId() },
    { emailVerifiedAt: null },
    { emailVerifiedAt: new Date(epoch + 1) },
  ]) {
    await reset();
    await existing(values);
    const before = await institutions().findOne({ _id: institutionId });
    await assert.rejects(register(), code('AUTHENTICATION_UNAVAILABLE'));
    assert.equal(await sessions().countDocuments(), 0);
    assert.deepEqual(await institutions().findOne({ _id: institutionId }), before);
  }
});
test('disabled registration and corrupt/missing/domain-mismatched Institution cannot provision new accounts', async () => {
  for (const mode of [
    'disabled',
    'missing',
    'domain',
    'duplicateDomains',
    'noncanonicalDomains',
    'null',
    'negative',
    'fraction',
    'string',
    'exhausted',
    'badFlag',
  ]) {
    await reset();
    if (mode === 'missing') await institutions().deleteOne({ _id: institutionId });
    else
      await institutions().updateOne(
        { _id: institutionId },
        {
          $set: {
            ...(mode === 'disabled' ? { registrationEnabled: false } : {}),
            ...(mode === 'badFlag' ? { registrationEnabled: 'true' } : {}),
            ...(mode === 'domain' ? { emailDomains: ['other.invalid'] } : {}),
            ...(mode === 'duplicateDomains'
              ? { emailDomains: ['college.invalid', 'college.invalid'] }
              : {}),
            ...(mode === 'noncanonicalDomains' ? { emailDomains: ['COLLEGE.INVALID'] } : {}),
            ...(['null', 'negative', 'fraction', 'string', 'exhausted'].includes(mode)
              ? {
                  registrationMutationVersion: {
                    null: null,
                    negative: -1,
                    fraction: 0.5,
                    string: '0',
                    exhausted: Number.MAX_SAFE_INTEGER - 1,
                  }[mode],
                }
              : {}),
          },
        },
      );
    let inserts = 0;
    const service = resolver({
      insertUser: async () => {
        inserts++;
      },
    });
    await assert.rejects(
      register(service),
      code(mode === 'disabled' ? 'REGISTRATION_UNAVAILABLE' : 'AUTHENTICATION_UNAVAILABLE'),
    );
    assert.equal(inserts, 0);
    assert.equal(await users().countDocuments(), 0);
    assert.equal(await sessions().countDocuments(), 0);
  }
});
test('missing Institution version is guarded separately and creates version one without backfill or business timestamp changes', async () => {
  await reset();
  await institutions().updateOne(
    { _id: institutionId },
    { $unset: { registrationMutationVersion: '' } },
  );
  const before = await institutions().findOne({ _id: institutionId });
  await register();
  const after = await institutions().findOne({ _id: institutionId });
  assert.equal(after.registrationMutationVersion, 1);
  delete after.registrationMutationVersion;
  assert.deepEqual(after, before);
  const normal = await Institution.findById(institutionId).lean();
  assert.equal(normal.registrationMutationVersion, undefined);
  assert.equal(Object.hasOwn(toInstitutionDTO(normal), 'registrationMutationVersion'), false);
});
test('disabling committed before guarded registration write forces a fresh snapshot and denies new User', async (context) => {
  await reset();
  const native = mongoose.mongo.Collection.prototype.findOneAndUpdate;
  let injected = false,
    attempts = 0;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'findOneAndUpdate',
    async function (...args) {
      if (this.collectionName === 'institutions') {
        attempts++;
        if (!injected) {
          injected = true;
          await disable();
        }
      }
      return native.apply(this, args);
    },
  );
  try {
    await assert.rejects(register(), code('REGISTRATION_UNAVAILABLE'));
  } finally {
    hook.mock.restore();
  }
  assert.equal(injected, true);
  assert.equal(attempts, 1);
  assert.equal(await users().countDocuments(), 0);
  assert.equal(await sessions().countDocuments(), 0);
  const institution = await institutions().findOne({ _id: institutionId });
  assert.equal(institution.registrationEnabled, false);
  assert.equal(institution.registrationMutationVersion, 1);
});
test('registration winning the real Institution fence commits before a concurrent disabling writer', async () => {
  await reset();
  let pendingDisable,
    disableFinished = false,
    inserted = false;
  const native = syntheticOtpProvisioner(mongoose.connection);
  const service = resolver({
    insertUser: async (draft, session) => {
      assert.equal(
        (await institutions().findOne({ _id: institutionId }, { session }))
          .registrationMutationVersion,
        1,
      );
      pendingDisable = disable().then(() => {
        disableFinished = true;
      });
      // Let the competing writer start while the registration transaction still owns its write fence.
      await new Promise(setImmediate);
      assert.equal(disableFinished, false);
      await native(draft, session);
      inserted = true;
    },
  });
  const result = await register(service);
  await pendingDisable;
  assert.equal(inserted, true);
  assert.equal(result.created.isNewAccount, true);
  assert.equal(disableFinished, true);
  const institution = await institutions().findOne({ _id: institutionId });
  assert.equal(institution.registrationEnabled, false);
  assert.equal(institution.registrationMutationVersion, 2);
  assert.equal(await users().countDocuments(), 1);
  assert.equal(await sessions().countDocuments(), 1);
});
test('later business failure rolls back Institution increment, User insertion and Session together', async () => {
  await reset();
  const before = await institutions().findOne({ _id: institutionId });
  const service = resolver();
  await assert.rejects(
    creation.withCreation(async (context) => {
      const prepared = await service.resolveInTransaction(context.session, proof());
      await context.create({ userId: prepared.userId }, prepared.provisionNewUser);
      throw Error('synthetic subsequent business failure');
    }),
    /synthetic subsequent business failure/,
  );
  assert.deepEqual(await institutions().findOne({ _id: institutionId }), before);
  assert.equal(await users().countDocuments(), 0);
  assert.equal(await sessions().countDocuments(), 0);
});
test('provisioning contract violations roll back fence and any malformed inserted User', async () => {
  for (const changes of [
    null,
    { admin: true },
    { status: 'suspended' },
    { institutionId: new mongoose.Types.ObjectId() },
    { email: 'other@college.invalid' },
    { onboardingCompletedAt: new Date(epoch) },
    { emailVerifiedAt: new Date(epoch - 1) },
  ]) {
    await reset();
    const service = resolver({
      insertUser: async (draft, session) => {
        if (changes)
          await users().insertOne({ ...syntheticOtpUser(draft), ...changes }, { session });
      },
    });
    await assert.rejects(register(service), code('AUTHENTICATION_UNAVAILABLE'));
    assert.equal(await users().countDocuments(), 0);
    assert.equal(await sessions().countDocuments(), 0);
    assert.equal(
      (await institutions().findOne({ _id: institutionId })).registrationMutationVersion,
      0,
    );
  }
});

test('wrong session and repeated provisioning abort only the captured attempt and never create extra Users', async () => {
  for (const mode of ['wrongSession', 'repeat']) {
    await reset();
    const service = resolver();
    const foreign = await mongoose.connection.startSession();
    foreign.startTransaction();
    try {
      await assert.rejects(
        transactions.withTransaction(async (session) => {
          const prepared = await service.resolveInTransaction(session, proof());
          if (mode === 'repeat') await prepared.provisionNewUser(session);
          await prepared.provisionNewUser(mode === 'wrongSession' ? foreign : session);
        }),
        code('INTERNAL_ERROR'),
      );
      assert.equal(foreign.inTransaction(), true);
    } finally {
      await foreign.abortTransaction();
      await foreign.endSession();
    }
    assert.equal(await users().countDocuments(), 0);
    assert.equal(
      (await institutions().findOne({ _id: institutionId })).registrationMutationVersion,
      0,
    );
  }
});
test('real unique-email collision retries the whole attempt and resolves the competing identity', async () => {
  await reset();
  let attempts = 0,
    collisionCode;
  const competing = syntheticOtpUser({
    userId: new mongoose.Types.ObjectId().toHexString(),
    ...proof(),
    emailVerifiedAt: new Date(clock),
    status: 'active',
    admin: false,
    onboardingCompletedAt: null,
    sessionMutationVersion: 0,
  });
  const native = syntheticOtpProvisioner(mongoose.connection);
  const service = resolver({
    insertUser: async (draft, session) => {
      attempts++;
      // Synthetic external writer isolates the actual email unique-index race, not a second production registration path.
      await users().insertOne(competing);
      try {
        await native(draft, session);
      } catch (error) {
        collisionCode = error.code;
        throw error;
      }
    },
  });
  const result = await register(service);
  assert.equal(attempts, 1);
  assert.ok([11000, 112].includes(collisionCode));
  assert.equal(result.created.userId, competing._id.toHexString());
  assert.equal(result.created.isNewAccount, false);
  assert.equal(await users().countDocuments(), 1);
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal(
    (await institutions().findOne({ _id: institutionId })).registrationMutationVersion,
    0,
  );
});
test('unrelated duplicate-ID failure is not relabeled/retried as an email race', async () => {
  await reset();
  const occupied = await existing({ email: 'occupied@college.invalid' });
  let attempts = 0;
  const service = resolver({
    insertUser: async (draft, session) => {
      attempts++;
      await users().insertOne({ ...syntheticOtpUser(draft), _id: occupied._id }, { session });
    },
  });
  await assert.rejects(register(service), code('AUTHENTICATION_UNAVAILABLE'));
  assert.equal(attempts, 1);
  assert.equal(await users().countDocuments(), 1);
  assert.equal(await sessions().countDocuments(), 0);
  assert.equal(
    (await institutions().findOne({ _id: institutionId })).registrationMutationVersion,
    0,
  );
});
test('callback transaction retry prepares fresh ID and rolls back losing candidate/fence without duplicate users', async () => {
  await reset();
  let attempts = 0;
  const ids = [],
    native = syntheticOtpProvisioner(mongoose.connection);
  const service = resolver({
    insertUser: async (draft, session) => {
      ids.push(draft.userId);
      await native(draft, session);
      if (++attempts === 1) throw new RateLimitStorageError(true);
    },
  });
  const result = await register(service);
  assert.equal(attempts, 2);
  assert.notEqual(ids[0], ids[1]);
  assert.equal(result.created.userId, ids[1]);
  assert.equal(await users().countDocuments(), 1);
  assert.equal(await sessions().countDocuments(), 1);
  assert.equal(
    (await institutions().findOne({ _id: institutionId })).registrationMutationVersion,
    1,
  );
});
test('confirmed/ambiguous commits retain coordinator semantics with no callback replay or guessed rollback', async (context) => {
  const start = mongoose.connection.startSession.bind(mongoose.connection);
  for (const mode of ['once', 'unresolved']) {
    await reset();
    let inserts = 0,
      commits = 0;
    const native = syntheticOtpProvisioner(mongoose.connection),
      service = resolver({
        insertUser: async (draft, session) => {
          inserts++;
          await native(draft, session);
        },
      });
    const hook = context.mock.method(mongoose.connection, 'startSession', async (...args) => {
      const session = await start(...args),
        commit = session.commitTransaction.bind(session);
      session.commitTransaction = async () => {
        await commit();
        commits++;
        if (mode === 'unresolved' || commits === 1) {
          const error = new mongoose.mongo.MongoServerError({
            code: 91,
            errmsg: 'synthetic ambiguous commit',
          });
          error.addErrorLabel('UnknownTransactionCommitResult');
          throw error;
        }
      };
      return session;
    });
    try {
      if (mode === 'once') assert.equal((await register(service)).created.isNewAccount, true);
      else await assert.rejects(register(service), code('AUTHENTICATION_UNAVAILABLE'));
    } finally {
      hook.mock.restore();
    }
    assert.equal(inserts, 1);
    assert.equal(commits, mode === 'once' ? 2 : 3);
    assert.equal(await users().countDocuments(), 1);
    assert.equal(await sessions().countDocuments(), 1);
    assert.equal(
      (await institutions().findOne({ _id: institutionId })).registrationMutationVersion,
      1,
    );
  }
});
test('registration fence verifies actual MongoDB time; backwards proof/read/write observations never authorize provisioning', async () => {
  await reset();
  const { createDatabaseClock } = require('../../dist/shared/database/database-clock');
  const now = await createDatabaseClock({
    connection: mongoose.connection,
    environment: 'test',
  }).sample();
  const session = await mongoose.connection.startSession();
  session.startTransaction();
  try {
    const result = await lockInstitutionForRegistration({
      connection: mongoose.connection,
      session,
      institutionId,
      email: proof().email,
      verifiedAt: now,
      environment: 'production',
    });
    assert.ok(result.observedAt >= now);
    await session.abortTransaction();
  } finally {
    await session.endSession();
  }
  for (const mode of ['readRollback', 'writeRollback']) {
    const caller = await mongoose.connection.startSession();
    caller.startTransaction();
    let samples = 0;
    try {
      await assert.rejects(
        lockInstitutionForRegistration({
          connection: mongoose.connection,
          session: caller,
          institutionId,
          email: proof().email,
          verifiedAt: new Date(epoch),
          environment: 'test',
          testClock: () => new Date(mode === 'readRollback' || ++samples === 2 ? epoch - 1 : epoch),
        }),
        (error) =>
          mode === 'readRollback'
            ? error.errorCode === 'AUTHENTICATION_UNAVAILABLE'
            : error.retryable === true,
      );
      await caller.abortTransaction();
    } finally {
      await caller.endSession();
    }
    assert.equal(
      (await institutions().findOne({ _id: institutionId })).registrationMutationVersion,
      0,
    );
  }
});

test('existing identities reject missing/current-domain/malformed Institution facts before any User fence or Session write', async () => {
  for (const mode of [
    'missing',
    'domain',
    'suffix',
    'duplicate',
    'noncanonical',
    'empty',
    'missingFlag',
    'badFlag',
  ]) {
    await reset();
    const owner = await existing(mode === 'suffix' ? { email: 'owner@sub.college.invalid' } : {});
    if (mode === 'missing') await institutions().deleteOne({ _id: institutionId });
    else if (mode === 'missingFlag')
      await institutions().updateOne(
        { _id: institutionId },
        { $unset: { registrationEnabled: '' } },
      );
    else
      await institutions().updateOne(
        { _id: institutionId },
        {
          $set: {
            ...(mode === 'domain' ? { emailDomains: ['other.invalid'] } : {}),
            ...(mode === 'duplicate'
              ? { emailDomains: ['college.invalid', 'college.invalid'] }
              : {}),
            ...(mode === 'noncanonical' ? { emailDomains: ['COLLEGE.INVALID'] } : {}),
            ...(mode === 'empty' ? { emailDomains: [] } : {}),
            ...(mode === 'badFlag' ? { registrationEnabled: 'false' } : {}),
          },
        },
      );
    const before = await institutions().findOne({ _id: institutionId });
    let provisioned = 0;
    await assert.rejects(
      register(
        resolver({
          insertUser: async () => {
            provisioned++;
          },
        }),
        proof(owner.email),
      ),
      code('AUTHENTICATION_UNAVAILABLE'),
    );
    assert.equal(provisioned, 0);
    assert.equal(await sessions().countDocuments(), 0);
    assert.deepEqual(await users().findOne({ _id: owner._id }), owner);
    assert.deepEqual(await institutions().findOne({ _id: institutionId }), before);
  }
});
test('existing Institution check uses only identity facts and does not write an exhausted registration fence', async (context) => {
  await reset();
  await existing();
  await institutions().updateOne(
    { _id: institutionId },
    {
      $set: {
        registrationEnabled: false,
        registrationMutationVersion: Number.MAX_SAFE_INTEGER - 1,
      },
    },
  );
  const before = await institutions().findOne({ _id: institutionId });
  const native = mongoose.mongo.Collection.prototype.findOne;
  let reads = 0;
  const hook = context.mock.method(
    mongoose.mongo.Collection.prototype,
    'findOne',
    function (filter, options) {
      if (this.collectionName === 'institutions' && options?.session) {
        reads++;
        assert.deepEqual(options.projection, { _id: 1, emailDomains: 1, registrationEnabled: 1 });
        assert.equal(options.session.inTransaction(), true);
      }
      return native.call(this, filter, options);
    },
  );
  try {
    assert.equal((await register()).created.isNewAccount, false);
  } finally {
    hook.mock.restore();
  }
  assert.equal(reads, 1);
  assert.deepEqual(await institutions().findOne({ _id: institutionId }), before);
});
test('new identity requires an explicitly persisted zero sessionMutationVersion before the first User fence', async () => {
  for (const version of [undefined, null, -1, 1, 0.5, '0']) {
    await reset();
    const before = await institutions().findOne({ _id: institutionId });
    const service = resolver({
      insertUser: async (draft, session) => {
        assert.equal(draft.sessionMutationVersion, 0);
        const owner = syntheticOtpUser(draft);
        if (version === undefined) delete owner.sessionMutationVersion;
        else owner.sessionMutationVersion = version;
        await users().insertOne(owner, { session });
      },
    });
    await assert.rejects(register(service), code('AUTHENTICATION_UNAVAILABLE'));
    assert.equal(await users().countDocuments(), 0);
    assert.equal(await sessions().countDocuments(), 0);
    assert.deepEqual(await institutions().findOne({ _id: institutionId }), before);
  }
});
