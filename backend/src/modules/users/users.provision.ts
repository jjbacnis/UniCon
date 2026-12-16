/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Inserts the prepared identity through the real model on its owner connection and transaction.
 */
import { Types, type ClientSession, type Connection } from 'mongoose';
import User = require('./users.model');
import type { NewOtpUser } from './users.otp-identity';
import { z } from 'zod';
import { normalizedEmailSchema } from './users.identity';
import { ApplicationError } from '../../shared/errors';
const draftSchema = z.strictObject({
  userId: z.string().regex(/^[a-f0-9]{24}$/),
  email: normalizedEmailSchema,
  institutionId: z.string().regex(/^[a-f0-9]{24}$/),
  emailVerifiedAt: z.date().refine((date) => date.getTime() >= 0),
  status: z.literal('active'),
  admin: z.literal(false),
  onboardingCompletedAt: z.null(),
  sessionMutationVersion: z.literal(0),
});
export function createUserProvisioner(connection: Connection) {
  return async (draft: Readonly<NewOtpUser>, session: ClientSession): Promise<void> => {
    if (User.db !== connection || !session.inTransaction())
      throw new ApplicationError('INTERNAL_ERROR');
    const parsed = draftSchema.safeParse(draft);
    if (!parsed.success || parsed.data.email !== draft.email)
      throw new ApplicationError('VALIDATION_ERROR');
    const user = new User({
      _id: new Types.ObjectId(draft.userId),
      email: draft.email,
      emailVerifiedAt: draft.emailVerifiedAt,
      institutionId: new Types.ObjectId(draft.institutionId),
      status: draft.status,
      admin: draft.admin,
      onboardingCompletedAt: draft.onboardingCompletedAt,
      sessionMutationVersion: draft.sessionMutationVersion,
      createdAt: new Date(draft.emailVerifiedAt),
      updatedAt: new Date(draft.emailVerifiedAt),
    });
    // Preserve DB proof time despite a different host clock; ordinary schema validation stays on.
    await user.save({ session, timestamps: false });
  };
}
