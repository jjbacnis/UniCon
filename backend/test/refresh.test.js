/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests canonical refresh authentication, bounded key lifecycle and individually timed reuse evidence.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const crypto = require('node:crypto');
const {
  prepareRefresh,
  parseRefreshBody,
  parseRefreshCredential,
  authenticateRefresh,
  refreshMacInput,
  deploymentAudience,
  sameRefreshDigest,
} = require('../dist/modules/sessions/refresh-credential');
const { classifyRefresh, liveConsumptions } = require('../dist/modules/sessions/refresh.policy');
const { parseAuthenticationSettings } = require('../dist/config/authentication');
const { authenticationEnvironment } = require('./support/authentication-config.cjs');
const now = new Date('2035-01-01T00:00:00.000Z');
const secret = 'synthetic-refresh-only-secret-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const keys = { activeKeyId: 'key0', keys: [{ id: 'key0', secret }] };
const audience = deploymentAudience('test', 'unicon:web:test'),
  id = '000000000000000000000001';
const sign = (candidate, key = secret) =>
  `${candidate.body}.${crypto.createHmac('sha256', key).update(refreshMacInput(candidate.body, audience)).digest('base64url')}`;
function row() {
  const candidate = prepareRefresh(id, 1, 43, keys, audience);
  return {
    candidate,
    record: {
      createdAt: new Date(now.getTime() - 10000),
      lastActiveAt: new Date(now.getTime() - 10000),
      lastRefreshedAt: now,
      lastRotatedAt: now,
      credentialVersion: 1,
      currentGeneration: 43,
      currentTokenDigest: candidate.digest,
      currentRefreshKeyId: 'key0',
      recentConsumptions: [],
    },
  };
}
test('general parser preserves initial domains and supports bounded nonzero generations/epochs', () => {
  for (const [epoch, generation] of [
    [1, 0],
    [2, 43],
    [0xffffffff, 0xffffffff],
  ]) {
    const candidate = prepareRefresh(id, epoch, generation, keys, audience);
    const parsed = authenticateRefresh(
      parseRefreshCredential(sign(candidate)),
      keys,
      audience,
      now,
    );
    assert.equal(parsed.epoch, epoch);
    assert.equal(parsed.generation, generation);
    assert.deepEqual(parsed.digest, candidate.digest);
    assert.ok(sign(candidate).length <= 256);
  }
});
test('format/canonical/numeric bounds reject before authentication and length comparison is safe', () => {
  const candidate = prepareRefresh(id, 1, 0, keys, audience),
    parts = sign(candidate).split('.');
  for (const [index, values] of [
    [0, ['r2']],
    [1, ['KEY', '../key']],
    [2, ['A'.repeat(24)]],
    [3, ['0', '01', '4294967296', '1e2']],
    [4, ['00', '-1', '4294967296']],
    [5, ['A'.repeat(42) + 'B', 'x']],
    [6, ['x', 'A'.repeat(42) + 'B']],
  ])
    for (const value of values) {
      const changed = [...parts];
      changed[index] = value;
      assert.throws(() => parseRefreshCredential(changed.join('.')));
    }
  for (const value of [
    'x'.repeat(257),
    sign(candidate) + ' ',
    sign(candidate) + '=',
    sign(candidate) + '.x',
    null,
  ])
    assert.throws(() => parseRefreshCredential(value));
  assert.equal(sameRefreshDigest(Buffer.alloc(31), Buffer.alloc(32)), false);
  assert.equal(sameRefreshDigest(Buffer.alloc(32), Buffer.alloc(32, 1)), false);
  assert.throws(() => parseRefreshBody('r1.key0.' + id + '.1.0.invalid'));
});
test('invalid MAC/unknown key/cross-deployment credential cannot authenticate', () => {
  const candidate = prepareRefresh(id, 1, 0, keys, audience);
  assert.throws(() =>
    authenticateRefresh(
      parseRefreshCredential(sign(candidate, 'synthetic-wrong-secret')),
      keys,
      audience,
      now,
    ),
  );
  assert.throws(() =>
    authenticateRefresh(
      parseRefreshCredential(sign(candidate)),
      { activeKeyId: 'other', keys: [] },
      audience,
      now,
    ),
  );
  assert.throws(() =>
    authenticateRefresh(
      parseRefreshCredential(sign(candidate)),
      keys,
      deploymentAudience('production', 'unicon:web:test'),
      now,
    ),
  );
});
test('staged verifiers can verify but never sign; retired recognition ends after original cutoff plus thirty-five days', () => {
  const candidate = prepareRefresh(id, 1, 0, keys, audience);
  const staged = {
    activeKeyId: 'new',
    keys: [
      { id: 'new', secret: 'synthetic-new-secret-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
      { id: 'key0', secret, staged: true },
    ],
  };
  assert.ok(authenticateRefresh(parseRefreshCredential(sign(candidate)), staged, audience, now));
  assert.throws(() => prepareRefresh(id, 1, 1, { ...staged, activeKeyId: 'key0' }, audience));
  const retired = {
    ...staged,
    keys: [staged.keys[0], { id: 'key0', secret, lastSignedAt: now.toISOString() }],
  };
  assert.ok(
    authenticateRefresh(
      parseRefreshCredential(sign(candidate)),
      retired,
      audience,
      new Date(now.getTime() + 35 * 86400000),
    ),
  );
  assert.throws(() =>
    authenticateRefresh(
      parseRefreshCredential(sign(candidate)),
      retired,
      audience,
      new Date(now.getTime() + 35 * 86400000 + 1),
    ),
  );
});
test('refresh-specific staged configuration retains distinct secrets and leaves OTP schema unchanged', () => {
  const variables = authenticationEnvironment();
  const ring = JSON.parse(variables.REFRESH_KEYS_JSON);
  ring.keys.push({
    id: 'staged',
    secret: 'synthetic-staged-key-dddddddddddddddddddddddddddddddddd',
    staged: true,
  });
  const parse = (patch) =>
    parseAuthenticationSettings(
      { ...variables, ...patch },
      'test',
      'synthetic-jwt-key-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
    );
  assert.equal(parse({ REFRESH_KEYS_JSON: JSON.stringify(ring) }).refreshKeys.keys[1].staged, true);
  assert.throws(() =>
    parse({ REFRESH_KEYS_JSON: JSON.stringify({ ...ring, activeKeyId: 'staged' }) }),
  );
  assert.throws(() => parse({ OTP_KEYS_JSON: JSON.stringify(ring) }));
  ring.keys[1].lastSignedAt = now.toISOString();
  assert.throws(() => parse({ REFRESH_KEYS_JSON: JSON.stringify(ring) }));
});
test('classification distinguishes current mismatch, future/old epoch and individual inclusive grace records', () => {
  const { record, candidate } = row();
  record.recentConsumptions = [40, 41, 42].map((generation, index) => ({
    generation,
    tokenDigest: Buffer.alloc(32, generation),
    consumedAt: new Date(now.getTime() - (2 - index) * 1000),
  }));
  assert.equal(
    classifyRefresh(
      record,
      { epoch: 1, generation: 43, digest: candidate.digest, keyId: 'key0' },
      now,
      5000,
    ),
    'current',
  );
  for (const input of [
    { epoch: 2, generation: 43, digest: candidate.digest },
    { epoch: 1, generation: 44, digest: candidate.digest },
    { epoch: 1, generation: 43, digest: Buffer.alloc(32) },
    { epoch: 1, generation: 42, digest: Buffer.alloc(32) },
  ])
    assert.equal(classifyRefresh(record, { keyId: 'key0', ...input }, now, 5000), 'invalid');
  const old = { epoch: 1, generation: 40, digest: Buffer.alloc(32, 40), keyId: 'key0' };
  assert.equal(classifyRefresh(record, old, new Date(now.getTime() + 3000), 5000), 'conflict');
  assert.equal(classifyRefresh(record, old, new Date(now.getTime() + 3001), 5000), 'reuse');
  assert.equal(
    classifyRefresh(
      record,
      { ...old, generation: 42, digest: Buffer.alloc(32, 42) },
      new Date(now.getTime() + 3001),
      5000,
    ),
    'conflict',
  );
  assert.equal(liveConsumptions(record, new Date(now.getTime() + 3000), 5000).length, 3);
  assert.equal(liveConsumptions(record, new Date(now.getTime() + 3001), 5000).length, 2);
});
test('complete-ring proof and retained-key compromise limitations are explicit; clock/corruption fails without revoke', () => {
  const { record } = row();
  assert.throws(() =>
    classifyRefresh(
      record,
      { epoch: 1, generation: 40, digest: Buffer.alloc(32), keyId: 'key0' },
      now,
      5000,
    ),
  );
  assert.equal(
    classifyRefresh(
      record,
      { epoch: 1, generation: 1, digest: Buffer.alloc(32), keyId: 'key0' },
      new Date(now.getTime() + 5001),
      5000,
    ),
    'reuse',
  );
  assert.throws(() =>
    classifyRefresh(
      record,
      { epoch: 1, generation: 1, digest: Buffer.alloc(32), keyId: 'key0' },
      new Date(now.getTime() - 1),
      5000,
    ),
  );
  record.recentConsumptions = [
    { generation: 40, tokenDigest: Buffer.alloc(32), consumedAt: now },
    { generation: 42, tokenDigest: Buffer.alloc(32), consumedAt: now },
  ];
  assert.throws(() =>
    classifyRefresh(
      record,
      { epoch: 1, generation: 1, digest: Buffer.alloc(32), keyId: 'key0' },
      now,
      5000,
    ),
  );
});

test('commit gate rejects foreign/previous-attempt candidates instead of becoming an ambiguous-outcome finalize API', async () => {
  const { createCredentialCommit } = require('../dist/modules/sessions/credential-commit');
  const pending = prepareRefresh(id, 1, 0, keys, audience);
  const gate = createCredentialCommit({
    connection: {},
    environment: 'test',
    keys,
    audience,
    transactions: { withTransaction: async (work) => work({}) },
  });
  await assert.rejects(
    gate.run(async () => ({ value: 'not a fresh gate candidate', pending })),
    (error) => error.errorCode === 'INTERNAL_ERROR',
  );
  let escaped;
  await assert.rejects(
    gate.run(async (_session, prepare) => {
      escaped = prepare(id, 1, 0);
      escaped.digest.fill(0);
      return { value: 'uncommitted', pending: escaped };
    }),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
  assert.ok(!escaped.digest.equals(Buffer.alloc(32)));
  await assert.rejects(
    gate.run(async () => ({ value: 'attempted recovery', pending: escaped })),
    (error) => error.errorCode === 'INTERNAL_ERROR',
  );
});

test('post-commit time guard remains request-bound through return and rejects regression without exposing signing recovery', async () => {
  const { createCredentialCommit } = require('../dist/modules/sessions/credential-commit');
  let monotonic = 0;
  const gate = createCredentialCommit({
    connection: { db: { collection: () => ({ findOne: async () => ({ _id: id }) }) } },
    environment: 'test',
    keys,
    audience,
    transactions: { withTransaction: async (work) => work({}) },
    testMonotonicClock: () => monotonic,
  });
  const result = await gate.run(async (_session, prepare) => ({
    value: 'confirmed fixture',
    pending: prepare(id, 1, 0),
  }));
  assert.ok(result.refreshToken);
  monotonic = 30000;
  assert.equal(result.assertIssuanceBound(), 30000);
  monotonic = 30001;
  assert.throws(
    () => result.assertIssuanceBound(),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
  monotonic = 29999;
  assert.throws(
    () => result.assertIssuanceBound(),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
  assert.equal(result.sign, undefined);
  assert.equal(result.finalize, undefined);
  assert.equal(result.pending, undefined);
});
