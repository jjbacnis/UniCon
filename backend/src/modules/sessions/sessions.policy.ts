/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Resolves session scope, fixed/sliding deadlines and backend management permissions from current facts.
 */
import { z } from 'zod';
import { Types } from 'mongoose';
import type { AuthenticationPolicies } from '../../config/authentication-policies';
import type { SessionUserFacts } from '../users/users.session-fence';
import { normalizedEmailSchema } from '../users/users.identity';
import { ApplicationError } from '../../shared/errors';
export type SessionScope = 'onboarding' | 'full';
const deviceText = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\u0000-\u001f\u007f]+$/);
export const sessionCreationSchema = z.strictObject({
  userId: z.string().regex(/^[a-f0-9]{24}$/),
  browser: deviceText.default('Unknown browser'),
  os: deviceText.default('Unknown OS'),
});
export type SessionCreationInput = z.input<typeof sessionCreationSchema>;
export function resolveSessionRules(
  user: SessionUserFacts,
  now: Date,
  isNewAccount: boolean,
  policies: AuthenticationPolicies['sessions'],
) {
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  if (!(now instanceof Date) || !Number.isFinite(now.getTime()) || now.getTime() < 0)
    throw unavailable();
  if (user.status === 'suspended' || user.status === 'deleted')
    throw new ApplicationError('ACCOUNT_INACTIVE');
  const email = normalizedEmailSchema.safeParse(user.email);
  if (
    user.status !== 'active' ||
    typeof user.admin !== 'boolean' ||
    !email.success ||
    email.data !== user.email ||
    !(user.institutionId instanceof Types.ObjectId) ||
    !(user.emailVerifiedAt instanceof Date) ||
    !Number.isFinite(user.emailVerifiedAt.getTime()) ||
    user.emailVerifiedAt > now ||
    user.emailVerifiedAt.getTime() < 0 ||
    (user.onboardingCompletedAt !== null && !(user.onboardingCompletedAt instanceof Date))
  )
    throw unavailable();
  if (
    user.onboardingCompletedAt instanceof Date &&
    (!Number.isFinite(user.onboardingCompletedAt.getTime()) ||
      user.onboardingCompletedAt > now ||
      user.onboardingCompletedAt.getTime() < 0)
  )
    throw unavailable();
  if (isNewAccount && user.onboardingCompletedAt !== null) throw unavailable();
  const scope: SessionScope = user.onboardingCompletedAt === null ? 'onboarding' : 'full';
  const expiresAt = new Date(
    now.getTime() +
      (scope === 'full' ? policies.fullIdleSeconds : policies.onboardingSeconds) * 1000,
  );
  const managementAllowedAt = new Date(
    now.getTime() + (isNewAccount ? 0 : policies.managementCooldownSeconds * 1000),
  );
  if (!Number.isFinite(expiresAt.getTime()) || !Number.isFinite(managementAllowedAt.getTime()))
    throw unavailable();
  return {
    scope,
    idleExpiresAt: expiresAt,
    onboardingExpiresAt: scope === 'onboarding' ? expiresAt : null,
    managementAllowedAt,
  };
}
export function canManageOtherSessions(
  session: {
    scope: SessionScope;
    revokedAt: Date | null;
    idleExpiresAt: Date;
    onboardingExpiresAt: Date | null;
    managementAllowedAt: Date;
  },
  now: Date,
): boolean {
  return (
    Number.isFinite(now.getTime()) &&
    session.scope === 'full' &&
    session.revokedAt === null &&
    session.onboardingExpiresAt === null &&
    session.idleExpiresAt > now &&
    session.managementAllowedAt <= now
  );
}
