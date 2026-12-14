/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Serializes account/session mutations on the stable User document before any Session write.
 */
import { Types, type ClientSession, type Connection } from 'mongoose';
import { ApplicationError } from '../../shared/errors';
import { RateLimitStorageError } from '../../shared/rate-limit/mongo-rate-limit.store';
export interface SessionUserFacts {
  _id: Types.ObjectId;
  email?: unknown;
  status?: unknown;
  admin?: unknown;
  emailVerifiedAt?: unknown;
  institutionId?: unknown;
  onboardingCompletedAt?: unknown;
  sessionMutationVersion?: number;
}
const projection = {
  _id: 1,
  email: 1,
  status: 1,
  admin: 1,
  emailVerifiedAt: 1,
  institutionId: 1,
  onboardingCompletedAt: 1,
  sessionMutationVersion: 1,
} as const;
export async function lockUserForSessionMutation(options: {
  connection: Connection;
  session: ClientSession;
  userId: Types.ObjectId;
  environment: 'development' | 'test' | 'production';
  testTime?: Date;
}): Promise<{ user: SessionUserFacts; observedAt: Date }> {
  if (options.testTime && options.environment !== 'test')
    throw new ApplicationError('INTERNAL_ERROR');
  if (!options.session.inTransaction() || !options.connection.db)
    throw new ApplicationError('INTERNAL_ERROR');
  const users = options.connection.db.collection<SessionUserFacts>('users');
  const current = await users.findOne(
    { _id: options.userId },
    { session: options.session, projection, maxTimeMS: 5000 },
  );
  if (!current) throw new ApplicationError('ACCOUNT_UNAVAILABLE');
  const version = current.sessionMutationVersion;
  if (
    version !== undefined &&
    (typeof version !== 'number' ||
      !Number.isSafeInteger(version) ||
      version < 0 ||
      version >= Number.MAX_SAFE_INTEGER - 1)
  )
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  if (!options.session.inTransaction()) throw new ApplicationError('INTERNAL_ERROR');
  const write = await users.updateOne(
    {
      _id: options.userId,
      sessionMutationVersion: version === undefined ? { $exists: false } : version,
    },
    { $inc: { sessionMutationVersion: 1 } },
    { session: options.session, maxTimeMS: 5000 },
  );
  if (write.modifiedCount !== 1) throw new RateLimitStorageError(true);
  const rows = await users
    .aggregate<
      SessionUserFacts & { observedAt: Date }
    >([{ $match: { _id: options.userId } }, { $project: projection }, { $set: { observedAt: options.testTime ? { $literal: options.testTime } : '$$NOW' } }], { session: options.session, maxTimeMS: 5000 })
    .toArray();
  if (
    !rows[0] ||
    !(rows[0].observedAt instanceof Date) ||
    !Number.isFinite(rows[0].observedAt.getTime())
  )
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  return { user: rows[0], observedAt: rows[0].observedAt };
}
