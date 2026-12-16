/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Elevates only the current restricted Session with atomic profile completion and existing commit-gated issuance.
 */
import { Types, type ClientSession, type Connection } from 'mongoose';
import type { AuthenticationSettings } from '../../config/authentication';
import { ApplicationError, type ErrorCode } from '../../shared/errors';
import { canonicalIp } from '../../shared/rate-limit/rate-limit.keys';
import type { createRateLimitService } from '../../shared/rate-limit/rate-limit.service';
import { createAuthenticationRateLimitPolicies } from '../../shared/rate-limit/rate-limit.policies';
import { RateLimitStorageError } from '../../shared/rate-limit/mongo-rate-limit.store';
import { lockUserForSessionMutation } from '../users/users.session-fence';
import type { createOnboardingProfile } from '../users/users.onboarding';
import {
  completeOnboardingBodySchema,
  firstCompletionBodySchema,
} from '../users/users.profile.validation';
import { validateSessionAccount } from '../users/users.auth-facts';
import { createAccessTokens } from '../auth/access-token';
import {
  authenticateRefresh,
  deploymentAudience,
  parseRefreshCredential,
  verificationKey,
} from './refresh-credential';
import { classifyRefresh } from './refresh.policy';
import { refreshProjection } from './refresh.service';
import { sessionRecordSchema, verifySessionIndexes } from './sessions.model';
import { createSessionAuthorization, parseSessionAuthorization } from './sessions.auth-facts';
import { resolveSessionRules } from './sessions.policy';
import { createCredentialCommit } from './credential-commit';
import { issueCommittedAccess } from './access-issuance';
type Outcome = { kind: 'rejected'; code: ErrorCode } | { kind: 'elevated'; epoch: number };
export function createOnboardingCompletion(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  settings: Pick<AuthenticationSettings, 'refreshKeys' | 'access' | 'policies'>;
  jwtSecret: string;
  rateLimits: ReturnType<typeof createRateLimitService>;
  profile: Pick<ReturnType<typeof createOnboardingProfile>, 'read' | 'completeFirst'>;
  testClock?: () => Date;
  testMonotonicClock?: () => number;
  maxIssuanceDelayMs?: number;
}) {
  if (options.testClock && options.environment !== 'test')
    throw new ApplicationError('INTERNAL_ERROR');
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const policies = options.settings.policies;
  const limits = createAuthenticationRateLimitPolicies(policies);
  const audience = deploymentAudience(options.environment, options.settings.access.audience);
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
  const authorization = createSessionAuthorization({
    connection: options.connection,
    environment: options.environment,
    activityUpdateSeconds: policies.sessions.activityUpdateSeconds,
    testClock: options.testClock,
  });
  const collection = () => {
    if (!options.connection.db || options.connection.readyState !== 1) throw unavailable();
    return options.connection.db.collection('sessions', { promoteBuffers: true });
  };
  let readiness: Promise<void> | undefined;
  const ready = async () => {
    if (!readiness)
      readiness = Promise.all([
        verifySessionIndexes(options.connection),
        options.rateLimits.ready(),
      ])
        .then(() => undefined)
        .catch(() => {
          readiness = undefined;
          throw unavailable();
        });
    await readiness;
  };
  return {
    ready,
    async complete(input: unknown, accessToken: unknown, rawRefresh: unknown, trustedIp: unknown) {
      try {
        const parsed = completeOnboardingBodySchema.safeParse(input);
        if (!parsed.success) throw new ApplicationError('VALIDATION_ERROR');
        const claims = tokens.verify(accessToken);
        if (claims.purpose !== 'onboarding') throw new ApplicationError('ACCESS_TOKEN_INVALID');
        const refresh = parseRefreshCredential(rawRefresh);
        const ip = await options.rateLimits.reserve([
          { policy: limits.refreshIp, subject: { kind: 'ip', value: canonicalIp(trustedIp) } },
        ]);
        if (!ip.allowed)
          throw new ApplicationError('RATE_LIMIT_EXCEEDED', {
            retryAfterSeconds: ip.retryAfterSeconds,
          });
        const credential = authenticateRefresh(
          refresh,
          options.settings.refreshKeys,
          audience,
          ip.reservedAt,
        );
        if (credential.sessionId !== claims.sid || credential.epoch !== claims.credentialVersion)
          throw new ApplicationError('REFRESH_TOKEN_INVALID');
        await ready();
        const target = {
          _id: new Types.ObjectId(claims.sid),
          userId: new Types.ObjectId(claims.sub),
        };
        // Establish owner binding before any target-driven reservation/fence, then recheck in every attempt.
        if (!(await collection().findOne(target, { projection: { _id: 1 }, maxTimeMS: 5000 })))
          throw new ApplicationError('ACCESS_TOKEN_INVALID');
        let lastObserved = ip.reservedAt.getTime();
        const observe = (now: Date) => {
          if (
            !(now instanceof Date) ||
            !Number.isFinite(now.getTime()) ||
            now.getTime() < lastObserved
          )
            throw unavailable();
          lastObserved = now.getTime();
          return now;
        };
        const load = async (session: ClientSession) => {
          const sampled = options.testClock ? observe(options.testClock()) : undefined;
          const rows = await collection()
            .aggregate(
              [
                { $match: target },
                { $project: refreshProjection },
                { $set: { observedAt: sampled ? { $literal: sampled } : '$$NOW' } },
              ],
              { session, maxTimeMS: 5000 },
            )
            .toArray();
          if (!rows[0]) throw new ApplicationError('ACCESS_TOKEN_INVALID');
          const { observedAt, ...source } = rows[0];
          const row = sessionRecordSchema.safeParse(source);
          if (!row.success || !(observedAt instanceof Date)) throw unavailable();
          return { row: row.data, now: observe(observedAt) };
        };
        const result = await gate.run<Outcome>(async (session, prepare) => {
          if (
            !(await collection().findOne(target, {
              session,
              projection: { _id: 1 },
              maxTimeMS: 5000,
            }))
          )
            return { value: { kind: 'rejected', code: 'ACCESS_TOKEN_INVALID' } };
          const admittedAt = await options.rateLimits.reserveInTransaction(session, [
            { policy: limits.refreshSession, subject: { kind: 'session', value: claims.sid } },
          ]);
          observe(admittedAt);
          const locked = await lockUserForSessionMutation({
            connection: options.connection,
            session,
            userId: target.userId,
            environment: options.environment,
            testTime: options.testClock ? observe(options.testClock()) : undefined,
          });
          observe(locked.observedAt);
          const { row, now } = await load(session);
          try {
            // Shared current-facts validation, with an explicit narrow Session projection and no activity touch.
            parseSessionAuthorization(
              {
                _id: row._id,
                userId: row.userId,
                scope: row.scope,
                credentialVersion: row.credentialVersion,
                createdAt: row.createdAt,
                lastActiveAt: row.lastActiveAt,
                idleExpiresAt: row.idleExpiresAt,
                onboardingExpiresAt: row.onboardingExpiresAt,
                managementAllowedAt: row.managementAllowedAt,
                revokedAt: row.revokedAt,
                observedAt: now,
              },
              claims,
            );
            // Validate strict fenced identity facts before ordinary account policy can classify
            // malformed active/unknown facts as a business denial. Preserve deleted-account 401.
            if (locked.user.status !== 'deleted')
              resolveSessionRules(locked.user, now, false, policies.sessions);
            validateSessionAccount(
              {
                _id: locked.user._id,
                email: locked.user.email,
                status: locked.user.status,
                admin: locked.user.admin,
                onboardingCompletedAt: locked.user.onboardingCompletedAt,
              },
              target.userId,
              now,
            );
            tokens.assertTime(claims, now);
            verificationKey(options.settings.refreshKeys, credential.keyId, now);
          } catch (error: unknown) {
            if (
              error instanceof ApplicationError &&
              [
                'ACCESS_TOKEN_INVALID',
                'ACCESS_TOKEN_EXPIRED',
                'ACCOUNT_UNAVAILABLE',
                'ACCOUNT_INACTIVE',
                'SESSION_EXPIRED',
                'SESSION_REVOKED',
                'REFRESH_TOKEN_INVALID',
              ].includes(error.errorCode)
            )
              return { value: { kind: 'rejected', code: error.errorCode } };
            throw error;
          }
          const classification = classifyRefresh(
            row,
            credential,
            now,
            policies.sessions.refreshGraceSeconds * 1000,
          );
          if (classification !== 'current')
            return {
              value: {
                kind: 'rejected',
                code: classification === 'conflict' ? 'REFRESH_CONFLICT' : 'REFRESH_TOKEN_INVALID',
              },
            };
          if (
            row.credentialVersion >= 0xffffffff ||
            row.mutationVersion >= Number.MAX_SAFE_INTEGER - 1
          )
            throw unavailable();
          const profile = await options.profile.read(session, target.userId, now);
          const first =
            profile.onboardingCompletedAt === null
              ? firstCompletionBodySchema.safeParse(parsed.data)
              : undefined;
          if (first && !first.success)
            return { value: { kind: 'rejected', code: 'VALIDATION_ERROR' } };
          const completedAt = first?.success
            ? await options.profile.completeFirst(session, profile, first.data, now)
            : now;
          observe(completedAt);
          const pending = prepare(claims.sid, row.credentialVersion + 1, 0);
          const sampled = options.testClock ? observe(options.testClock()) : undefined;
          const at = sampled ? { $literal: sampled } : '$$NOW';
          const verifier = verificationKey(options.settings.refreshKeys, credential.keyId, now);
          const verifierCutoff =
            verifier.id !== options.settings.refreshKeys.activeKeyId && !verifier.staged
              ? new Date(Date.parse(verifier.lastSignedAt ?? '') + 35 * 86400000)
              : undefined;
          const updated = await collection().findOneAndUpdate(
            {
              ...target,
              scope: 'onboarding',
              credentialVersion: claims.credentialVersion,
              currentGeneration: row.currentGeneration,
              currentTokenDigest: credential.digest,
              currentRefreshKeyId: credential.keyId,
              mutationVersion: row.mutationVersion,
              revokedAt: null,
              $expr: {
                $and: [
                  { $gte: [at, completedAt] },
                  { $gt: ['$idleExpiresAt', at] },
                  { $gt: ['$onboardingExpiresAt', at] },
                  { $gt: [new Date(claims.exp * 1000), at] },
                  { $lte: [new Date(claims.iat * 1000), at] },
                  ...(verifierCutoff ? [{ $lte: [at, verifierCutoff] }] : []),
                ],
              },
            },
            [
              {
                $set: {
                  scope: 'full',
                  credentialVersion: pending.epoch,
                  currentGeneration: 0,
                  currentTokenDigest: { $literal: pending.digest },
                  currentRefreshKeyId: pending.keyId,
                  recentConsumptions: [],
                  mutationVersion: { $add: ['$mutationVersion', 1] },
                  idleExpiresAt: {
                    $dateAdd: {
                      startDate: at,
                      unit: 'second',
                      amount: policies.sessions.fullIdleSeconds,
                    },
                  },
                },
              },
            ],
            { session, returnDocument: 'after', maxTimeMS: 5000 },
          );
          // Nothing after a profile write may become a committed rejection/partial completion.
          if (!updated) throw new RateLimitStorageError(true);
          const validated = sessionRecordSchema.safeParse(updated);
          if (!validated.success) throw unavailable();
          return { value: { kind: 'elevated', epoch: pending.epoch }, pending };
        });
        if (result.value.kind === 'rejected') throw new ApplicationError(result.value.code);
        if (!result.refreshToken) throw unavailable();
        const access = await issueCommittedAccess(
          { authorization, tokens },
          {
            sub: claims.sub,
            sid: claims.sid,
            purpose: 'full',
            credentialVersion: result.value.epoch,
          },
          result.assertIssuanceBound,
        );
        return { ...access, refreshToken: result.refreshToken };
      } catch (error: unknown) {
        if (error instanceof ApplicationError) throw error;
        throw unavailable();
      }
    },
  };
}
