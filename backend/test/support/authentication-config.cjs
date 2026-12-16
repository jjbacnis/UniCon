/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Supplies synthetic authentication settings for isolated tests; never reads real environment files.
 */

function authenticationEnvironment(overrides = {}) {
  const production = overrides.NODE_ENV === 'production';
  return {
    OTP_KEYS_JSON: JSON.stringify({
      activeKeyId: 'otp-test',
      keys: [{ id: 'otp-test', secret: 'synthetic-otp-only-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }],
    }),
    REFRESH_KEYS_JSON: JSON.stringify({
      activeKeyId: 'refresh-test',
      keys: [
        {
          id: 'refresh-test',
          secret: 'synthetic-refresh-only-key-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        },
      ],
    }),
    RATE_LIMIT_KEY: 'synthetic-pseudonym-only-key-cccccccccccccccccccccccccccccccc',
    ...(production ? { AUTH_SITE_DOMAIN: 'unicon.example' } : {}),
    API_ORIGIN: production ? 'https://api.unicon.example' : 'http://localhost:3000',
    FRONTEND_ORIGINS_JSON: JSON.stringify([
      production ? 'https://app.unicon.example' : 'http://localhost:5173',
    ]),
    EMAIL_ADAPTER: production ? 'resend' : 'fake',
    EMAIL_FROM: 'security@mail.unicon.example',
    EMAIL_LOGO_URL: 'https://mail.unicon.example/assets/unicon-logo-v1.png',
    RESEND_API_KEY: 're_synthetic_test_only',
    ...overrides,
  };
}

function applicationSettings(overrides = {}) {
  const NODE_ENV = overrides.NODE_ENV ?? 'test';
  const JWT_SECRET = overrides.JWT_SECRET ?? 'synthetic-application-only-secret-of-32-bytes';
  const { parseAuthenticationSettings } = require('../../dist/config/authentication');
  const parsed = parseAuthenticationSettings(
    authenticationEnvironment({ NODE_ENV }),
    NODE_ENV,
    JWT_SECRET,
  );
  const browser = overrides.browser ?? parsed.browser;
  return { NODE_ENV, JWT_SECRET, browser, authentication: { ...parsed, browser }, ...overrides };
}

module.exports = { authenticationEnvironment, applicationSettings };
