/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Composes existing P5 services once with explicit settings; construction performs no readiness, I/O or issuance.
 */
import mongoose = require('mongoose');
import express = require('express');
import type { Environment } from '../config/environment';
import { ApplicationError } from '../shared/errors';
import { createRateLimitService } from '../shared/rate-limit/rate-limit.service';
import {
  operationalDefaults,
  createAuthenticationRateLimitPolicies,
} from '../shared/rate-limit/rate-limit.policies';
import { createTransactionCoordinator } from '../shared/database/transaction-coordinator';
import { selectEmailAdapter } from '../shared/email/email.service';
import { createOtpChallengeService } from '../modules/auth/otp-challenge.service';
import { createOtpEmailService } from '../modules/auth/otp-email.service';
import { createOtpRequestService } from '../modules/auth/otp-request.service';
import { createOtpRequestRouter } from '../modules/auth/otp-request.http';
import { createOtpVerificationService } from '../modules/auth/otp-verification.service';
import { createOtpVerificationRouter } from '../modules/auth/otp-verification.http';
import { createOtpIdentityResolver } from '../modules/users/users.otp-identity';
import { createUserProvisioner } from '../modules/users/users.provision';
import { findInstitutionByEmail } from '../modules/institutions/institutions.service';
import { createSessionService } from '../modules/sessions/sessions.service';
import { createSecurityEventWriter } from '../shared/email/security-events';
import { createAccessTokens } from '../modules/auth/access-token';
import { createSessionAuthorization } from '../modules/sessions/sessions.auth-facts';
import { createSessionAuthenticate } from '../middleware/session-authenticate';
import { createRefreshService } from '../modules/sessions/refresh.service';
import { createRefreshRouter } from '../modules/auth/auth.refresh.http';
import { createLogoutService } from '../modules/auth/auth.logout.service';
import { createLogoutRouter } from '../modules/auth/auth.logout.http';
import { createSessionCommands } from '../modules/sessions/session-commands.service';
import { createSessionCommandsRouter } from '../modules/sessions/session-commands.http';
import { createSessionManagement } from '../modules/sessions/sessions.management.service';
import { createSessionManagementRouter } from '../modules/sessions/sessions.management.http';
import { createOnboardingProfile } from '../modules/users/users.onboarding';
import { createOnboardingCompletion } from '../modules/sessions/sessions.onboarding.service';
import { createOnboardingRouter } from '../modules/users/users.onboarding.http';
import { createProfileManagement } from '../modules/users/users.profile.service';
import { createProfileRouter } from '../modules/users/users.profile.http';
export type ApplicationSettings = Pick<Environment, 'NODE_ENV' | 'JWT_SECRET' | 'authentication'>;
export function createAuthentication(config: ApplicationSettings) {
  const connection = mongoose.connection,
    settings = config.authentication,
    environment = config.NODE_ENV;
  const rateLimits = createRateLimitService({
    connection,
    environment,
    pseudonymKey: settings.rateLimitKey,
  });
  const transactions = createTransactionCoordinator({
    connection,
    settings: {
      maxTransactionAttempts: operationalDefaults.maxTransactionAttempts,
      maxCommitAttempts: operationalDefaults.maxCommitAttempts,
      maxTimeMs: operationalDefaults.maxTimeMs,
    },
  });
  const challenges = createOtpChallengeService({
    connection,
    environment,
    keys: settings.otpKeys,
    pseudonymKey: settings.rateLimitKey,
    policies: settings.policies,
    rateLimits,
    findInstitutionByEmail,
  });
  const email = createOtpEmailService({
    connection,
    environment,
    settings,
    rateLimits,
    challenges,
    adapter: selectEmailAdapter(environment, settings.email),
  });
  const creation = createSessionService({
    connection,
    environment,
    settings,
    transactions: rateLimits,
    authentication: { jwtSecret: config.JWT_SECRET },
  });
  const identities = createOtpIdentityResolver({
    connection,
    environment,
    insertUser: createUserProvisioner(connection),
  });
  const policies = createAuthenticationRateLimitPolicies(settings.policies);
  const events = createSecurityEventWriter({
    connection,
    retentionDays: settings.policies.operationalRetentionDays,
  });
  const verify = createOtpVerificationService({
    rateLimits,
    policies,
    challenges,
    identities,
    sessions: creation,
    events,
  });
  const requests = createOtpRequestService({ rateLimits, policies, otpEmail: email });
  const tokens = createAccessTokens({
    secret: config.JWT_SECRET,
    issuer: settings.access.issuer,
    audience: settings.access.audience,
    lifetimeSeconds: settings.policies.sessions.accessTokenSeconds,
  });
  const authorization = createSessionAuthorization({
    connection,
    environment,
    activityUpdateSeconds: settings.policies.sessions.activityUpdateSeconds,
  });
  const refresh = createRefreshService({
    connection,
    environment,
    settings,
    jwtSecret: config.JWT_SECRET,
    rateLimits,
    sendSecurityEvent: email.email.sendSecurityEvent,
  });
  const logout = createLogoutService({
    connection,
    environment,
    keys: settings.refreshKeys,
    accessAudience: settings.access.audience,
    transactions,
  });
  const commands = createSessionCommands({
    connection,
    environment,
    tokens,
    transactions,
    keys: settings.refreshKeys,
    accessAudience: settings.access.audience,
    maxActiveSessions: settings.policies.sessions.maxActive,
  });
  const management = createSessionManagement({
    connection,
    environment,
    tokens,
    transactions,
    maxActiveSessions: settings.policies.sessions.maxActive,
  });
  const authRouter = express.Router();
  authRouter.use(createOtpRequestRouter({ service: requests, browser: settings.browser }));
  authRouter.use(
    createOtpVerificationRouter({
      service: verify,
      email: email.email,
      environment,
      browser: settings.browser,
    }),
  );
  authRouter.use(createRefreshRouter({ service: refresh, environment, browser: settings.browser }));
  authRouter.use(createLogoutRouter({ service: logout, environment, browser: settings.browser }));
  authRouter.use((_req, _res, next) => next(new ApplicationError('ROUTE_NOT_FOUND')));
  const sessionRouter = express.Router();
  sessionRouter.use(
    createSessionCommandsRouter({ service: commands, environment, browser: settings.browser }),
  );
  sessionRouter.use(createSessionManagementRouter({ service: management }));
  sessionRouter.use((_req, _res, next) => next(new ApplicationError('ROUTE_NOT_FOUND')));
  const completion = createOnboardingCompletion({
    connection,
    environment,
    settings,
    jwtSecret: config.JWT_SECRET,
    rateLimits,
    profile: createOnboardingProfile({ connection, environment }),
  });
  return {
    resourceServices: {
      connection,
      environment,
      transactions,
      tokens: { verify: tokens.verify, assertTime: tokens.assertTime },
    },
    profileRouter: createProfileRouter({
      service: createProfileManagement({ connection, environment, tokens, transactions }),
    }),
    onboardingRouter: createOnboardingRouter({
      service: completion,
      environment,
      browser: settings.browser,
    }),
    authRouter,
    sessionRouter,
    authenticate: createSessionAuthenticate(tokens, authorization),
  };
}
