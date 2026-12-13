/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks future P5 strict request/response contracts without mounting routes or generating credentials.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const contracts = require('../dist/modules/auth/otp-auth.validation');
const challengeId = Buffer.alloc(32, 1).toString('base64url');
const request = (body) => ({ body, params: {}, query: {} });

test('OTP email contract preserves aliases/dots and rejects ambiguous raw email before normalization', () => {
  assert.equal(
    contracts.requestCodeRequestSchema.parse(
      request({ email: ' A.B+tag@MY.CENTENNIALCOLLEGE.CA ' }),
    ).body.email,
    'a.b+tag@my.centennialcollege.ca',
  );
  for (const email of [
    'a@x.invalid\n',
    '\ta@x.invalid',
    'ü@x.invalid',
    'a\u0000@x.invalid',
    'a b@x.invalid',
    'a'.repeat(255) + '@x.invalid',
  ]) {
    assert.equal(contracts.requestCodeRequestSchema.safeParse(request({ email })).success, false);
  }
  // Domain eligibility is Institutions' responsibility; a syntactically valid unsupported domain parses here.
  assert.equal(
    contracts.requestCodeRequestSchema.safeParse(request({ email: 'a@unsupported.invalid' }))
      .success,
    true,
  );
});

test('verification requires a canonical random handle and six ASCII digits without coercion', () => {
  assert.equal(
    contracts.verifyCodeRequestSchema.safeParse(request({ challengeId, code: '000001' })).success,
    true,
  );
  for (const code of [123456, '12345', '1234567', '１２３４５６', ' 123456', '123456\n']) {
    assert.equal(
      contracts.verifyCodeRequestSchema.safeParse(request({ challengeId, code })).success,
      false,
    );
  }
  for (const id of [
    'email@x.invalid',
    'f'.repeat(24),
    challengeId + '=',
    challengeId.slice(0, -1) + 'B',
  ]) {
    assert.equal(
      contracts.resendCodeRequestSchema.safeParse(request({ challengeId: id })).success,
      false,
    );
  }
  for (const extra of [
    { email: 'x@x.invalid' },
    { admin: true },
    { institutionId: 'f'.repeat(24) },
  ]) {
    assert.equal(
      contracts.verifyCodeRequestSchema.safeParse(
        request({ challengeId, code: '123456', ...extra }),
      ).success,
      false,
    );
  }
  assert.equal(
    contracts.verifyCodeRequestSchema.safeParse({
      ...request({ challengeId, code: '123456' }),
      query: { q: 'x' },
    }).success,
    false,
  );
});

test('cookie handlers accept no body, params or query; response allowlists exclude refresh secrets', () => {
  assert.equal(
    contracts.cookieAuthenticationRequestSchema.safeParse(request(undefined)).success,
    true,
  );
  for (const body of [{}, null, '', { refreshToken: 'secret' }]) {
    assert.equal(
      contracts.cookieAuthenticationRequestSchema.safeParse(request(body)).success,
      false,
    );
  }
  const data = { accessToken: 'synthetic-access-token', expiresIn: 900, scope: 'onboarding' };
  assert.deepEqual(contracts.accessResponseSchema.parse({ success: true, data }), {
    success: true,
    data,
  });
  for (const extra of [{ refreshToken: 'secret' }, { tokenDigest: 'internal' }, { admin: true }]) {
    assert.equal(
      contracts.accessResponseSchema.safeParse({ success: true, data: { ...data, ...extra } })
        .success,
      false,
    );
  }
  assert.equal(
    contracts.accessResponseSchema.safeParse({ success: true, data: { ...data, scope: 'admin' } })
      .success,
    false,
  );
  assert.equal(
    contracts.challengeResponseSchema.safeParse({
      success: true,
      data: {
        challengeId,
        expiresAt: '2030-01-01T00:10:00Z',
        resendAvailableAt: '2030-01-01T00:01:00Z',
      },
    }).success,
    true,
  );
});
