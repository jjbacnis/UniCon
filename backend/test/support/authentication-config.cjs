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
  return {
    NODE_ENV: 'test',
    JWT_SECRET: 'synthetic-application-only-secret-of-32-bytes',
    browser: {
      apiOrigin: 'http://localhost:3000',
      siteDomain: undefined,
      origins: ['http://localhost:5173'],
      trustedProxyCidrs: [],
    },
    ...overrides,
  };
}

module.exports = { authenticationEnvironment, applicationSettings };
