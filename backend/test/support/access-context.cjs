/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Supplies synthetic current-state facts for transport unit tests; real authorization is exercised in integration.
 */
const { createAccessTokens } = require('../../dist/modules/auth/access-token');
const authorization = require('../../dist/modules/sessions/sessions.auth-facts');
const { requireActiveAccount } = require('../../dist/shared/authorization');
const { ApplicationError } = require('../../dist/shared/errors');
const { applicationSettings } = require('./authentication-config.cjs');
const sid = '111111111111111111111111';
function issueForAccount(account, secret) {
  const settings = applicationSettings({ JWT_SECRET: secret }),
    now = new Date();
  return createAccessTokens({
    secret,
    issuer: settings.authentication.access.issuer,
    audience: settings.authentication.access.audience,
    lifetimeSeconds: 900,
  }).issue({
    userId: account.id,
    sessionId: sid,
    purpose: 'full',
    credentialVersion: 1,
    now,
    deadline: new Date(+now + 86400000),
  }).accessToken;
}
function mockAuthorization(context, initial = {}) {
  const state = { email: 'current@example.invalid', status: 'active', admin: false, ...initial };
  const fake = {
    state,
    load: async (claims) => {
      const actor = requireActiveAccount(
        state.missing
          ? null
          : { id: claims.sub, email: state.email, status: state.status, admin: state.admin },
      );
      if (state.revoked) throw new ApplicationError('SESSION_REVOKED');
      const now = new Date();
      return {
        actor,
        now,
        session: {
          id: claims.sid,
          userId: claims.sub,
          scope: claims.purpose,
          credentialVersion: claims.credentialVersion,
          observedAt: now,
          createdAt: new Date(+now - 86400000),
          lastActiveAt: now,
          idleExpiresAt: new Date(+now + 86400000),
          onboardingExpiresAt: null,
          managementAllowedAt: new Date(+now - 1000),
          revokedAt: null,
        },
      };
    },
    touch: async () => false,
  };
  context.mock.method(authorization, 'createSessionAuthorization', () => fake);
  return fake;
}
module.exports = { mockAuthorization, issueForAccount };
