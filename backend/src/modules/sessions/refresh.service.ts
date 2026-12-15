/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Rotates one committed successor, preserves all live grace evidence and contains proven reuse atomically.
 */
import { Types, type Connection, type ClientSession } from 'mongoose';
import type { AuthenticationSettings } from '../../config/authentication';
import type { createRateLimitService } from '../../shared/rate-limit/rate-limit.service';
import { createAuthenticationRateLimitPolicies } from '../../shared/rate-limit/rate-limit.policies';
import { RateLimitStorageError } from '../../shared/rate-limit/mongo-rate-limit.store';
import { ApplicationError, type ErrorCode } from '../../shared/errors';
import { createSecurityEventWriter } from '../../shared/email/security-events';
import { lockUserForSessionMutation } from '../users/users.session-fence';
import { resolveSessionRules } from './sessions.policy';
import { sessionRecordSchema, verifySessionIndexes, type SessionRecord } from './sessions.model';
import {
  authenticateRefresh,
  deploymentAudience,
  parseRefreshCredential,
  verificationKey,
} from './refresh-credential';
import { classifyRefresh, liveConsumptions } from './refresh.policy';
import { createCredentialCommit } from './credential-commit';
import { revokeCompromisedSession } from './session-revocation';
import { createAccessTokens } from '../auth/access-token';
import { applicableSessionDeadline, createSessionAuthorization } from './sessions.auth-facts';
export const refreshProjection = Object.freeze({
  _id: 1,
  userId: 1,
  scope: 1,
  name: 1,
  browser: 1,
  os: 1,
  createdAt: 1,
  lastActiveAt: 1,
  lastRefreshedAt: 1,
  lastRotatedAt: 1,
  idleExpiresAt: 1,
  onboardingExpiresAt: 1,
  managementAllowedAt: 1,
  revokedAt: 1,
  revocationReason: 1,
  credentialVersion: 1,
  currentGeneration: 1,
  currentTokenDigest: 1,
  currentRefreshKeyId: 1,
  recentConsumptions: 1,
  mutationVersion: 1,
});
type RefreshOutcome =
  | { kind: 'rotated'; id: string; userId: string; scope: 'onboarding' | 'full'; epoch: number }
  | { kind: 'rejected'; code: ErrorCode; retryAfterSeconds?: number; securityEventId?: string };
export function createRefreshService(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  settings: AuthenticationSettings;
  jwtSecret: string;
  rateLimits: ReturnType<typeof createRateLimitService>;
  sendSecurityEvent: (id: string) => Promise<unknown>;
  maxIssuanceDelayMs?: number;
  testClock?: () => Date;
  testMonotonicClock?: () => number;
}) {
  if (options.testClock && options.environment !== 'test')
    throw new ApplicationError('INTERNAL_ERROR');
  const audience = deploymentAudience(options.environment, options.settings.access.audience);
  const policies = options.settings.policies,
    graceMs = policies.sessions.refreshGraceSeconds * 1000;
  const limits = createAuthenticationRateLimitPolicies(policies);
  const events = createSecurityEventWriter({
    connection: options.connection,
    retentionDays: policies.operationalRetentionDays,
  });
  const gate = createCredentialCommit({
    connection: options.connection,
    environment: options.environment,
    keys: options.settings.refreshKeys,
    audience,
    transactions: options.rateLimits,
    maxIssuanceDelayMs: options.maxIssuanceDelayMs,
    testMonotonicClock: options.testMonotonicClock,
  });
  const tokens = createAccessTokens({
    secret: options.jwtSecret,
    issuer: options.settings.access.issuer,
    audience: options.settings.access.audience,
    lifetimeSeconds: policies.sessions.accessTokenSeconds,
  });
  const auth = createSessionAuthorization({
    connection: options.connection,
    environment: options.environment,
    activityUpdateSeconds: policies.sessions.activityUpdateSeconds,
    testClock: options.testClock,
  });
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const collection = () => {
    if (!options.connection.db || options.connection.readyState !== 1) throw unavailable();
    return options.connection.db.collection('sessions', { promoteBuffers: true });
  };
  let readiness: Promise<void> | undefined;
  const ready = async () => {
    if (!readiness)
      readiness = Promise.all([
        verifySessionIndexes(options.connection),
        events.ready(),
        options.rateLimits.ready(),
      ])
        .then(() => undefined)
        .catch(() => {
          readiness = undefined;
          throw unavailable();
        });
    await readiness;
  };
  async function load(
    sessionId: string,
    session?: ClientSession,
  ): Promise<{ row: SessionRecord; now: Date } | undefined> {
    const sampled = options.testClock?.();
    const rows = await collection()
      .aggregate(
        [
          { $match: { _id: new Types.ObjectId(sessionId) } },
          { $project: refreshProjection },
          { $set: { observedAt: sampled ? { $literal: sampled } : '$$NOW' } },
        ],
        { session, maxTimeMS: 5000 },
      )
      .toArray();
    if (!rows[0]) return undefined;
    const { observedAt, ...fields } = rows[0];
    const parsed = sessionRecordSchema.safeParse(fields);
    if (!parsed.success || !(observedAt instanceof Date) || !Number.isFinite(observedAt.getTime()))
      throw unavailable();
    return { row: parsed.data, now: observedAt };
  }
  return {
    ready,
    async refresh(raw: unknown, clientIp: string) {
      const parsed = parseRefreshCredential(raw); // Cheap syntax rejection before rate/MAC/target lookup.
      const ip = await options.rateLimits.reserve([
        { policy: limits.refreshIp, subject: { kind: 'ip', value: clientIp } },
      ]);
      if (!ip.allowed)
        throw new ApplicationError('RATE_LIMIT_EXCEEDED', {
          retryAfterSeconds: ip.retryAfterSeconds,
        });
      const credential = authenticateRefresh(
        parsed,
        options.settings.refreshKeys,
        audience,
        ip.reservedAt,
      );
      await ready();
      const located = await load(credential.sessionId);
      if (!located) throw new ApplicationError('REFRESH_TOKEN_INVALID');
      const result = await gate.run<RefreshOutcome>(async (session, prepare) => {
        const admittedAt = await options.rateLimits.reserveInTransaction(session, [
          {
            policy: limits.refreshSession,
            subject: { kind: 'session', value: credential.sessionId },
          },
        ]);
        const locked = await lockUserForSessionMutation({
          connection: options.connection,
          session,
          userId: located.row.userId,
          environment: options.environment,
          testTime: options.testClock?.(),
        });
        const current = await load(credential.sessionId, session);
        if (!current) return { value: { kind: 'rejected', code: 'REFRESH_TOKEN_INVALID' } };
        const { row, now } = current;
        if (
          !row.userId.equals(locked.user._id) ||
          now < admittedAt ||
          now < locked.observedAt ||
          now < ip.reservedAt
        )
          throw unavailable();
        try {
          verificationKey(options.settings.refreshKeys, credential.keyId, now);
          resolveSessionRules(locked.user, now, false, policies.sessions); // Validate facts without elevating scope.
        } catch (error: unknown) {
          if (
            error instanceof ApplicationError &&
            (error.errorCode === 'REFRESH_TOKEN_INVALID' || error.errorCode === 'ACCOUNT_INACTIVE')
          )
            return { value: { kind: 'rejected', code: error.errorCode } };
          throw error; // Integrity/time/storage failures must still roll back the inner bundle.
        }
        if (row.revokedAt) return { value: { kind: 'rejected', code: 'SESSION_REVOKED' } };
        if (
          row.idleExpiresAt <= now ||
          (row.scope === 'onboarding' && row.onboardingExpiresAt && row.onboardingExpiresAt <= now)
        )
          return { value: { kind: 'rejected', code: 'SESSION_EXPIRED' } };
        if (row.scope === 'full' && locked.user.onboardingCompletedAt === null)
          return { value: { kind: 'rejected', code: 'ONBOARDING_REQUIRED' } };
        if (row.mutationVersion >= Number.MAX_SAFE_INTEGER - 1) throw unavailable();
        const classification = classifyRefresh(row, credential, now, graceMs);
        if (classification === 'invalid')
          return { value: { kind: 'rejected', code: 'REFRESH_TOKEN_INVALID' } };
        if (classification === 'conflict')
          return { value: { kind: 'rejected', code: 'REFRESH_CONFLICT' } };
        if (classification === 'reuse') {
          const revokedAt = await revokeCompromisedSession({
            connection: options.connection,
            session,
            row,
            observedAt: now,
            environment: options.environment,
            testClock: options.testClock,
          });
          const eventId = await events.record(session, {
            userId: row.userId.toHexString(),
            sessionId: row._id.toHexString(),
            to: typeof locked.user.email === 'string' ? locked.user.email : '',
            kind: 'sessionCompromise',
            occurredAt: revokedAt,
            browser: row.browser,
            os: row.os,
          });
          return {
            value: { kind: 'rejected', code: 'REFRESH_TOKEN_INVALID', securityEventId: eventId },
          };
        }
        if (
          row.currentGeneration >= 0xffffffff ||
          row.mutationVersion >= Number.MAX_SAFE_INTEGER - 1
        )
          return { value: { kind: 'rejected', code: 'REFRESH_TOKEN_INVALID' } };
        const live = liveConsumptions(row, now, graceMs);
        if (live.length >= policies.sessions.graceRingCapacity) {
          const available = Math.min(
            ...live.map((entry) => entry.consumedAt.getTime() + graceMs + 1),
          );
          return {
            value: {
              kind: 'rejected',
              code: 'RATE_LIMIT_EXCEEDED',
              retryAfterSeconds: Math.max(1, Math.ceil((available - now.getTime()) / 1000)),
            },
          };
        }
        const pending = prepare(
          credential.sessionId,
          row.credentialVersion,
          row.currentGeneration + 1,
        );
        const sampled = options.testClock?.(),
          at = sampled ? { $literal: sampled } : '$$NOW';
        const updated = await collection().findOneAndUpdate(
          {
            _id: row._id,
            userId: row.userId,
            scope: row.scope,
            credentialVersion: row.credentialVersion,
            currentGeneration: row.currentGeneration,
            currentTokenDigest: row.currentTokenDigest,
            currentRefreshKeyId: row.currentRefreshKeyId,
            mutationVersion: row.mutationVersion,
            revokedAt: null,
            $expr: {
              $and: [
                { $gte: [at, now] },
                { $gt: ['$idleExpiresAt', at] },
                ...(row.scope === 'onboarding' ? [{ $gt: ['$onboardingExpiresAt', at] }] : []),
              ],
            },
          },
          [
            {
              $set: {
                currentGeneration: pending.generation,
                currentTokenDigest: { $literal: pending.digest },
                currentRefreshKeyId: pending.keyId,
                lastRotatedAt: at,
                lastRefreshedAt: at,
                mutationVersion: { $add: ['$mutationVersion', 1] },
                idleExpiresAt:
                  row.scope === 'full'
                    ? {
                        $dateAdd: {
                          startDate: at,
                          unit: 'second',
                          amount: policies.sessions.fullIdleSeconds,
                        },
                      }
                    : '$idleExpiresAt',
                recentConsumptions: {
                  $concatArrays: [
                    {
                      $filter: {
                        input: '$recentConsumptions',
                        as: 'entry',
                        cond: {
                          $gte: [
                            {
                              $dateAdd: {
                                startDate: '$$entry.consumedAt',
                                unit: 'millisecond',
                                amount: graceMs,
                              },
                            },
                            at,
                          ],
                        },
                      },
                    },
                    [
                      {
                        generation: row.currentGeneration,
                        tokenDigest: { $literal: row.currentTokenDigest },
                        consumedAt: at,
                      },
                    ],
                  ],
                },
              },
            },
          ],
          { session, returnDocument: 'after', maxTimeMS: 5000 },
        );
        if (!updated) throw new RateLimitStorageError(true);
        return {
          value: {
            kind: 'rotated',
            id: credential.sessionId,
            userId: row.userId.toHexString(),
            scope: row.scope,
            epoch: row.credentialVersion,
          },
          pending,
        };
      });
      if (result.value.kind === 'rejected') {
        if (result.value.securityEventId) {
          try {
            await options.sendSecurityEvent(result.value.securityEventId);
          } catch {
            /* Committed revocation is authoritative. */
          }
        }
        throw new ApplicationError(result.value.code, {
          retryAfterSeconds: result.value.retryAfterSeconds,
        });
      }
      if (!result.refreshToken) throw unavailable();
      const authorizationStartedAt = result.assertIssuanceBound();
      const state = await auth.load({
        sub: result.value.userId,
        sid: result.value.id,
        purpose: result.value.scope,
        credentialVersion: result.value.epoch,
      });
      const deadline = applicableSessionDeadline(state.session);
      const beforeSigningAgeMs = Math.ceil(result.assertIssuanceBound() - authorizationStartedAt);
      if (state.now.getTime() + beforeSigningAgeMs >= deadline.getTime())
        throw new ApplicationError('SESSION_EXPIRED');
      const access = tokens.issue({
        userId: state.actor.id,
        sessionId: state.session.id,
        purpose: state.session.scope,
        credentialVersion: state.session.credentialVersion,
        now: state.now,
        deadline,
      });
      // Charge the entire read/sign interval, including time before MongoDB sampled $$NOW.
      // Keep the actual DB sample for JWT iat: advancing it could manufacture a future iat.
      const authorizationAgeMs = Math.ceil(result.assertIssuanceBound() - authorizationStartedAt);
      const expiresIn = access.expiresIn - Math.ceil(authorizationAgeMs / 1000);
      if (state.now.getTime() + authorizationAgeMs >= deadline.getTime() || expiresIn < 1)
        throw new ApplicationError('SESSION_EXPIRED');
      return {
        ...access,
        expiresIn,
        sessionId: state.session.id,
        refreshToken: result.refreshToken,
        idleExpiresAt: state.session.idleExpiresAt,
      };
    },
  };
}
