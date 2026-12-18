/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies P5 configuration, key separation and policy invariants without network or environment reads.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const { inspect } = require('node:util');
const { parseEnvironment, EnvironmentError } = require('../dist/config/environment');
const { authenticationEnvironment } = require('./support/authentication-config.cjs');

function input(overrides = {}) {
  const mode = overrides.NODE_ENV || 'test';
  return {
    NODE_ENV: mode,
    MONGODB_URI: 'mongodb://synthetic.invalid/',
    MONGODB_DATABASE_NAME: { test: 'unicon_test', development: 'unicon_dev', production: 'unicon' }[
      mode
    ],
    JWT_SECRET: 'synthetic-jwt-only-key-dddddddddddddddddddddddddddddddd',
    ...authenticationEnvironment(overrides),
  };
}
const settings = (overrides) => parseEnvironment(input(overrides)).authentication;
const reject = (overrides) => assert.throws(() => settings(overrides), EnvironmentError);

test('settings are independent immutable instances with exact approved baseline policies and narrow fields', () => {
  const first = settings();
  const second = settings({ JWT_AUDIENCE: 'another:audience' });
  assert.notEqual(first, second);
  assert.notEqual(first.policies, second.policies);
  assert.equal(first.access.audience, 'unicon:web:test');
  assert.equal(second.access.audience, 'another:audience');
  assert.equal(Object.hasOwn(first, 'MONGODB_URI'), false);
  assert.equal(first.email.adapter, 'fake');
  const p = first.policies;
  assert.deepEqual(p.otp, {
    digits: 6,
    lifetimeSeconds: 600,
    maxIncorrectAttempts: 5,
    resendCooldownSeconds: 60,
    maxResends: 3,
    lockCooldownSeconds: 300,
  });
  assert.equal(p.sessions.accessTokenSeconds, 900);
  assert.equal(p.sessions.fullIdleSeconds, 2592000);
  assert.equal(p.sessions.onboardingSeconds, 86400);
  assert.equal(p.sessions.maxActive, 20);
  assert.equal(p.sessions.graceRingCapacity, 8);
  assert.equal(p.sessions.signingRotationDays, 90);
  assert.equal(p.sessions.retiredKeyRetentionDays, 35);
  assert.deepEqual(p.emailBudget, {
    hourly: 30,
    daily: 90,
    monthly: 2700,
    otpHourly: 24,
    otpDaily: 72,
    otpMonthly: 2160,
  });
  assert.deepEqual(p.gcra, {
    requestCodeEmail: { requests: 15, periodSeconds: 3600, burst: 4 },
    requestCodeIp: { requests: 30, periodSeconds: 600, burst: 10 },
    resendCodeIp: { requests: 30, periodSeconds: 600, burst: 10 },
    verifyCodeIp: { requests: 100, periodSeconds: 600, burst: 20 },
    refreshSession: { requests: 6, periodSeconds: 60, burst: 2 },
    refreshIp: { requests: 300, periodSeconds: 60, burst: 20 },
  });
  assert.deepEqual(p.rolling, {
    failedVerificationEmail: { limit: 15, windowSeconds: 3600 },
    otpSendingEmail: { limit: 10, windowSeconds: 3600 },
    securitySendingUser: { limit: 5, windowSeconds: 3600 },
  });
  for (const object of [
    first,
    first.access,
    first.browser,
    first.browser.origins,
    first.otpKeys,
    first.otpKeys.keys,
    first.otpKeys.keys[0],
    p,
    p.otp,
    p.sessions,
    p.gcra,
    p.gcra.refreshIp,
    p.rolling,
    p.rolling.otpSendingEmail,
    p.emailBudget,
  ])
    assert.equal(Object.isFrozen(object), true);
});

test('production denies Fake, insecure/cross-site/ambiguous origins and missing provider settings', () => {
  assert.equal(settings({ NODE_ENV: 'production' }).email.adapter, 'resend');
  for (const overrides of [
    { EMAIL_ADAPTER: 'fake' },
    { RESEND_API_KEY: undefined },
    { EMAIL_FROM: undefined },
    { AUTH_SITE_DOMAIN: undefined },
    { API_ORIGIN: 'http://api.unicon.example' },
    { FRONTEND_ORIGINS_JSON: '["https://unicon.example.attacker.invalid"]' },
    { API_ORIGIN: 'https://127.0.0.1' },
    { API_ORIGIN: 'https://localhost' },
  ])
    reject({ NODE_ENV: 'production', ...overrides });
  for (const origin of [
    'null',
    '*',
    'https://user:secret@unicon.example',
    'http://localhost:5173/',
    'http://localhost:5173/path',
    'http://localhost:5173?query',
    'http://localhost:5173#fragment',
    'http://example.invalid',
    'https://app.example.invalid https://other.invalid',
  ]) {
    reject({ FRONTEND_ORIGINS_JSON: JSON.stringify([origin]) });
  }
  reject({ FRONTEND_ORIGINS_JSON: '["http://localhost:5173","http://localhost:5173"]' });
});

test('proxy inputs are bounded explicit IP/CIDR ranges, never hostnames or unconditional trust', () => {
  assert.deepEqual(
    settings({ TRUSTED_PROXY_CIDRS_JSON: '["127.0.0.1/32","::1/128"]' }).browser.trustedProxyCidrs,
    ['127.0.0.1/32', '::1/128'],
  );
  for (const value of [
    true,
    ['true'],
    ['proxy.invalid'],
    ['0.0.0.0/0'],
    ['::/0'],
    ['127.0.0.1/33'],
    ['::1/129'],
    ['127.0.0.1/32/1'],
    ['127.0.0.1', '127.0.0.1'],
  ]) {
    reject({ TRUSTED_PROXY_CIDRS_JSON: JSON.stringify(value) });
  }
});

test('versioned rings reject duplicate/unknown active IDs, missing cutoffs and reused key material', () => {
  const key = 'synthetic-different-key-eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
  const active = { id: 'new', secret: key };
  const retired = {
    id: 'old',
    secret: 'synthetic-retired-key-ffffffffffffffffffffffffffffffff',
    lastSignedAt: '2026-12-01T00:00:00Z',
  };
  const ring = { activeKeyId: 'new', keys: [active, retired] };
  assert.equal(settings({ REFRESH_KEYS_JSON: JSON.stringify(ring) }).refreshKeys.keys.length, 2);
  for (const value of [
    {},
    { ...ring, activeKeyId: 'missing' },
    { ...ring, keys: [] },
    { ...ring, keys: [active, active] },
    { ...ring, keys: [active, { id: 'old', secret: key }] },
    { ...ring, keys: [{ ...active, lastSignedAt: retired.lastSignedAt }] },
    { ...ring, keys: [active, { ...retired, lastSignedAt: 'not-a-date' }] },
    { ...ring, keys: [active, { ...retired, id: '../key' }] },
    { ...ring, keys: [{ ...active, secret: 'short' }] },
  ])
    reject({ REFRESH_KEYS_JSON: JSON.stringify(value) });
  reject({ REFRESH_KEYS_JSON: input().OTP_KEYS_JSON });
  reject({ RATE_LIMIT_KEY: input().JWT_SECRET });
  for (const field of ['OTP_KEYS_JSON', 'REFRESH_KEYS_JSON', 'RATE_LIMIT_KEY']) {
    reject({ [field]: undefined });
  }
});

test('policy overrides validate types, security reserve, grace capacity and key timing together', () => {
  assert.equal(
    settings({
      AUTH_POLICIES_JSON:
        '{"gcra":{"requestCodeIp":{"requests":60,"periodSeconds":600,"burst":10}}}',
    }).policies.gcra.requestCodeIp.requests,
    60,
  );
  assert.deepEqual(
    settings({
      AUTH_POLICIES_JSON:
        '{"gcra":{"requestCodeEmail":{"requests":5,"periodSeconds":3600,"burst":2}}}',
    }).policies.gcra.requestCodeEmail,
    { requests: 5, periodSeconds: 3600, burst: 2 },
  );
  for (const policy of [
    { unknown: true },
    { otp: { digits: 8 } },
    { otp: { maxIncorrectAttempts: '5' } },
    { otp: { resendCooldownSeconds: 600 } },
    { sessions: { maxActive: 21 } },
    { sessions: { graceRingCapacity: 7 } },
    { sessions: { retiredKeyRetentionDays: 30 } },
    { sessions: { onboardingSeconds: 172800 } },
    { sessions: { accessTokenSeconds: 3600 } },
    { sessions: { activityUpdateSeconds: 1 } },
    { gcra: { refreshSession: { requests: 6, periodSeconds: 60, burst: 8 } } },
    { emailBudget: { otpHourly: 25 } },
    { operationalRetentionDays: 60 },
    { rolling: { failedVerificationEmail: { limit: 0, windowSeconds: 3600 } } },
  ])
    reject({ AUTH_POLICIES_JSON: JSON.stringify(policy) });
});

test('raw JSON, nested key IDs and secrets never escape errors; env input is unchanged', () => {
  const sentinel = 'sensitive-auth-sentinel-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx';
  const raw = JSON.stringify({ activeKeyId: sentinel, keys: [{ id: sentinel, secret: sentinel }] });
  const source = Object.freeze(input({ REFRESH_KEYS_JSON: raw }));
  assert.throws(
    () => parseEnvironment(source),
    (error) => {
      assert.ok(error instanceof EnvironmentError);
      assert.equal(error.cause, undefined);
      for (const output of [String(error), error.stack, inspect(error), JSON.stringify(error)]) {
        assert.equal(output.includes(sentinel), false);
        assert.equal(output.includes(raw), false);
      }
      return true;
    },
  );
  assert.equal(source.REFRESH_KEYS_JSON, raw);
  for (const rawJson of ['{broken', 'null', '[]', 'x'.repeat(16385)])
    reject({ OTP_KEYS_JSON: rawJson });
  reject({ EMAIL_TIMEOUT_MS: 'Infinity' });
  reject({ EMAIL_MAX_RETRIES: '3' });
  for (const field of ['JWT_ISSUER', 'JWT_AUDIENCE', 'API_ORIGIN', 'EMAIL_ADAPTER']) {
    reject({ [field]: null });
  }
});
