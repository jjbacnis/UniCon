/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves only a current refresh credential for cleanup and returns only confirmed safe logout outcomes.
 */
import { Types, type Connection, type ClientSession } from 'mongoose';
import { z } from 'zod';
import type { AuthenticationSettings } from '../../config/authentication';
import type { createTransactionCoordinator } from '../../shared/database/transaction-coordinator';
import { createDatabaseClock } from '../../shared/database/database-clock';
import { ApplicationError } from '../../shared/errors';
import { lockUserForSessionMutation } from '../users/users.session-fence';
import { requireLogoutUser } from '../users/users.logout-policy';
import { verifySessionIndexes } from '../sessions/sessions.model';
import { revokeSessionInTransaction } from '../sessions/session-revocation';
import {
  parseRefreshCredential,
  authenticateRefresh,
  verificationKey,
  deploymentAudience,
  sameRefreshDigest,
} from '../sessions/refresh-credential';
const factsSchema = z.strictObject({
  _id: z.instanceof(Types.ObjectId),
  userId: z.instanceof(Types.ObjectId),
  scope: z.enum(['onboarding', 'full']),
  credentialVersion: z.number().int().min(1).max(0xffffffff),
  currentGeneration: z.number().int().min(0).max(0xffffffff),
  currentTokenDigest: z.instanceof(Buffer).refine((value) => value.length === 32),
  currentRefreshKeyId: z.string().regex(/^[a-z0-9_-]{1,16}$/),
  mutationVersion: z
    .number()
    .int()
    .min(1)
    .max(Number.MAX_SAFE_INTEGER - 1),
  createdAt: z.date(),
  lastActiveAt: z.date(),
  lastRotatedAt: z.date().nullable(),
  lastRefreshedAt: z.date().nullable(),
  idleExpiresAt: z.date(),
  onboardingExpiresAt: z.date().nullable(),
  revokedAt: z.date().nullable(),
  revocationReason: z.string().min(1).max(64).nullable(),
  observedAt: z.date(),
});
export const logoutSessionProjection = Object.freeze({
  _id: 1,
  userId: 1,
  scope: 1,
  credentialVersion: 1,
  currentGeneration: 1,
  currentTokenDigest: 1,
  currentRefreshKeyId: 1,
  mutationVersion: 1,
  createdAt: 1,
  lastActiveAt: 1,
  lastRotatedAt: 1,
  lastRefreshedAt: 1,
  idleExpiresAt: 1,
  onboardingExpiresAt: 1,
  revokedAt: 1,
  revocationReason: 1,
});
export function createLogoutService(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  keys: AuthenticationSettings['refreshKeys'];
  accessAudience: string;
  transactions: ReturnType<typeof createTransactionCoordinator>;
  testClock?: () => Date;
}) {
  const clock = createDatabaseClock(options);
  const testClock = options.testClock;
  const audience = deploymentAudience(options.environment, options.accessAudience);
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  let readiness: Promise<void> | undefined;
  const ready = async () => {
    if (!readiness)
      readiness = verifySessionIndexes(options.connection).catch(() => {
        readiness = undefined;
        throw unavailable();
      });
    await readiness;
  };
  return {
    ready,
    async logout(raw: unknown): Promise<void> {
      let parsed: ReturnType<typeof parseRefreshCredential>;
      try {
        parsed = parseRefreshCredential(raw);
      } catch (error: unknown) {
        if (error instanceof ApplicationError && error.errorCode === 'REFRESH_TOKEN_INVALID')
          return;
        throw error;
      }
      if (!options.keys.keys.some((key) => key.id === parsed.keyId)) return;
      let lastTime = -1;
      const observe = (time: Date) => {
        if (!Number.isFinite(time.getTime()) || time.getTime() < 0 || time.getTime() < lastTime)
          throw unavailable();
        lastTime = time.getTime();
        return time;
      };
      const load = async (session?: ClientSession) => {
        if (!options.connection.db) throw unavailable();
        const sampled = options.testClock ? observe(options.testClock()) : undefined;
        const rows = await options.connection.db
          .collection('sessions', { promoteBuffers: true })
          .aggregate(
            [
              { $match: { _id: new Types.ObjectId(parsed.sessionId) } },
              { $project: logoutSessionProjection },
              { $set: { observedAt: sampled ? { $literal: sampled } : '$$NOW' } },
            ],
            { session, readPreference: 'primary', maxTimeMS: 5000 },
          )
          .toArray();
        if (!rows[0]) return undefined;
        const checked = factsSchema.safeParse(rows[0]);
        if (!checked.success) throw unavailable();
        const row = checked.data,
          now = observe(row.observedAt);
        if (
          row._id.toHexString() !== parsed.sessionId ||
          row.createdAt.getTime() < 0 ||
          row.createdAt > now ||
          row.lastActiveAt < row.createdAt ||
          row.lastActiveAt > now ||
          row.idleExpiresAt <= row.createdAt ||
          (row.lastRotatedAt && (row.lastRotatedAt < row.createdAt || row.lastRotatedAt > now)) ||
          (row.lastRefreshedAt &&
            (row.lastRefreshedAt < row.createdAt || row.lastRefreshedAt > now)) ||
          (row.onboardingExpiresAt !== null && row.onboardingExpiresAt <= row.createdAt) ||
          (row.scope === 'onboarding' &&
            (!row.onboardingExpiresAt || row.idleExpiresAt > row.onboardingExpiresAt)) ||
          (row.revokedAt === null) !== (row.revocationReason === null) ||
          (row.revokedAt && (row.revokedAt < row.createdAt || row.revokedAt > now))
        )
          throw unavailable();
        return row;
      };
      try {
        const initialTime = observe(await clock.sample());
        let credential: ReturnType<typeof authenticateRefresh>;
        try {
          credential = authenticateRefresh(parsed, options.keys, audience, initialTime);
        } catch (error: unknown) {
          if (error instanceof ApplicationError && error.errorCode === 'REFRESH_TOKEN_INVALID')
            return;
          throw error;
        }
        await ready();
        const located = await load();
        if (!located) return;
        await options.transactions.withTransaction(async (session) => {
          const locked = await lockUserForSessionMutation({
            connection: options.connection,
            session,
            userId: located.userId,
            environment: options.environment,
            testTime: options.testClock ? observe(options.testClock()) : undefined,
          });
          const now = observe(locked.observedAt);
          requireLogoutUser(locked.user, now);
          const current = await load(session);
          if (!current) return;
          if (!current.userId.equals(locked.user._id)) throw unavailable();
          try {
            verificationKey(options.keys, credential.keyId, current.observedAt);
          } catch (error: unknown) {
            if (error instanceof ApplicationError && error.errorCode === 'REFRESH_TOKEN_INVALID')
              return;
            throw error;
          }
          if (
            credential.epoch !== current.credentialVersion ||
            credential.generation !== current.currentGeneration ||
            credential.keyId !== current.currentRefreshKeyId ||
            !sameRefreshDigest(credential.digest, current.currentTokenDigest)
          )
            return;
          await revokeSessionInTransaction({
            connection: options.connection,
            session,
            userId: locked.user._id,
            sessionId: current._id,
            reason: 'logout',
            observedAt: current.observedAt,
            environment: options.environment,
            testClock: testClock ? () => observe(testClock()) : undefined,
            expected: {
              credentialVersion: current.credentialVersion,
              mutationVersion: current.mutationVersion,
            },
          });
        });
      } catch (error: unknown) {
        if (error instanceof ApplicationError && error.errorCode === 'INTERNAL_ERROR') throw error;
        throw unavailable(); // Including orphaned User, driver errors and unresolved commit; never a successful clear.
      }
    },
  };
}
