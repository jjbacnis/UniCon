/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Reads consistent Session snapshots and performs name-only guarded mutations with shared current authorization.
 */
import { Types, type ClientSession, type Connection } from 'mongoose';
import { z } from 'zod';
import type { createAccessTokens, AccessClaims } from '../auth/access-token';
import type { createTransactionCoordinator } from '../../shared/database/transaction-coordinator';
import { lockUserForSessionMutation, type SessionUserFacts } from '../users/users.session-fence';
import { RateLimitStorageError } from '../../shared/rate-limit/mongo-rate-limit.store';
import { sessionTargetIdSchema } from './session-commands.service';
import { ApplicationError } from '../../shared/errors';
import { sessionAccountProjection, validateSessionAccount } from '../users/users.auth-facts';
import {
  sessionAuthProjection,
  parseSessionAuthorization,
  requireSessionAccountScope,
} from './sessions.auth-facts';
import { sessionRecordSchema, verifySessionIndexes } from './sessions.model';
import { canManageOtherSessions } from './sessions.policy';
import { toSessionDTO, type SessionDTO, type SessionListDTO } from './sessions.dto';
const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
const managementProjection = Object.freeze({
  ...sessionAuthProjection,
  name: 1,
  browser: 1,
  os: 1,
});
const managementSchema = z.strictObject({
  _id: sessionRecordSchema.shape._id,
  userId: sessionRecordSchema.shape.userId,
  scope: sessionRecordSchema.shape.scope,
  credentialVersion: sessionRecordSchema.shape.credentialVersion,
  createdAt: sessionRecordSchema.shape.createdAt,
  lastActiveAt: sessionRecordSchema.shape.lastActiveAt,
  idleExpiresAt: sessionRecordSchema.shape.idleExpiresAt,
  onboardingExpiresAt: sessionRecordSchema.shape.onboardingExpiresAt,
  managementAllowedAt: sessionRecordSchema.shape.managementAllowedAt,
  revokedAt: sessionRecordSchema.shape.revokedAt,
  name: sessionRecordSchema.shape.name,
  browser: sessionRecordSchema.shape.browser,
  os: sessionRecordSchema.shape.os,
});
export function createSessionManagement(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  tokens: Pick<ReturnType<typeof createAccessTokens>, 'verify' | 'assertTime'>;
  transactions: ReturnType<typeof createTransactionCoordinator>;
  maxActiveSessions: number;
  testClock?: () => Date;
}) {
  if (
    (options.testClock && options.environment !== 'test') ||
    !Number.isSafeInteger(options.maxActiveSessions) ||
    options.maxActiveSessions < 1
  )
    throw new ApplicationError('INTERNAL_ERROR');
  const collection = () => {
    if (!options.connection.db || options.connection.readyState !== 1) throw unavailable();
    return options.connection.db.collection('sessions');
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
  async function readCurrent(session: ClientSession, claims: AccessClaims) {
    const sampled = options.testClock?.();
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
    return parseSessionAuthorization(rows[0], claims);
  }
  function parseMember(row: unknown, claims: AccessClaims, now: Date) {
    const parsed = managementSchema.safeParse(row);
    if (!parsed.success) throw unavailable();
    const { name, browser, os, ...facts } = parsed.data;
    const authorization = parseSessionAuthorization(
      { ...facts, observedAt: now },
      {
        sub: claims.sub,
        sid: facts._id.toHexString(),
        purpose: facts.scope,
        credentialVersion: facts.credentialVersion,
      },
    );
    return { row: { ...facts, name, browser, os }, authorization };
  }
  async function list(accessToken: unknown): Promise<SessionListDTO> {
    const claims = options.tokens.verify(accessToken);
    try {
      await ready();
      return await options.transactions.withTransaction(async (session) => {
        // First collection read establishes the snapshot; every subsequent decision uses this cutoff.
        const current = await readCurrent(session, claims);
        const userId = new Types.ObjectId(claims.sub);
        const database = options.connection.db;
        if (!database) throw unavailable();
        const user = await database
          .collection('users')
          .findOne(
            { _id: userId },
            { session, projection: sessionAccountProjection, maxTimeMS: 5000 },
          );
        const account = validateSessionAccount(user, userId, current.now);
        requireSessionAccountScope(current.session, account);
        options.tokens.assertTime(claims, current.now);
        const filter = { userId, revokedAt: null, idleExpiresAt: { $gt: current.now } };
        const count = await collection().countDocuments(filter, { session, maxTimeMS: 5000 });
        if (count < 1 || count > options.maxActiveSessions) throw unavailable();
        const rows = await collection()
          .find(filter, {
            session,
            projection: managementProjection,
            maxTimeMS: 5000,
          })
          .sort({ createdAt: -1, _id: -1 })
          .toArray();
        if (rows.length !== count) throw unavailable();
        const members = rows.map((row) => parseMember(row, claims, current.now));
        if (!members.some((member) => member.row._id.toHexString() === claims.sid))
          throw unavailable();
        return {
          limit: options.maxActiveSessions,
          activeCount: members.length,
          currentSessionId: claims.sid,
          managementAllowedAt: current.session.managementAllowedAt.toISOString(),
          canManageOtherSessions: canManageOtherSessions(current.session, current.now),
          sessions: members.map((member) => toSessionDTO(member.row)),
        };
      });
    } catch (error: unknown) {
      if (error instanceof ApplicationError) throw error;
      throw unavailable();
    }
  }
  function authorize(
    current: ReturnType<typeof parseSessionAuthorization>,
    user: SessionUserFacts,
    claims: AccessClaims,
    management: boolean,
  ) {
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
  }
  async function rename(input: {
    accessToken: unknown;
    targetId: unknown;
    name: unknown;
  }): Promise<SessionDTO> {
    const id = sessionTargetIdSchema.safeParse(input.targetId);
    const name = sessionRecordSchema.shape.name.safeParse(input.name);
    if (!id.success || !name.success) throw new ApplicationError('VALIDATION_ERROR');
    const claims = options.tokens.verify(input.accessToken);
    const other = id.data !== claims.sid;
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
    const timeExpression = () =>
      options.testClock ? { $literal: observe(options.testClock()) } : '$$NOW';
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
        const current = await readCurrent(session, claims);
        observe(current.now);
        authorize(current, locked.user, claims, other);
        // Caller authority and management permission always precede owner-constrained target resolution.
        const rows = await collection()
          .aggregate(
            [
              { $match: { _id: new Types.ObjectId(id.data), userId: locked.user._id } },
              { $project: managementProjection },
              { $set: { observedAt: timeExpression() } },
            ],
            { session, maxTimeMS: 5000 },
          )
          .toArray();
        if (!rows[0]) throw new ApplicationError('SESSION_NOT_FOUND');
        const { observedAt, ...facts } = rows[0];
        if (!(observedAt instanceof Date)) throw unavailable();
        observe(observedAt);
        let target: ReturnType<typeof parseMember>;
        try {
          target = parseMember(facts, claims, observedAt);
        } catch (error: unknown) {
          if (
            error instanceof ApplicationError &&
            ['SESSION_REVOKED', 'SESSION_EXPIRED'].includes(error.errorCode)
          )
            throw new ApplicationError('SESSION_NOT_FOUND');
          throw error;
        }
        const at = timeExpression();
        const updated = await collection().findOneAndUpdate(
          {
            _id: target.row._id,
            userId: locked.user._id,
            scope: target.row.scope,
            credentialVersion: target.row.credentialVersion,
            revokedAt: null,
            $expr: {
              $and: [
                { $gte: [at, observedAt] },
                { $gt: ['$idleExpiresAt', at] },
                ...(target.row.scope === 'onboarding'
                  ? [{ $gt: ['$onboardingExpiresAt', at] }]
                  : []),
              ],
            },
          },
          [{ $set: { name: { $literal: name.data } } }],
          {
            session,
            returnDocument: 'after',
            projection: { ...managementProjection, observedAt: at },
            maxTimeMS: 5000,
          },
        );
        // findOneAndUpdate returns the matched row even for an identical name; no modifiedCount assumption.
        if (!updated) throw new RateLimitStorageError(true);
        if (!(updated.observedAt instanceof Date)) throw unavailable();
        observe(updated.observedAt);
        const { observedAt: mutationTime, ...changed } = updated;
        const result = toSessionDTO(parseMember(changed, claims, mutationTime).row);
        const final = await readCurrent(session, claims);
        observe(final.now);
        authorize(final, locked.user, claims, other);
        return result;
      });
    } catch (error: unknown) {
      if (error instanceof ApplicationError) throw error;
      throw unavailable();
    }
  }
  return { ready, list, rename };
}
