/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Validates required fenced identity facts for cleanup only, without granting account access.
 */
import { Types } from 'mongoose';
import { z } from 'zod';
import type { SessionUserFacts } from './users.session-fence';
import { normalizedEmailSchema } from './users.identity';
import { ApplicationError } from '../../shared/errors';
const factsSchema = z.strictObject({
  email: normalizedEmailSchema,
  status: z.enum(['active', 'suspended', 'deleted']),
  admin: z.boolean(),
  emailVerifiedAt: z.date(),
  institutionId: z.instanceof(Types.ObjectId),
  onboardingCompletedAt: z.date().nullable(),
});
export function requireLogoutUser(user: SessionUserFacts, now: Date): void {
  const parsed = factsSchema.safeParse({
    email: user.email,
    status: user.status,
    admin: user.admin,
    emailVerifiedAt: user.emailVerifiedAt,
    institutionId: user.institutionId,
    onboardingCompletedAt: user.onboardingCompletedAt,
  });
  if (
    !parsed.success ||
    !Number.isFinite(now.getTime()) ||
    now.getTime() < 0 ||
    parsed.data.email !== user.email ||
    parsed.data.emailVerifiedAt.getTime() < 0 ||
    parsed.data.emailVerifiedAt > now ||
    (parsed.data.onboardingCompletedAt &&
      (parsed.data.onboardingCompletedAt.getTime() < 0 || parsed.data.onboardingCompletedAt > now))
  )
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
}
