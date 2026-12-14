/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Pins OTP framing/derivation, rejection boundaries, key chronology and safe comparison using synthetic inputs.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const crypto = require('node:crypto');
const {
  deriveOtp,
  matchesOtp,
  otpFromSample,
  newChallengeId,
  otpSlotId,
} = require('../dist/modules/auth/otp-code');
const { createOtpChallengeService } = require('../dist/modules/auth/otp-challenge.service');
const { authenticationPoliciesSchema } = require('../dist/config/authentication-policies');
const secret = 'synthetic-otp-key-only-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const ring = { activeKeyId: 'old', keys: [{ id: 'old', secret }] };
const context = {
  challengeId: Buffer.alloc(32, 1).toString('base64url'),
  email: 'synthetic@college.invalid',
  institutionId: '000000000000000000000001',
  keyId: 'old',
  purpose: 'institutional-email',
  createdAt: new Date('2035-01-01T00:00:00Z'),
};

test('known HMAC framing vector produces the independently calculated leading-zero code', () => {
  // Vector independently calculated using Python hmac/hashlib and big-endian struct framing.
  assert.equal(deriveOtp(context, ring), '042703');
  assert.equal(matchesOtp(context, '042703', ring), true);
  assert.equal(matchesOtp(context, '042704', ring), false);
});

test('uint32 sampling rejects the exact biased tail rather than applying modulo to it', () => {
  for (const [sample, code] of [
    [0, '000000'],
    [999999, '999999'],
    [1000000, '000000'],
    [4293999999, '999999'],
  ])
    assert.equal(otpFromSample(sample), code);
  assert.equal(otpFromSample(4294000000), undefined);
  assert.equal(otpFromSample(0xffffffff), undefined);
  for (const sample of [-1, 1.5, NaN, 0x100000000]) assert.throws(() => otpFromSample(sample));
});

test('derivation retries rejected samples with a new encoded counter and is bounded', (t) => {
  let counter = 0;
  const inputs = [];
  t.mock.method(crypto, 'createHmac', () => {
    const parts = [];
    const fake = {
      update(value) {
        parts.push(Buffer.from(value));
        return fake;
      },
      digest() {
        inputs.push(Buffer.concat(parts));
        const digest = Buffer.alloc(32, 255);
        if (counter++ > 0) digest.writeUInt32BE(123, 0);
        return digest;
      },
    };
    return fake;
  });
  assert.equal(deriveOtp(context, ring), '000123');
  assert.equal(counter, 2);
  assert.notDeepEqual(inputs[0], inputs[1]);
  assert.equal(inputs[0].readUInt32BE(inputs[0].length - 4), 0);
  assert.equal(inputs[1].readUInt32BE(inputs[1].length - 4), 1);
});

test('unavailable sampling outcome fails safely after a bounded number of HMAC operations', (t) => {
  let calls = 0;
  t.mock.method(crypto, 'createHmac', () => {
    calls++;
    const fake = {
      update() {
        return fake;
      },
      digest() {
        return Buffer.alloc(32, 255);
      },
    };
    return fake;
  });
  assert.throws(
    () => deriveOtp(context, ring),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
  assert.equal(calls, 128);
});

test('retired keys preserve existing code and reject challenges created beyond their cutoff', () => {
  const rotated = {
    activeKeyId: 'new',
    keys: [
      { id: 'old', secret, lastSignedAt: context.createdAt.toISOString() },
      { id: 'new', secret: 'synthetic-new-otp-key-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
    ],
  };
  assert.equal(deriveOtp(context, rotated), deriveOtp(context, ring));
  assert.throws(
    () => deriveOtp({ ...context, createdAt: new Date(context.createdAt.getTime() + 1) }, rotated),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
  );
  assert.throws(
    () => deriveOtp(context, { activeKeyId: 'new', keys: [rotated.keys[1]] }),
    (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE' && error.cause === undefined,
  );
});

test('comparison rejects malformed/Unicode code before invoking timingSafeEqual', (t) => {
  const compare = t.mock.method(crypto, 'timingSafeEqual', () => {
    throw new Error('Unexpected comparison');
  });
  for (const code of [123456, undefined, '12345', '1234567', '１２３４５６', '123456\n'])
    assert.equal(matchesOtp(context, code, ring), false);
  assert.equal(compare.mock.callCount(), 0);
});

test('handle randomness and domain-separated email slot identity are independent from OTP rotation', () => {
  const handles = new Set(Array.from({ length: 50 }, newChallengeId));
  assert.equal(handles.size, 50);
  for (const handle of handles) assert.match(handle, /^[A-Za-z0-9_-]{43}$/);
  const key = 'synthetic-slot-secret-cccccccccccccccccccccccccccccccc';
  const first = otpSlotId(' A.B+tag@COLLEGE.INVALID ', key, 'test');
  assert.equal(first, otpSlotId('a.b+tag@college.invalid', key, 'test'));
  assert.match(first, /^otp:v1:[a-f0-9]{64}$/);
  assert.notEqual(first, otpSlotId('ab+tag@college.invalid', key, 'test'));
  assert.notEqual(first, otpSlotId('a.b+tag@college.invalid', key, 'development'));
});

test('production cannot inject a clock and construction needs no environment or connection', () => {
  const settings = {
    connection: {},
    environment: 'test',
    keys: ring,
    pseudonymKey: secret,
    policies: authenticationPoliciesSchema.parse({}),
    rateLimits: {},
    findInstitutionByEmail: async () => null,
  };
  assert.equal(typeof createOtpChallengeService(settings).verify, 'function');
  assert.throws(
    () =>
      createOtpChallengeService({
        ...settings,
        environment: 'production',
        testClock: () => new Date(),
      }),
    (error) => error.errorCode === 'INTERNAL_ERROR',
  );
});
