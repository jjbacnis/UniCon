/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies one-shot Access issuance preserves the original timer, trusted DB iat and conservative expiration without activity writes.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { issueCommittedAccess } = require('../dist/modules/sessions/access-issuance');
const { createAccessTokens } = require('../dist/modules/auth/access-token');
const { ApplicationError } = require('../dist/shared/errors');
const now = new Date('2035-01-01T00:00:00.000Z');
const expected = {
  sub: '111111111111111111111111',
  sid: '222222222222222222222222',
  purpose: 'full',
  credentialVersion: 1,
};
function fixture() {
  let elapsed = 1000,
    loadTime = 0,
    signTime = 0,
    touched = 0,
    signed = 0;
  const state = {
    actor: { id: expected.sub },
    now,
    session: {
      id: expected.sid,
      userId: expected.sub,
      scope: 'full',
      credentialVersion: 1,
      idleExpiresAt: new Date(+now + 900000),
      onboardingExpiresAt: new Date(+now - 1000),
    },
  };
  const tokens = createAccessTokens({
    secret: 'synthetic-access-issuance-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    issuer: 'unicon:test',
    audience: 'unicon:web:test',
    lifetimeSeconds: 900,
  });
  const guard = () => {
    if (elapsed > 30000) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
    return elapsed;
  };
  return {
    state,
    guard,
    tokens,
    dependencies: {
      authorization: {
        load: async () => {
          elapsed += loadTime;
          return state;
        },
        touch: async () => {
          touched++;
        },
      },
      tokens: {
        issue: (input) => {
          signed++;
          const result = tokens.issue(input);
          elapsed += signTime;
          return result;
        },
      },
    },
    delay(read, sign) {
      loadTime = read;
      signTime = sign;
    },
    advance(value) {
      elapsed = value;
    },
    counts: () => ({ touched, signed }),
  };
}
test('shared issuer retains DB iat, full historical onboarding semantics and charges complete read/sign time', async () => {
  const f = fixture();
  f.delay(1500, 1000);
  const result = await issueCommittedAccess(f.dependencies, expected, f.guard);
  assert.equal(result.expiresIn, 897);
  assert.equal(result.sessionId, expected.sid);
  assert.deepEqual(result.idleExpiresAt, f.state.session.idleExpiresAt);
  const claims = f.tokens.verify(result.accessToken);
  assert.equal(claims.iat, now.getTime() / 1000);
  assert.equal(claims.exp - claims.iat, 900);
  assert.deepEqual(f.counts(), { touched: 0, signed: 1 });
  await assert.rejects(
    issueCommittedAccess(f.dependencies, expected, f.guard),
    (error) => error.errorCode === 'INTERNAL_ERROR',
  );
  assert.equal(f.counts().signed, 1);
});
test('shared issuer denies changed owner/Session/purpose/epoch rather than adapting expected creation facts', async () => {
  for (const change of [
    { scope: 'onboarding' },
    { credentialVersion: 2 },
    { id: '333333333333333333333333' },
    { userId: '333333333333333333333333' },
  ]) {
    const f = fixture();
    Object.assign(f.state.session, change);
    await assert.rejects(
      issueCommittedAccess(f.dependencies, expected, f.guard),
      (error) => error.errorCode === 'ACCESS_TOKEN_INVALID',
    );
    assert.equal(f.counts().signed, 0);
  }
});
test('initial/read/sign timing failures use the original bound and deny issuance without reusable guard recovery', async () => {
  for (const phase of ['initial', 'read', 'sign', 'sessionBefore', 'sessionAfter']) {
    const f = fixture();
    if (phase === 'initial') f.advance(30001);
    if (phase === 'read') f.delay(29001, 0);
    if (phase === 'sign') f.delay(1000, 28001);
    if (phase === 'sessionBefore') {
      f.state.session.idleExpiresAt = new Date(+now + 1000);
      f.delay(1000, 0);
    }
    if (phase === 'sessionAfter') {
      f.state.session.idleExpiresAt = new Date(+now + 1000);
      f.delay(0, 1000);
    }
    await assert.rejects(
      issueCommittedAccess(f.dependencies, expected, f.guard),
      (error) =>
        error.errorCode ===
        (phase.startsWith('session') ? 'SESSION_EXPIRED' : 'AUTHENTICATION_UNAVAILABLE'),
    );
    await assert.rejects(
      issueCommittedAccess(f.dependencies, expected, f.guard),
      (error) => error.errorCode === 'INTERNAL_ERROR',
    );
  }
});
