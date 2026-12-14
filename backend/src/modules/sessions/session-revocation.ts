/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Performs guarded logical compromise revocation after the caller has acquired the User fence.
 */
import type { ClientSession, Connection } from 'mongoose';
import { ApplicationError } from '../../shared/errors';
import { RateLimitStorageError } from '../../shared/rate-limit/mongo-rate-limit.store';
import type { SessionRecord } from './sessions.model';
export async function revokeCompromisedSession(
  connection: Connection,
  session: ClientSession,
  row: SessionRecord,
  observedAt: Date,
  testTime?: Date,
): Promise<Date> {
  if (!session.inTransaction() || !connection.db) throw new ApplicationError('INTERNAL_ERROR');
  const now = testTime ? { $literal: testTime } : '$$NOW';
  const updated = await connection.db
    .collection<SessionRecord>('sessions', { promoteBuffers: true })
    .findOneAndUpdate(
      {
        _id: row._id,
        userId: row.userId,
        credentialVersion: row.credentialVersion,
        mutationVersion: row.mutationVersion,
        revokedAt: null,
        $expr: {
          $and: [
            { $gte: [now, observedAt] },
            { $gt: ['$idleExpiresAt', now] },
            ...(row.scope === 'onboarding' ? [{ $gt: ['$onboardingExpiresAt', now] }] : []),
          ],
        },
      },
      [
        {
          $set: {
            revokedAt: now,
            revocationReason: 'refreshReuse',
            mutationVersion: { $add: ['$mutationVersion', 1] },
          },
        },
      ],
      { session, returnDocument: 'after', maxTimeMS: 5000 },
    );
  if (!updated?.revokedAt) throw new RateLimitStorageError(true);
  return updated.revokedAt;
}
