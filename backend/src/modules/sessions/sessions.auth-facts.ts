/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Reads narrow current authorization facts and conditionally touches activity without renewing credentials.
 */
import { Types, type Connection } from 'mongoose';
import { z } from 'zod';
import type { AccessClaims } from '../auth/access-token';
import { loadSessionAccount } from '../users/users.auth-facts';
import { ApplicationError } from '../../shared/errors';
import type { CurrentActor } from '../../shared/authorization';
import { sessionsCollectionName, verifySessionIndexes } from './sessions.model';
export const sessionAuthProjection = Object.freeze({
  _id: 1,
  userId: 1,
  scope: 1,
  credentialVersion: 1,
  createdAt: 1,
  lastActiveAt: 1,
  idleExpiresAt: 1,
  onboardingExpiresAt: 1,
  managementAllowedAt: 1,
  revokedAt: 1,
});
const authSchema = z.strictObject({
  _id: z.instanceof(Types.ObjectId),
  userId: z.instanceof(Types.ObjectId),
  scope: z.enum(['onboarding', 'full']),
  credentialVersion: z.number().int().min(1).max(0xffffffff),
  createdAt: z.date(),
  lastActiveAt: z.date(),
  idleExpiresAt: z.date(),
  onboardingExpiresAt: z.date().nullable(),
  managementAllowedAt: z.date(),
  revokedAt: z.date().nullable(),
  observedAt: z.date(),
});
export type SessionAccessIdentity = Pick<
  AccessClaims,
  'sub' | 'sid' | 'purpose' | 'credentialVersion'
>;
export interface AuthSession {
  id: string;
  userId: string;
  scope: 'onboarding' | 'full';
  credentialVersion: number;
  observedAt: Date;
  createdAt: Date;
  lastActiveAt: Date;
  idleExpiresAt: Date;
  onboardingExpiresAt: Date | null;
  managementAllowedAt: Date;
  revokedAt: Date | null;
}
export interface SessionAuthorization {
  actor: CurrentActor;
  session: AuthSession;
  now: Date;
}
export function applicableSessionDeadline(session: AuthSession): Date {
  if (session.scope === 'full') return session.idleExpiresAt;
  if (!session.onboardingExpiresAt) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  return new Date(Math.min(session.idleExpiresAt.getTime(), session.onboardingExpiresAt.getTime()));
}
export function parseSessionAuthorization(
  row: unknown,
  claims: SessionAccessIdentity,
): { session: AuthSession; now: Date } {
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const parsed = authSchema.safeParse(row);
  if (!parsed.success) throw unavailable();
  const data = parsed.data,
    now = data.observedAt;
  if (
    data._id.toHexString() !== claims.sid ||
    data.userId.toHexString() !== claims.sub ||
    data.scope !== claims.purpose ||
    data.credentialVersion !== claims.credentialVersion
  )
    throw new ApplicationError('ACCESS_TOKEN_INVALID');
  if (data.revokedAt !== null) throw new ApplicationError('SESSION_REVOKED');
  if (
    data.createdAt.getTime() < 0 ||
    data.createdAt > now ||
    data.lastActiveAt < data.createdAt ||
    data.lastActiveAt > now ||
    data.managementAllowedAt < data.createdAt ||
    data.idleExpiresAt <= data.createdAt ||
    (data.onboardingExpiresAt && data.onboardingExpiresAt <= data.createdAt)
  )
    throw unavailable();
  if (
    data.scope === 'onboarding' &&
    (!data.onboardingExpiresAt || data.idleExpiresAt > data.onboardingExpiresAt)
  )
    throw unavailable();
  if (
    data.idleExpiresAt <= now ||
    (data.scope === 'onboarding' && data.onboardingExpiresAt && data.onboardingExpiresAt <= now)
  )
    throw new ApplicationError('SESSION_EXPIRED');
  return {
    session: {
      observedAt: now,
      id: data._id.toHexString(),
      userId: data.userId.toHexString(),
      scope: data.scope,
      credentialVersion: data.credentialVersion,
      createdAt: data.createdAt,
      lastActiveAt: data.lastActiveAt,
      idleExpiresAt: data.idleExpiresAt,
      onboardingExpiresAt: data.onboardingExpiresAt,
      managementAllowedAt: data.managementAllowedAt,
      revokedAt: data.revokedAt,
    },
    now,
  };
}
export function requireSessionAccountScope(
  session: Pick<AuthSession, 'scope'>,
  account: { onboardingCompletedAt: Date | null },
): void {
  if (session.scope === 'full' && account.onboardingCompletedAt === null)
    throw new ApplicationError('ONBOARDING_REQUIRED');
}
export function createSessionAuthorization(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  activityUpdateSeconds: number;
  testClock?: () => Date;
}) {
  if (
    (options.testClock && options.environment !== 'test') ||
    !Number.isInteger(options.activityUpdateSeconds) ||
    options.activityUpdateSeconds < 300 ||
    options.activityUpdateSeconds > 31 * 86400
  )
    throw new ApplicationError('INTERNAL_ERROR');
  const intervalMs = options.activityUpdateSeconds * 1000;
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const collection = () => {
    if (!options.connection.db || options.connection.readyState !== 1) throw unavailable();
    return options.connection.db.collection(sessionsCollectionName);
  };
  let readiness: Promise<void> | undefined;
  const ready = async () => {
    if (!readiness)
      readiness = verifySessionIndexes(options.connection).catch(() => {
        readiness = undefined;
        throw unavailable();
      });
    await readiness;
  };
  async function readSession(claims: SessionAccessIdentity) {
    const sampledAt = options.testClock?.();
    const rows = await collection()
      .aggregate(
        [
          { $match: { _id: new Types.ObjectId(claims.sid) } },
          { $project: sessionAuthProjection },
          { $set: { observedAt: sampledAt ? { $literal: sampledAt } : '$$NOW' } },
        ],
        { maxTimeMS: 5000 },
      )
      .toArray();
    if (!rows[0]) throw new ApplicationError('SESSION_EXPIRED');
    return parseSessionAuthorization(rows[0], claims);
  }
  const safely = async <T>(work: () => Promise<T>) => {
    try {
      await ready();
      return await work();
    } catch (error: unknown) {
      if (error instanceof ApplicationError) throw error;
      throw unavailable();
    }
  };
  return {
    ready,
    load(claims: SessionAccessIdentity): Promise<SessionAuthorization> {
      return safely(async () => {
        const loaded = await readSession(claims);
        const account = await loadSessionAccount(
          options.connection,
          new Types.ObjectId(claims.sub),
          loaded.now,
        );
        requireSessionAccountScope(loaded.session, account);
        return { ...loaded, actor: account.actor };
      });
    },
    touch(snapshot: SessionAuthorization, claims: SessionAccessIdentity): Promise<boolean> {
      return safely(async () => {
        if (snapshot.session.lastActiveAt.getTime() > snapshot.now.getTime() - intervalMs)
          return false;
        const time = options.testClock?.();
        const now = time ? { $literal: time } : '$$NOW';
        const result = await collection().updateOne(
          {
            _id: new Types.ObjectId(claims.sid),
            userId: new Types.ObjectId(claims.sub),
            scope: claims.purpose,
            credentialVersion: claims.credentialVersion,
            revokedAt: null,
            $expr: {
              $and: [
                { $gt: ['$idleExpiresAt', now] },
                { $lte: ['$createdAt', now] },
                {
                  $lte: [
                    '$lastActiveAt',
                    { $dateSubtract: { startDate: now, unit: 'millisecond', amount: intervalMs } },
                  ],
                },
                ...(claims.purpose === 'onboarding'
                  ? [{ $gt: ['$onboardingExpiresAt', now] }]
                  : []),
              ],
            },
          },
          [{ $set: { lastActiveAt: now } }],
          { maxTimeMS: 5000 },
        );
        if (result.modifiedCount === 1) return true;
        // Distinguish a concurrent winning touch from revoked/expired/changed credentials; bounded narrow recheck only.
        const current = await readSession(claims);
        if (current.session.lastActiveAt.getTime() <= current.now.getTime() - intervalMs)
          throw unavailable();
        return false;
      });
    },
  };
}
