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
  assert.ok(User.schema.path('hashed_password'));
  assert.ok(User.schema.path('qrToken'));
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
