/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Replaces password envelopes with strict OTP inputs and preserves validated-local/error redaction regressions.
 */
const assert = require('node:assert/strict'),
  { test } = require('node:test');
const {
  requestCodeRequestSchema,
  verifyCodeRequestSchema,
} = require('../dist/modules/auth/otp-auth.validation');
const { validateRequest, readValidatedRequest } = require('../dist/middleware/validate-request');
const { normalizeError } = require('../dist/shared/errors');
const envelope = (body) => ({ body, params: {}, query: {} }),
  challengeId = Buffer.alloc(32, 1).toString('base64url');
test('institutional normalization is shared; OTP retains leading zeros and accepts no password/privilege/profile input', () => {
  assert.equal(
    requestCodeRequestSchema.parse(envelope({ email: ' NAME@COLLEGE.INVALID ' })).body.email,
    'name@college.invalid',
  );
  assert.equal(
    verifyCodeRequestSchema.parse(envelope({ challengeId, code: '001234' })).body.code,
    '001234',
  );
  for (const field of ['password', 'admin', 'institutionId', 'status', 'firstName'])
    assert.equal(
      verifyCodeRequestSchema.safeParse(
        envelope({ challengeId, code: '001234', [field]: 'forbidden' }),
      ).success,
      false,
    );
});
test('strict OTP schemas reject malformed/missing sources and nonempty params/query', () => {
  for (const body of [
    undefined,
    null,
    [],
    {},
    'bad',
    { challengeId, code: 123456 },
    { challengeId, code: '12345' },
    { challengeId: 'bad', code: '123456' },
  ])
    assert.equal(verifyCodeRequestSchema.safeParse(envelope(body)).success, false);
  for (const change of [{ params: { id: 'unexpected' } }, { query: { page: '1' } }])
    assert.equal(
      verifyCodeRequestSchema.safeParse({ ...envelope({ challengeId, code: '123456' }), ...change })
        .success,
      false,
    );
});
test('validator publishes parsed locals only, clears stale validation and redacts raw Zod input/causes', () => {
  const req = envelope({ email: ' NAME@COLLEGE.INVALID ' }),
    res = { locals: {} };
  let error;
  validateRequest(requestCodeRequestSchema)(req, res, (value) => {
    error = value;
  });
  assert.equal(error, undefined);
  assert.equal(readValidatedRequest(res.locals).body.email, 'name@college.invalid');
  assert.equal(req.body.email, ' NAME@COLLEGE.INVALID ');
  validateRequest(requestCodeRequestSchema)(
    envelope({ email: 'private-invalid-value' }),
    res,
    (value) => {
      error = value;
    },
  );
  assert.equal(error.errorCode, 'VALIDATION_ERROR');
  assert.equal(JSON.stringify(normalizeError(error)).includes('private-invalid'), false);
  assert.throws(() => readValidatedRequest(res.locals));
});
