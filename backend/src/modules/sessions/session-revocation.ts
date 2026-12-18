/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Shares narrow guarded logical revocation inside a caller-owned User-fenced transaction; never authorizes a client.
 */
import { Types, type ClientSession, type Connection } from 'mongoose';
import { z } from 'zod';
import { ApplicationError } from '../../shared/errors';
import { RateLimitStorageError } from '../../shared/rate-limit/mongo-rate-limit.store';
import type { SessionRecord } from './sessions.model';
const reasonSchema = z.enum(['refreshReuse', 'logout', 'userRevoked', 'revokeOthers']);
type RevocationReason = z.output<typeof reasonSchema>;
export const sessionRevocationProjection = Object.freeze({
  _id: 1,
  userId: 1,
  scope: 1,
  credentialVersion: 1,
  mutationVersion: 1,
  createdAt: 1,
  idleExpiresAt: 1,
  onboardingExpiresAt: 1,
  revokedAt: 1,
  revocationReason: 1,
});
const versionSchema = z
  .number()
  .int()
  .min(1)
  .max(Number.MAX_SAFE_INTEGER - 1);
const epochSchema = z.number().int().min(1).max(0xffffffff);
const factsSchema = z.strictObject({
  _id: z.instanceof(Types.ObjectId),
  userId: z.instanceof(Types.ObjectId),
  scope: z.enum(['onboarding', 'full']),
  credentialVersion: epochSchema,
  mutationVersion: versionSchema,
  createdAt: z.date(),
  idleExpiresAt: z.date(),
  onboardingExpiresAt: z.date().nullable(),
  revokedAt: z.date().nullable(),
  revocationReason: z.string().min(1).max(64).nullable(),
  observedAt: z.date(),
});
interface RevocationOptions {
  connection: Connection;
  session: ClientSession;
  userId: Types.ObjectId;
  sessionId: Types.ObjectId;
  reason: RevocationReason;
  observedAt: Date;
  environment: 'development' | 'test' | 'production';
  testClock?: () => Date;
  // Propagate validated read/write DB samples to a caller's transaction-wide rollback guard.
  observeTime?: (now: Date) => void;
  authorizationDeadline?: Date;
  expected?: { credentialVersion: number; mutationVersion: number };
}
export type SessionRevocationOutcome =
  | { kind: 'revoked'; revokedAt: Date }
  | { kind: 'alreadyRevoked'; revokedAt: Date }
  | { kind: 'expired' }
  | { kind: 'notFound' };

// Caller must establish indexes, acquire the User fence and validate operation-specific authority first.
// This function neither owns/retries the transaction nor decides HTTP/cookie/event outcomes.
export async function revokeSessionInTransaction(
  options: RevocationOptions,
): Promise<SessionRevocationOutcome> {
  const validTime = (value: Date) =>
    value instanceof Date && Number.isFinite(value.getTime()) && value.getTime() >= 0;
  if (
    !options.session.inTransaction() ||
    !(options.userId instanceof Types.ObjectId) ||
    !(options.sessionId instanceof Types.ObjectId) ||
    !reasonSchema.safeParse(options.reason).success ||
    !['development', 'test', 'production'].includes(options.environment) ||
    !validTime(options.observedAt) ||
    (options.authorizationDeadline !== undefined && !validTime(options.authorizationDeadline)) ||
    (options.testClock !== undefined &&
      (options.environment !== 'test' || typeof options.testClock !== 'function')) ||
    (options.expected &&
      (!epochSchema.safeParse(options.expected.credentialVersion).success ||
        !versionSchema.safeParse(options.expected.mutationVersion).success))
  )
    throw new ApplicationError('INTERNAL_ERROR');
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  if (!options.connection.db || options.connection.readyState !== 1) throw unavailable();
  const collection = options.connection.db.collection('sessions');
  const timeExpression = () => {
    if (!options.testClock) return '$$NOW';
    const sampled = options.testClock();
    if (!validTime(sampled)) throw new ApplicationError('INTERNAL_ERROR');
    return { $literal: sampled };
  };
  const readAt = timeExpression();
  const rows = await collection
    .aggregate(
      [
        { $match: { _id: options.sessionId, userId: options.userId } },
        { $project: sessionRevocationProjection },
        { $set: { observedAt: readAt } },
      ],
      { session: options.session, maxTimeMS: 5000 },
    )
    .toArray();
  if (!rows[0]) return { kind: 'notFound' };
  const parsed = factsSchema.safeParse(rows[0]);
  if (!parsed.success) throw unavailable();
  const row = parsed.data,
    now = row.observedAt;
  if (
    !row._id.equals(options.sessionId) ||
    !row.userId.equals(options.userId) ||
    now < options.observedAt ||
    row.createdAt.getTime() < 0 ||
    row.createdAt > now ||
    row.idleExpiresAt <= row.createdAt ||
    (row.onboardingExpiresAt !== null && row.onboardingExpiresAt <= row.createdAt) ||
    (row.scope === 'onboarding' &&
      (!row.onboardingExpiresAt || row.idleExpiresAt > row.onboardingExpiresAt)) ||
    (row.revokedAt === null) !== (row.revocationReason === null) ||
    (row.revokedAt && (row.revokedAt < row.createdAt || row.revokedAt > now))
  )
    throw unavailable();
  options.observeTime?.(now);
  if (
    options.expected &&
    (row.credentialVersion !== options.expected.credentialVersion ||
      row.mutationVersion !== options.expected.mutationVersion)
  )
    throw new RateLimitStorageError(true);
  if (row.revokedAt) return { kind: 'alreadyRevoked', revokedAt: row.revokedAt };
  if (
    row.idleExpiresAt <= now ||
    (row.scope === 'onboarding' && row.onboardingExpiresAt && row.onboardingExpiresAt <= now)
  )
    return { kind: 'expired' };
  if (options.authorizationDeadline && options.authorizationDeadline <= now)
    throw new RateLimitStorageError(true);
  if (row.mutationVersion >= Number.MAX_SAFE_INTEGER - 1) throw unavailable();
  const at = timeExpression();
  const updated = await collection.findOneAndUpdate(
    {
      _id: row._id,
      userId: row.userId,
      scope: row.scope,
      credentialVersion: row.credentialVersion,
      mutationVersion: row.mutationVersion,
      revokedAt: null,
      $expr: {
        $and: [
          { $gte: [at, now] },
          { $gt: ['$idleExpiresAt', at] },
          ...(options.authorizationDeadline ? [{ $gt: [options.authorizationDeadline, at] }] : []),
          ...(row.scope === 'onboarding' ? [{ $gt: ['$onboardingExpiresAt', at] }] : []),
        ],
      },
    },
    [
      {
        $set: {
          revokedAt: at,
          revocationReason: options.reason,
          mutationVersion: { $add: ['$mutationVersion', 1] },
        },
      },
    ],
    {
      session: options.session,
      returnDocument: 'after',
      projection: { _id: 1, revokedAt: 1 },
      maxTimeMS: 5000,
    },
  );
  if (!updated) throw new RateLimitStorageError(true);
  if (
    !(updated.revokedAt instanceof Date) ||
    !validTime(updated.revokedAt) ||
    updated.revokedAt < now
  )
    throw unavailable();
  options.observeTime?.(updated.revokedAt);
  return { kind: 'revoked', revokedAt: updated.revokedAt };
}

// Preserve 06E.1: an unexpected terminal/missing target retries the whole containment transaction.
export async function revokeCompromisedSession(
  options: Omit<
    RevocationOptions,
    'reason' | 'userId' | 'sessionId' | 'expected' | 'authorizationDeadline'
  > & {
    row: Pick<SessionRecord, '_id' | 'userId' | 'credentialVersion' | 'mutationVersion'>;
  },
): Promise<Date> {
  const result = await revokeSessionInTransaction({
    connection: options.connection,
    session: options.session,
    environment: options.environment,
    observedAt: options.observedAt,
    testClock: options.testClock,
    userId: options.row.userId,
    sessionId: options.row._id,
    expected: {
      credentialVersion: options.row.credentialVersion,
      mutationVersion: options.row.mutationVersion,
    },
    reason: 'refreshReuse',
  });
  if (result.kind !== 'revoked') throw new RateLimitStorageError(true);
  return result.revokedAt;
}
