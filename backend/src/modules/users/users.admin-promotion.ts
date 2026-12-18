/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Grants administrator permission using current persisted identity facts under the shared User fence.
 */
import { Types, type ClientSession, type Connection } from 'mongoose';
import { ApplicationError } from '../../shared/errors';
import { RateLimitStorageError } from '../../shared/rate-limit/mongo-rate-limit.store';
import { normalizedEmailSchema } from './users.identity';
import { lockUserForSessionMutation } from './users.session-fence';

/** Throw inside the caller transaction so business denial also rolls back the fence. */
export class AdminPromotionDenied extends Error {}

export async function promoteUserAdministrator(options: {
  connection: Connection;
  session: ClientSession;
  userId: Types.ObjectId;
  environment: 'development' | 'test' | 'production';
}): Promise<{ status: 'promoted' | 'noop'; affectedId: string }> {
  const locked = await lockUserForSessionMutation(options).catch((error: unknown) => {
    if (error instanceof ApplicationError && error.errorCode === 'ACCOUNT_UNAVAILABLE')
      throw new AdminPromotionDenied();
    throw error;
  });
  const { user, observedAt } = locked;
  const verifiedAt = user.emailVerifiedAt;
  const completedAt = user.onboardingCompletedAt;
  if (
    !user._id.equals(options.userId) ||
    user.status !== 'active' ||
    typeof user.email !== 'string' ||
    normalizedEmailSchema.safeParse(user.email).data !== user.email ||
    !(user.institutionId instanceof Types.ObjectId) ||
    typeof user.admin !== 'boolean' ||
    !(verifiedAt instanceof Date) ||
    !Number.isFinite(verifiedAt.getTime()) ||
    !(completedAt instanceof Date) ||
    !Number.isFinite(completedAt.getTime()) ||
    verifiedAt.getTime() < 0 ||
    verifiedAt > completedAt ||
    completedAt > observedAt
  )
    throw new AdminPromotionDenied();
  const affectedId = options.userId.toHexString();
  if (user.admin) return { status: 'noop', affectedId };
  if (!options.connection.db) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  // Native writes preserve every other field and avoid Mongoose coercion/timestamp middleware.
  const result = await options.connection.db.collection('users').updateOne(
    {
      _id: options.userId,
      sessionMutationVersion: user.sessionMutationVersion,
      admin: false,
      status: 'active',
      email: user.email,
      institutionId: user.institutionId,
      emailVerifiedAt: verifiedAt,
      onboardingCompletedAt: completedAt,
    },
    { $set: { admin: true, updatedAt: observedAt } },
    { session: options.session, maxTimeMS: 5000 },
  );
  if (result.modifiedCount !== 1) throw new RateLimitStorageError(true);
  return { status: 'promoted', affectedId };
}
