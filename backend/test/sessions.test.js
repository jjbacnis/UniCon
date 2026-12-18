/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies Session policies and unsigned hardened-C vectors without databases or sockets.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const crypto = require('node:crypto');
const { Types } = require('mongoose');
const { authenticationPoliciesSchema } = require('../dist/config/authentication-policies');
const {
  resolveSessionRules,
  canManageOtherSessions,
  sessionCreationSchema,
} = require('../dist/modules/sessions/sessions.policy');
const {
  prepareInitialRefresh,
  canonicalInitialBody,
  deploymentAudience,
  refreshMacInput,
} = require('../dist/modules/sessions/sessions.refresh-state');
const { sessionRecordSchema } = require('../dist/modules/sessions/sessions.model');
const { createSessionService } = require('../dist/modules/sessions/sessions.service');
const User = require('../dist/modules/users/users.model');
const policy = authenticationPoliciesSchema.parse({}).sessions;
const now = new Date('2035-01-01T12:00:00.000Z');
const keyRing = {
  activeKeyId: 'key0',
  keys: [{ id: 'key0', secret: 'synthetic-refresh-only-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }],
};
const audience = deploymentAudience('test', 'unicon:web:test');
const id = '000000000000000000000001';
const user = (completed = null) => ({
  _id: new Types.ObjectId(),
  status: 'active',
  admin: false,
  email: 'synthetic@college.invalid',
  emailVerifiedAt: new Date(now.getTime() - 1000),
  institutionId: new Types.ObjectId(),
  onboardingCompletedAt: completed,
});
function record() {
  return {
    _id: new Types.ObjectId(),
    userId: new Types.ObjectId(),
    ...resolveSessionRules(user(new Date(now.getTime() - 500)), now, false, policy),
    name: null,
    browser: 'Browser',
    os: 'OS',
    createdAt: now,
    lastActiveAt: now,
    lastRefreshedAt: null,
    lastRotatedAt: null,
    revokedAt: null,
    revocationReason: null,
    credentialVersion: 1,
    currentGeneration: 0,
    currentTokenDigest: Buffer.alloc(32),
    currentRefreshKeyId: 'key0',
    recentConsumptions: [],
    mutationVersion: 1,
  };
}
test('full Session has thirty-day idle expiry with no absolute deadline; onboarding is fixed twenty-four hours', () => {
  const full = resolveSessionRules(user(new Date(now.getTime() - 500)), now, false, policy);
  assert.equal(full.scope, 'full');
  assert.equal(full.onboardingExpiresAt, null);
  assert.equal(full.idleExpiresAt - now, 30 * 86400000);
  assert.equal('absoluteExpiresAt' in full, false);
  assert.equal(
    resolveSessionRules(
      { ...user(new Date(now.getTime() - 900)), emailVerifiedAt: new Date(now.getTime() - 100) },
      now,
      false,
      policy,
    ).scope,
    'full',
  );
  const restricted = resolveSessionRules(user(), now, false, policy);
  assert.equal(restricted.scope, 'onboarding');
  assert.equal(restricted.idleExpiresAt - now, 86400000);
  assert.equal(restricted.onboardingExpiresAt.getTime(), restricted.idleExpiresAt.getTime());
});
test('first-registration management time survives scope foundation; subsequent sign-ins wait twenty-four hours', () => {
  const first = resolveSessionRules(user(), now, true, policy);
  assert.equal(first.managementAllowedAt.getTime(), now.getTime());
  assert.equal(canManageOtherSessions({ ...first, revokedAt: null }, now), false);
  // Pure policy for the later P6 elevation; no scope mutation is implemented here.
  assert.equal(
    canManageOtherSessions(
      { ...first, scope: 'full', onboardingExpiresAt: null, revokedAt: null },
      now,
    ),
    true,
  );
  const next = {
    ...resolveSessionRules(user(new Date(now.getTime() - 500)), now, false, policy),
    revokedAt: null,
  };
  assert.equal(canManageOtherSessions(next, now), false);
  assert.equal(canManageOtherSessions(next, new Date(now.getTime() + 86400000 - 1)), false);
  assert.equal(canManageOtherSessions(next, new Date(now.getTime() + 86400000)), true);
  assert.equal(
    canManageOtherSessions({ ...next, revokedAt: now }, new Date(now.getTime() + 86400000)),
    false,
  );
  assert.equal(canManageOtherSessions(next, next.idleExpiresAt), false);
});
test('inactive/malformed/legacy facts fail closed and onboarding cannot be precompleted by a new-registration flag', () => {
  for (const status of ['suspended', 'deleted'])
    assert.throws(
      () => resolveSessionRules({ ...user(), status }, now, false, policy),
      (error) => error.errorCode === 'ACCOUNT_INACTIVE',
    );
  for (const patch of [
    { status: 'pending' },
    { admin: 'true' },
    { institutionId: id },
    { emailVerifiedAt: undefined },
    { email: 'Synthetic@college.invalid' },
    { onboardingCompletedAt: undefined },
    { emailVerifiedAt: new Date(now.getTime() + 1) },
    { onboardingCompletedAt: new Date(NaN) },
  ])
    assert.throws(
      () => resolveSessionRules({ ...user(), ...patch }, now, false, policy),
      (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
    );
  assert.throws(() => resolveSessionRules(user(new Date(now.getTime() - 500)), now, true, policy));
  assert.throws(() => resolveSessionRules(user(), new Date(NaN), false, policy));
});
test('creation inputs cannot set scope, first-session flags, permissions or ownership; metadata is bounded', () => {
  assert.deepEqual(sessionCreationSchema.parse({ userId: id }), {
    userId: id,
    browser: 'Unknown browser',
    os: 'Unknown OS',
  });
  for (const extra of [
    { scope: 'full' },
    { isFirst: true },
    { admin: true },
    { managementAllowedAt: now },
    { name: 'custom' },
  ])
    assert.equal(sessionCreationSchema.safeParse({ userId: id, ...extra }).success, false);
  for (const browser of ['', 'x'.repeat(81), 'Browser\nforged'])
    assert.equal(sessionCreationSchema.safeParse({ userId: id, browser }).success, false);
  assert.equal(User.schema.path('sessionMutationVersion').options.select, false);
  assert.equal(User.schema.path('hashed_password'), undefined);
  assert.equal(User.schema.path('qrToken'), undefined);
});
test('initial refresh uses an independent fixed vector and never computes a MAC before commit', (context) => {
  context.mock.method(crypto, 'randomBytes', (size) => {
    assert.equal(size, 32);
    return Buffer.alloc(32, 1);
  });
  context.mock.method(crypto, 'createHmac', () => {
    throw new Error('Preparation must not sign');
  });
  const candidate = prepareInitialRefresh(id, keyRing, audience);
  assert.equal(
    candidate.body,
    'r1.key0.000000000000000000000001.1.0.AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE',
  );
  // Independent Python hashlib vector over the documented domain/audience/body byte sequence.
  assert.equal(
    candidate.digest.toString('hex'),
    '4a5123e8ca355be58b6a9ad7b0d05c2634cc8a625e3f4224990b7b51ae4ce514',
  );
  assert.equal(candidate.body.split('.').length, 6);
  assert.ok(
    refreshMacInput(candidate.body, audience).startsWith(
      'UniCon/refresh/r1\0test:unicon:web:test\0',
    ),
  );
  assert.notDeepEqual(
    candidate.digest,
    prepareInitialRefresh(id, keyRing, deploymentAudience('production', 'unicon:web:test')).digest,
  );
});
test('initial canonical body rejects malformed fields, overflow, whitespace and noncanonical base64url', () => {
  const body = prepareInitialRefresh(id, keyRing, audience).body;
  const parts = body.split('.');
  for (const [position, values] of [
    [0, ['r2']],
    [1, ['KEY', '../key']],
    [2, ['A'.repeat(24), 'a'.repeat(25)]],
    [3, ['0', '01', '4294967296']],
    [4, ['1', '00', '-1', '4294967296']],
    [5, ['x', 'A'.repeat(42) + 'B', 'A'.repeat(43) + '=']],
  ]) {
    for (const value of values) {
      const changed = [...parts];
      changed[position] = value;
      assert.throws(() => canonicalInitialBody(changed.join('.')));
    }
  }
  for (const invalid of [body + '.extra', body + '\n', body + ' '.repeat(257)])
    assert.throws(() => canonicalInitialBody(invalid));
  assert.throws(() => deploymentAudience('test', 'unicon\0forged'));
  assert.throws(() => prepareInitialRefresh(id, { ...keyRing, activeKeyId: 'missing' }, audience));
  assert.throws(() =>
    prepareInitialRefresh(
      id,
      { activeKeyId: 'key0', keys: [{ ...keyRing.keys[0], lastSignedAt: now.toISOString() }] },
      audience,
    ),
  );
});
test('random refresh bodies are bounded generation-zero candidates and contain no account data', () => {
  const bodies = Array.from(
    { length: 30 },
    () => prepareInitialRefresh(id, keyRing, audience).body,
  );
  assert.equal(new Set(bodies).size, 30);
  for (const body of bodies) {
    assert.ok(Buffer.byteLength(body) + 44 <= 256);
    assert.equal(Buffer.from(body.split('.')[5], 'base64url').length, 32);
    assert.doesNotMatch(body, /@|synthetic|admin/);
  }
});
test('Session state schema bounds ring/digests/epochs and rejects credentials or impossible state', () => {
  const base = record();
  assert.equal(sessionRecordSchema.safeParse(base).success, true);
  for (const patch of [
    { currentTokenDigest: Buffer.alloc(31) },
    { credentialVersion: 0 },
    { currentGeneration: 0x100000000 },
    { name: 'x'.repeat(51) },
    { idleExpiresAt: now },
    { onboardingExpiresAt: now },
    { refreshToken: 'not stored' },
    { randomSecret: 'not stored' },
    { revokedAt: now },
  ])
    assert.equal(sessionRecordSchema.safeParse({ ...base, ...patch }).success, false);
  const consumption = { generation: 0, tokenDigest: Buffer.alloc(32), consumedAt: now };
  assert.equal(
    sessionRecordSchema.safeParse({
      ...base,
      currentGeneration: 9,
      recentConsumptions: Array.from({ length: 9 }, (_, generation) => ({
        ...consumption,
        generation,
      })),
    }).success,
    false,
  );
  assert.equal(
    sessionRecordSchema.safeParse({
      ...base,
      currentGeneration: 2,
      recentConsumptions: [consumption, consumption],
    }).success,
    false,
  );
});
test('Session construction is import-safe and rejects test clocks outside test mode', () => {
  const options = {
    environment: 'test',
    settings: {
      refreshKeys: keyRing,
      access: { audience: 'unicon:web:test' },
      policies: authenticationPoliciesSchema.parse({}),
    },
    transactions: {},
    connection: {},
  };
  assert.ok(createSessionService(options));
  assert.throws(() =>
    createSessionService({ ...options, environment: 'production', testClock: () => now }),
  );
  assert.throws(() => createSessionService({ ...options, maxIssuanceDelayMs: Infinity }));
});

function revocationHarness(patch = {}) {
  const {
    revokeSessionInTransaction,
    sessionRevocationProjection,
  } = require('../dist/modules/sessions/session-revocation');
  const full = { ...record(), ...patch, observedAt: now };
  const facts = Object.fromEntries(
    [...Object.keys(sessionRevocationProjection), 'observedAt'].map((key) => [key, full[key]]),
  );
  const calls = [];
  const collection = {
    aggregate(pipeline, options) {
      calls.push({ pipeline, options });
      return { toArray: async () => [facts] };
    },
    async findOneAndUpdate(filter, update, options) {
      calls.push({ filter, update, options });
      return { _id: full._id, revokedAt: now };
    },
  };
  const options = {
    connection: { readyState: 1, db: { collection: () => collection } },
    session: { inTransaction: () => true },
    userId: full.userId,
    sessionId: full._id,
    reason: 'userRevoked',
    environment: 'test',
    observedAt: now,
    testClock: () => now,
  };
  return {
    revoke: (overrides = {}) => revokeSessionInTransaction({ ...options, ...overrides }),
    options,
    collection,
    full,
    facts,
    calls,
  };
}
test('revocation primitive requires caller transaction, known reason and test-only clock before any I/O', async () => {
  const harness = revocationHarness();
  for (const overrides of [
    { session: { inTransaction: () => false } },
    { reason: 'untrusted' },
    { environment: 'production' },
    { observedAt: new Date(NaN) },
    { sessionId: '000000000000000000000001' },
    { expected: { credentialVersion: 0, mutationVersion: 1 } },
  ])
    await assert.rejects(
      harness.revoke(overrides),
      (error) => error.errorCode === 'INTERNAL_ERROR',
    );
  assert.equal(harness.calls.length, 0);
});
test('revocation reads only narrow owned facts and CAS changes exactly three fields at actual DB mutation time', async () => {
  const { sessionRevocationProjection } = require('../dist/modules/sessions/session-revocation');
  const harness = revocationHarness();
  const result = await harness.revoke({ environment: 'production', testClock: undefined });
  assert.equal(result.kind, 'revoked');
  const [read, write] = harness.calls;
  assert.deepEqual(
    Object.keys(sessionRevocationProjection).sort(),
    [
      '_id',
      'userId',
      'scope',
      'credentialVersion',
      'mutationVersion',
      'createdAt',
      'idleExpiresAt',
      'onboardingExpiresAt',
      'revokedAt',
      'revocationReason',
    ].sort(),
  );
  assert.deepEqual(read.pipeline[0].$match, { _id: harness.full._id, userId: harness.full.userId });
  assert.equal(read.pipeline[2].$set.observedAt, '$$NOW');
  assert.deepEqual(
    Object.keys(write.update[0].$set).sort(),
    ['revokedAt', 'revocationReason', 'mutationVersion'].sort(),
  );
  assert.equal(write.update[0].$set.revokedAt, '$$NOW');
  assert.equal(write.filter.credentialVersion, 1);
  assert.equal(write.filter.mutationVersion, 1);
  assert.equal(write.filter.scope, 'full');
  assert.deepEqual(write.filter.$expr.$and[0], { $gte: ['$$NOW', now] });
  assert.deepEqual(write.filter.$expr.$and[1], { $gt: ['$idleExpiresAt', '$$NOW'] });
  assert.equal(write.options.session, harness.options.session);
  assert.deepEqual(write.options.projection, { _id: 1, revokedAt: 1 });
});
test('owned terminal revocation is a no-op while corrupt facts/time fail closed without writes', async () => {
  const revoked = revocationHarness({ revokedAt: now, revocationReason: 'logout' });
  assert.equal((await revoked.revoke()).kind, 'alreadyRevoked');
  assert.equal(revoked.calls.length, 1);
  const expired = revocationHarness();
  expired.facts.idleExpiresAt = new Date(now.getTime() + 1);
  expired.facts.createdAt = new Date(now.getTime() - 1000);
  expired.facts.observedAt = new Date(now.getTime() + 1);
  assert.equal((await expired.revoke()).kind, 'expired');
  assert.equal(expired.calls.length, 1);
  for (const patch of [
    { observedAt: new Date(now.getTime() - 1) },
    { revokedAt: now, revocationReason: null },
    { mutationVersion: Number.MAX_SAFE_INTEGER },
    { observedAt: new Date(NaN) },
  ]) {
    const harness = revocationHarness();
    Object.assign(harness.facts, patch);
    await assert.rejects(
      harness.revoke(),
      (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
    );
    assert.equal(harness.calls.length, 1);
  }
});
test('predicate/epoch loss remains retryable; storage errors propagate rather than become terminal success', async () => {
  const harness = revocationHarness();
  await assert.rejects(
    harness.revoke({ expected: { credentialVersion: 2, mutationVersion: 1 } }),
    (error) => error.retryable === true,
  );
  harness.collection.findOneAndUpdate = async () => null;
  await assert.rejects(harness.revoke(), (error) => error.retryable === true);
  const storageError = new Error('synthetic storage failure');
  harness.collection.findOneAndUpdate = async () => {
    throw storageError;
  };
  await assert.rejects(harness.revoke(), (error) => error === storageError);
});
test('compromise adapter refuses terminal no-op so revoke and Security event cannot commit a false containment', async () => {
  const { revokeCompromisedSession } = require('../dist/modules/sessions/session-revocation');
  const harness = revocationHarness({ revokedAt: now, revocationReason: 'logout' });
  await assert.rejects(
    revokeCompromisedSession({ ...harness.options, row: harness.full }),
    (error) => error.retryable === true,
  );
  assert.equal(harness.calls.length, 1);
});
