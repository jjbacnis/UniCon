/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests the one future mailbox identity primitive used by OTP, lookup and rate limiting.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const {
  normalizeEmail,
  getEmailDomain,
  normalizedEmailSchema,
} = require('../dist/modules/users/users.identity');
const { institutionalEmailSchema } = require('../dist/modules/auth/otp-auth.validation');

test('future OTP uses the exact shared identity schema and preserves aliases and dots', () => {
  assert.strictEqual(institutionalEmailSchema, normalizedEmailSchema);
  assert.equal(normalizeEmail('  A.B+Tag@SYNTHETIC.INVALID  '), 'a.b+tag@synthetic.invalid');
  assert.equal(getEmailDomain(' A.B+Tag@SYNTHETIC.INVALID '), 'synthetic.invalid');
  for (const email of [
    'a.b+tag@synthetic.invalid',
    'ab+tag@synthetic.invalid',
    'a.b@synthetic.invalid',
  ]) {
    assert.equal(normalizeEmail(email), email);
  }
});

test('email rejects controls before trim, ambiguous Unicode, internal whitespace and malformed syntax', () => {
  for (const email of [
    undefined,
    null,
    123,
    {},
    '',
    '   ',
    '\ta@synthetic.invalid',
    'a@synthetic.invalid\n',
    'a\r@synthetic.invalid',
    'a\0@synthetic.invalid',
    'a\x7f@synthetic.invalid',
    '\u00a0a@synthetic.invalid',
    'ü@synthetic.invalid',
    'a@synthetıc.invalid',
    'a b@synthetic.invalid',
    'a@ synthetic.invalid',
    'a@@synthetic.invalid',
    'a@synthetic.invalid.',
    'a@*.synthetic.invalid',
    'a@localhost',
    '"a"@synthetic.invalid',
  ]) {
    assert.throws(
      () => normalizeEmail(email),
      (error) => error.errorCode === 'VALIDATION_ERROR' && error.message === 'Invalid request data',
    );
    assert.throws(
      () => getEmailDomain(email),
      (error) => error.errorCode === 'VALIDATION_ERROR',
    );
  }
  assert.equal(normalizeEmail('a@synthetic.invalid.evil '), 'a@synthetic.invalid.evil');
});

test('email enforces normalized 254-byte and bounded raw-input limits without changing local identity', () => {
  const domain = `${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(61)}`;
  const email = `${'a'.repeat(64)}@${domain}`;
  assert.equal(email.length, 254);
  assert.equal(normalizeEmail(email), email);
  assert.equal(normalizeEmail(' '.repeat(66) + email), email);
  for (const input of [' '.repeat(67) + email, `a${email}`, 'a'.repeat(321)]) {
    assert.throws(
      () => normalizeEmail(input),
      (error) => error.errorCode === 'VALIDATION_ERROR',
    );
  }
});
