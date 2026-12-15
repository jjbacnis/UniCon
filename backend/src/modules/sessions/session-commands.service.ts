/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Authorizes Bearer revocations in a User-fenced transaction with current shared validators and DB deadlines.
 */
import { Types, type Connection, type ClientSession } from 'mongoose';
import { z } from 'zod';
import type { AuthenticationSettings } from '../../config/authentication';
import type { createAccessTokens } from '../auth/access-token';
import type { createTransactionCoordinator } from '../../shared/database/transaction-coordinator';
import { ApplicationError } from '../../shared/errors';
import { RateLimitStorageError } from '../../shared/rate-limit/mongo-rate-limit.store';
import { lockUserForSessionMutation, type SessionUserFacts } from '../users/users.session-fence';
import { validateSessionAccount } from '../users/users.auth-facts';
import {
  sessionAuthProjection,
  parseSessionAuthorization,
  requireSessionAccountScope,
} from './sessions.auth-facts';
import { canManageOtherSessions } from './sessions.policy';
import { sessionRecordSchema, verifySessionIndexes } from './sessions.model';
import { revokeSessionInTransaction } from './session-revocation';
import {
  authenticateRefresh,
  parseRefreshCredential,
  sameRefreshDigest,
  deploymentAudience,
} from './refresh-credential';
export const sessionTargetIdSchema = z
  .string()
  .regex(/^[a-fA-F0-9]{24}$/)
  .transform((value) => value.toLowerCase());
const cookieProofSchema = z.strictObject({
  _id: sessionRecordSchema.shape._id,
  userId: sessionRecordSchema.shape.userId,
  credentialVersion: sessionRecordSchema.shape.credentialVersion,
  currentGeneration: sessionRecordSchema.shape.currentGeneration,
  currentRefreshKeyId: sessionRecordSchema.shape.currentRefreshKeyId,
  currentTokenDigest: sessionRecordSchema.shape.currentTokenDigest,
});
export function createSessionCommands(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  tokens: Pick<ReturnType<typeof createAccessTokens>, 'verify' | 'assertTime'>;
  transactions: ReturnType<typeof createTransactionCoordinator>;
  keys: AuthenticationSettings['refreshKeys'];
  accessAudience: string;
  maxActiveSessions: number;
  testClock?: () => Date;
}) {
  if (
    (options.testClock && options.environment !== 'test') ||
    !Number.isSafeInteger(options.maxActiveSessions) ||
    options.maxActiveSessions < 1
  )
    throw new ApplicationError('INTERNAL_ERROR');
  const testClock = options.testClock;
  const audience = deploymentAudience(options.environment, options.accessAudience);
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const collection = () => {
    if (!options.connection.db || options.connection.readyState !== 1) throw unavailable();
    return options.connection.db.collection('sessions', { promoteBuffers: true });
  };
  let readiness: Promise<void> | undefined;
  async function ready() {
    if (!readiness)
      readiness = verifySessionIndexes(options.connection).catch(() => {
        readiness = undefined;
        throw unavailable();
      });
    await readiness;
  }
  async function run(
    accessToken: unknown,
    targetId: string | undefined,
    readSelfCookie?: () => unknown,
  ) {
    const claims = options.tokens.verify(accessToken); // Public service accepts raw token only, never caller-asserted claims.
    const self = targetId === claims.sid;
    const rawCookie = self ? readSelfCookie?.() : undefined;
    let lastObserved = -1;
    const observe = (now: Date) => {
      if (
        !(now instanceof Date) ||
        !Number.isFinite(now.getTime()) ||
        now.getTime() < 0 ||
        now.getTime() < lastObserved
      )
        throw unavailable();
      lastObserved = now.getTime();
      return now;
    };
    const readCurrent = async (
      session: ClientSession,
      user: SessionUserFacts,
      management: boolean,
    ) => {
      const sampled = options.testClock ? observe(options.testClock()) : undefined;
      const rows = await collection()
        .aggregate(
          [
            { $match: { _id: new Types.ObjectId(claims.sid) } },
            { $project: sessionAuthProjection },
            { $set: { observedAt: sampled ? { $literal: sampled } : '$$NOW' } },
          ],
          { session, maxTimeMS: 5000 },
        )
        .toArray();
      if (!rows[0]) throw new ApplicationError('SESSION_EXPIRED');
      const current = parseSessionAuthorization(rows[0], claims);
      observe(current.now);
      const account = validateSessionAccount(
        {
          _id: user._id,
          email: user.email,
          status: user.status,
          admin: user.admin,
          onboardingCompletedAt: user.onboardingCompletedAt,
        },
        user._id,
        current.now,
      );
      requireSessionAccountScope(current.session, account);
      options.tokens.assertTime(claims, current.now);
      if (management && !canManageOtherSessions(current.session, current.now))
        throw new ApplicationError('SESSION_MANAGEMENT_RESTRICTED');
      return current;
    };
    const matchingCookie = async (
      raw: unknown,
      session: ClientSession,
      now: Date,
    ): Promise<boolean> => {
      if (raw === undefined) return false;
      let credential: ReturnType<typeof authenticateRefresh>;
      try {
        credential = authenticateRefresh(parseRefreshCredential(raw), options.keys, audience, now);
      } catch (error: unknown) {
        if (error instanceof ApplicationError && error.errorCode === 'REFRESH_TOKEN_INVALID')
          return false;
        throw error;
      }
      if (credential.sessionId !== claims.sid) return false;
      const row = await collection().findOne(
        { _id: new Types.ObjectId(claims.sid), userId: new Types.ObjectId(claims.sub) },
        {
          session,
          projection: {
            _id: 1,
            userId: 1,
            credentialVersion: 1,
            currentGeneration: 1,
            currentRefreshKeyId: 1,
            currentTokenDigest: 1,
          },
          maxTimeMS: 5000,
        },
      );
      const proof = cookieProofSchema.safeParse(row);
      if (!proof.success) throw unavailable();
      return (
        proof.data._id.toHexString() === claims.sid &&
        proof.data.userId.toHexString() === claims.sub &&
        proof.data.credentialVersion === claims.credentialVersion &&
        credential.epoch === proof.data.credentialVersion &&
        credential.generation === proof.data.currentGeneration &&
        credential.keyId === proof.data.currentRefreshKeyId &&
        sameRefreshDigest(credential.digest, proof.data.currentTokenDigest)
      );
    };
    try {
      await ready();
      return await options.transactions.withTransaction(async (session) => {
        const locked = await lockUserForSessionMutation({
          connection: options.connection,
          session,
          userId: new Types.ObjectId(claims.sub),
          environment: options.environment,
          testTime: options.testClock ? observe(options.testClock()) : undefined,
        });
        observe(locked.observedAt);
        const current = await readCurrent(session, locked.user, !self);
        if (targetId !== undefined) {
          const clearCookie = self && (await matchingCookie(rawCookie, session, current.now));
          const outcome = await revokeSessionInTransaction({
            connection: options.connection,
            session,
            userId: locked.user._id,
            sessionId: new Types.ObjectId(targetId),
            reason: 'userRevoked',
            observedAt: current.now,
            observeTime: observe,
            environment: options.environment,
            testClock: testClock ? () => observe(testClock()) : undefined,
            authorizationDeadline: self ? new Date(claims.exp * 1000) : undefined,
          });
          if (self) {
            if (outcome.kind !== 'revoked') throw new RateLimitStorageError(true);
          } else {
            if (outcome.kind === 'notFound') throw new ApplicationError('SESSION_NOT_FOUND');
            await readCurrent(session, locked.user, true); // Deadline/eligibility failure rolls back all target writes.
          }
          return { clearCookie };
        }
        // One fenced snapshot/cutoff: count first, then read the complete checked membership without a limit/slice.
        const filter = {
          userId: locked.user._id,
          revokedAt: null,
          idleExpiresAt: { $gt: current.now },
        };
        const count = await collection().countDocuments(filter, { session, maxTimeMS: 5000 });
        if (count > options.maxActiveSessions || count < 1) throw unavailable();
        const members = await collection()
          .find(filter, { session, projection: { _id: 1 }, maxTimeMS: 5000 })
          .sort({ _id: 1 })
          .toArray();
        if (
          members.length !== count ||
          members.some((row) => !(row._id instanceof Types.ObjectId)) ||
          !members.some((row) => row._id.toHexString() === claims.sid)
        )
          throw unavailable();
        for (const row of members) {
          if (!(row._id instanceof Types.ObjectId)) throw unavailable();
          if (row._id.toHexString() === claims.sid) continue;
          const result = await revokeSessionInTransaction({
            connection: options.connection,
            session,
            userId: locked.user._id,
            sessionId: row._id,
            reason: 'revokeOthers',
            observedAt: new Date(lastObserved),
            observeTime: observe,
            environment: options.environment,
            testClock: testClock ? () => observe(testClock()) : undefined,
          });
          if (result.kind === 'notFound') throw unavailable();
        }
        await readCurrent(session, locked.user, true);
        return { clearCookie: false };
      });
    } catch (error: unknown) {
      if (error instanceof ApplicationError) throw error;
      throw unavailable();
    }
  }
  return {
    ready,
    revoke(input: { accessToken: unknown; targetId: unknown; readSelfCookie?: () => unknown }) {
      const parsed = sessionTargetIdSchema.safeParse(input.targetId);
      if (!parsed.success) throw new ApplicationError('VALIDATION_ERROR');
      return run(input.accessToken, parsed.data, input.readSelfCookie);
    },
    revokeOthers(accessToken: unknown) {
      return run(accessToken, undefined);
    },
  };
}
