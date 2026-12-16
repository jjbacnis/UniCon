/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests ordered atomic verification composition, committed outcomes and winning event ownership without DB/network.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createOtpVerificationService } = require('../dist/modules/auth/otp-verification.service');
const {
  createAuthenticationRateLimitPolicies,
} = require('../dist/shared/rate-limit/rate-limit.policies');
const { authenticationPoliciesSchema } = require('../dist/config/authentication-policies');
const { ApplicationError } = require('../dist/shared/errors');
const policies = createAuthenticationRateLimitPolicies(authenticationPoliciesSchema.parse({}));
const challengeId = Buffer.alloc(32, 7).toString('base64url');
const now = new Date('2035-01-01T00:00:00Z');
const uid = '111111111111111111111111',
  sid = '222222222222222222222222',
  eid = '333333333333333333333333';
const proof = {
  kind: 'verified',
  identity: {
    email: 'owner@college.invalid',
    institutionId: '444444444444444444444444',
    challengeId,
  },
  verifiedAt: now,
};
const input = { challengeId, code: '012345' };
const facts = {
  id: sid,
  userId: uid,
  scope: 'full',
  isNewAccount: false,
  createdAt: new Date(+now + 1),
  idleExpiresAt: new Date(+now + 86400000),
  managementAllowedAt: new Date(+now + 86400000),
};
const access = {
  accessToken: 'internal-access',
  expiresIn: 900,
  scope: 'full',
  idleExpiresAt: facts.idleExpiresAt,
};
const code = (expected) => (error) => error.errorCode === expected;
function fixture(overrides = {}) {
  const calls = [],
    session = {};
  const create = async (value, provision) => {
    calls.push(['create', value, provision]);
    return facts;
  };
  const options = {
    policies,
    rateLimits: {
      reserve: async (requests) => {
        calls.push(['admit', requests]);
        return { allowed: true, reservedAt: now };
      },
    },
    challenges: {
      verifyInTransaction: async (...args) => {
        calls.push(['proof', ...args]);
        return proof;
      },
    },
    identities: {
      resolveInTransaction: async (...args) => {
        calls.push(['identity', ...args]);
        return { kind: 'existing', userId: uid };
      },
    },
    events: {
      record: async (...args) => {
        calls.push(['event', ...args]);
        return eid;
      },
    },
    sessions: {
      withAuthenticationCreation: async (work) => {
        const value = await work({ session, create });
        calls.push(['commit']);
        return {
          value,
          access: value.kind === 'verified' ? access : undefined,
          created:
            value.kind === 'verified'
              ? { ...facts, refreshToken: 'internal-signed-refresh' }
              : undefined,
        };
      },
    },
    ...overrides,
  };
  return { calls, session, service: createOtpVerificationService(options), options };
}
test('verification reserves only outer IP then uses exact identity allowlist and same transaction/normalized metadata', async () => {
  const { calls, session, service } = fixture();
  const result = await service.verify(input, '::ffff:192.0.2.1', {
    browser: ' Browser ',
    os: ' OS ',
  });
  assert.deepEqual(
    calls.map((call) => call[0]),
    ['admit', 'proof', 'identity', 'create', 'event', 'commit'],
  );
  assert.deepEqual(calls[0][1], [
    { policy: policies.verifyCodeIp, subject: { kind: 'ip', value: '192.0.2.1' } },
  ]);
  assert.deepEqual(calls[1].slice(1), [session, challengeId, '012345']);
  assert.deepEqual(calls[2].slice(1), [
    session,
    { email: proof.identity.email, institutionId: proof.identity.institutionId, verifiedAt: now },
  ]);
  assert.deepEqual(calls[3][1], { userId: uid, browser: 'Browser', os: 'OS' });
  assert.deepEqual(calls[4].slice(1), [
    session,
    {
      userId: uid,
      sessionId: sid,
      to: proof.identity.email,
      kind: 'newSignIn',
      occurredAt: facts.createdAt,
      browser: 'Browser',
      os: 'OS',
    },
  ]);
  assert.equal(result.kind, 'verified');
  assert.equal(result.session.id, sid);
  assert.equal(result.securityEventId, eid);
  assert.equal(result.accessToken, access.accessToken);
});
test('wrong proof returns committed allowlisted rejection with no identity/Session/event/refresh credential', async () => {
  for (const rejection of [
    { kind: 'rejected', code: 'OTP_INVALID' },
    { kind: 'rejected', code: 'OTP_CHALLENGE_LOCKED', retryAfterSeconds: 300 },
  ]) {
    const original = fixture();
    original.options.challenges.verifyInTransaction = async () => ({
      ...rejection,
      refreshToken: 'must-not-escape',
      session: facts,
    });
    const result = await createOtpVerificationService(original.options).verify(input, '192.0.2.1');
    assert.deepEqual(result, rejection);
    assert.deepEqual(
      original.calls.map((call) => call[0]),
      ['admit', 'commit'],
    );
    assert.equal(result.session, undefined);
    assert.equal(result.refreshToken, undefined);
  }
});
test('prepared callback is passed to context.create and only SessionService isNewAccount controls first-registration exemption', async () => {
  const provision = async () => {};
  const original = fixture();
  let seen;
  original.options.identities.resolveInTransaction = async () => ({
    kind: 'prepared',
    userId: uid,
    provisionNewUser: provision,
  });
  original.options.sessions.withAuthenticationCreation = async (work) => {
    const created = { ...facts, scope: 'onboarding', isNewAccount: true };
    const value = await work({
      session: original.session,
      create: async (input, callback) => {
        seen = { input, callback };
        return created;
      },
    });
    return {
      value,
      access: { ...access, scope: 'onboarding' },
      created: { ...created, refreshToken: 'internal-refresh' },
    };
  };
  const result = await createOtpVerificationService(original.options).verify(input, '192.0.2.1');
  assert.equal(seen.callback, provision);
  assert.equal(result.session.isNewAccount, true);
  assert.deepEqual(seen.input, { userId: uid, browser: 'Unknown browser', os: 'Unknown OS' });
  assert.equal(Object.hasOwn(result, 'securityEventId'), false);
  assert.equal(
    original.calls.some((call) => call[0] === 'event'),
    false,
  );
});
test('invalid body/metadata/IP never reaches admission or proof', async () => {
  const { service, calls } = fixture();
  for (const body of [
    { ...input, admin: true },
    { ...input, code: '12345' },
    { ...input, challengeId: 'bad' },
  ])
    await assert.rejects(service.verify(body, '192.0.2.1'), code('VALIDATION_ERROR'));
  for (const metadata of [
    { browser: '' },
    { browser: 'bad\nname' },
    { rawUserAgent: 'not-accepted' },
    { os: 'x'.repeat(81) },
  ])
    await assert.rejects(service.verify(input, '192.0.2.1', metadata), code('VALIDATION_ERROR'));
  await assert.rejects(service.verify(input, 'unknown'), code('AUTHENTICATION_UNAVAILABLE'));
  assert.equal(calls.length, 0);
});
test('outer quota/unavailable admission prevents transaction and preserves existing Retry-After mapping', async () => {
  for (const mode of ['denied', 'storage']) {
    const original = fixture({
      rateLimits: {
        reserve: async () => {
          if (mode === 'denied') return { allowed: false, retryAfterSeconds: 6 };
          throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
        },
      },
    });
    await assert.rejects(
      original.service.verify(input, '192.0.2.1'),
      (error) =>
        error.errorCode ===
          (mode === 'denied' ? 'RATE_LIMIT_EXCEEDED' : 'AUTHENTICATION_UNAVAILABLE') &&
        (mode !== 'denied' || error.retryAfterSeconds === 6),
    );
    assert.equal(original.calls.length, 0);
  }
});
test('only winning callback event ID escapes retries; no external mutable event capture', async () => {
  const original = fixture();
  let count = 0;
  original.options.events.record = async () => (++count === 1 ? 'aaaaaaaaaaaaaaaaaaaaaaaa' : eid);
  original.options.sessions.withAuthenticationCreation = async (work) => {
    await work({ session: {}, create: async () => ({ ...facts, id: 'bbbbbbbbbbbbbbbbbbbbbbbb' }) });
    const value = await work({ session: original.session, create: async () => facts });
    return { value, access, created: { ...facts, refreshToken: 'winner-only' } };
  };
  const result = await createOtpVerificationService(original.options).verify(input, '192.0.2.1');
  assert.equal(count, 2);
  assert.equal(result.securityEventId, eid);
  assert.equal(result.session.id, sid);
});
test('event failure or post-commit signing failure is propagated without a second verification transaction', async () => {
  for (const phase of ['event', 'signing']) {
    const original = fixture();
    let works = 0;
    const expected = new ApplicationError('AUTHENTICATION_UNAVAILABLE');
    if (phase === 'event')
      original.options.events.record = async () => {
        throw expected;
      };
    const withAuthenticationCreation = original.options.sessions.withAuthenticationCreation;
    original.options.sessions.withAuthenticationCreation = async (work) => {
      works++;
      const result = await withAuthenticationCreation(work);
      if (phase === 'signing') throw expected;
      return result;
    };
    await assert.rejects(
      createOtpVerificationService(original.options).verify(input, '192.0.2.1'),
      (error) => error === expected,
    );
    assert.equal(works, 1);
  }
});
test('mismatched committed Session or credentials attached to rejection fail closed', async () => {
  for (const mode of ['wrongSession', 'rejectedWithSession', 'missingEvent']) {
    const original = fixture();
    original.options.sessions.withAuthenticationCreation = async () => ({
      value:
        mode === 'rejectedWithSession'
          ? { kind: 'rejected', code: 'OTP_INVALID' }
          : {
              kind: 'verified',
              sessionId: mode === 'wrongSession' ? 'aaaaaaaaaaaaaaaaaaaaaaaa' : sid,
            },
      created: { ...facts, refreshToken: 'never-return' },
    });
    await assert.rejects(
      createOtpVerificationService(original.options).verify(input, '192.0.2.1'),
      code('AUTHENTICATION_UNAVAILABLE'),
    );
  }
});
