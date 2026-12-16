/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Owns commit-gated Session creation; unsigned losing/ambiguous candidates never leave the coordinator.
 */
import { Types, type ClientSession, type Connection } from 'mongoose';
import { z } from 'zod';
import { createAccessTokens } from '../auth/access-token';
import { createSessionAuthorization, type SessionAccessIdentity } from './sessions.auth-facts';
import { issueCommittedAccess } from './access-issuance';
import type { AuthenticationSettings } from '../../config/authentication';
import type { createRateLimitService } from '../../shared/rate-limit/rate-limit.service';
import { ApplicationError } from '../../shared/errors';
import { lockUserForSessionMutation } from '../users/users.session-fence';
import { sessionCreationSchema, resolveSessionRules, type SessionScope } from './sessions.policy';
import {
  sessionsCollectionName,
  sessionRecordSchema,
  verifySessionIndexes,
  type SessionRecord,
} from './sessions.model';
import { deploymentAudience, prepareInitialRefresh } from './sessions.refresh-state';
import { createCredentialCommit, type SecurityEventIntent } from './credential-commit';
export interface CreatedSessionFacts {
  id: string;
  userId: string;
  scope: SessionScope;
  isNewAccount: boolean;
  createdAt: Date;
  idleExpiresAt: Date;
  managementAllowedAt: Date;
}
export type AuthenticationCreationOutcome =
  | { kind: 'rejected'; code: string; retryAfterSeconds?: number }
  | { kind: 'verified'; sessionId: string; securityEventId?: string };
const authenticationOutcomeSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('rejected'),
    code: z.string().min(1).max(80),
    retryAfterSeconds: z.number().int().positive().optional(),
  }),
  z.strictObject({
    kind: z.literal('verified'),
    sessionId: z.string().regex(/^[a-f0-9]{24}$/),
    securityEventId: z
      .string()
      .regex(/^[a-f0-9]{24}$/)
      .optional(),
  }),
]);
interface CreationContext {
  session: ClientSession;
  create(
    input: unknown,
    provisionNewUser?: (session: ClientSession) => Promise<void>,
  ): Promise<CreatedSessionFacts>;
}
export function createSessionService(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  settings: Pick<AuthenticationSettings, 'refreshKeys' | 'access' | 'policies'>;
  transactions: Pick<ReturnType<typeof createRateLimitService>, 'ready' | 'withTransaction'>;
  authentication?: { jwtSecret: string };
  maxIssuanceDelayMs?: number;
  testClock?: () => Date;
  testMonotonicClock?: () => number;
}) {
  const maxIssuanceDelayMs = options.maxIssuanceDelayMs ?? 30000;
  if ((options.testClock || options.testMonotonicClock) && options.environment !== 'test')
    throw new ApplicationError('INTERNAL_ERROR');
  if (
    !Number.isInteger(maxIssuanceDelayMs) ||
    maxIssuanceDelayMs < 100 ||
    maxIssuanceDelayMs > 60000
  )
    throw new ApplicationError('INTERNAL_ERROR');
  const audience = deploymentAudience(options.environment, options.settings.access.audience);
  const gate = createCredentialCommit({
    connection: options.connection,
    environment: options.environment,
    keys: options.settings.refreshKeys,
    audience,
    transactions: options.transactions,
    maxIssuanceDelayMs,
    testMonotonicClock: options.testMonotonicClock,
  });
  const authenticationIssuer = options.authentication
    ? {
        tokens: createAccessTokens({
          secret: options.authentication.jwtSecret,
          issuer: options.settings.access.issuer,
          audience: options.settings.access.audience,
          lifetimeSeconds: options.settings.policies.sessions.accessTokenSeconds,
        }),
        authorization: createSessionAuthorization({
          connection: options.connection,
          environment: options.environment,
          activityUpdateSeconds: options.settings.policies.sessions.activityUpdateSeconds,
          testClock: options.testClock,
        }),
      }
    : undefined;
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const db = () => {
    if (!options.connection.db || options.connection.readyState !== 1) throw unavailable();
    return options.connection.db;
  };
  let readiness: Promise<void> | undefined;
  const ready = async () => {
    if (!readiness)
      readiness = verifySessionIndexes(options.connection).catch(() => {
        readiness = undefined;
        throw unavailable();
      });
    await readiness;
    await options.transactions.ready();
  };
  async function createCommitted<T>(
    work: (context: CreationContext) => Promise<T>,
    authenticationMode = false,
    intent?: SecurityEventIntent,
  ) {
    await ready();
    const committed = await gate.run(async (session, prepare) => {
      let candidate:
        | {
            facts: CreatedSessionFacts;
            refresh: ReturnType<typeof prepareInitialRefresh>;
            expected: SessionAccessIdentity;
          }
        | undefined;
      let creating = false;
      let accepting = true;
      let value: T;
      try {
        value = await work({
          session,
          async create(input, provisionNewUser) {
            let owned = false;
            try {
              if (!accepting || creating || candidate || !session.inTransaction())
                throw new ApplicationError('INTERNAL_ERROR');
              creating = true;
              owned = true;
              const parsed = sessionCreationSchema.safeParse(input);
              if (!parsed.success) throw new ApplicationError('VALIDATION_ERROR');
              const data = parsed.data,
                userId = new Types.ObjectId(data.userId);
              const existing = await db()
                .collection('users')
                .findOne({ _id: userId }, { session, projection: { _id: 1 }, maxTimeMS: 5000 });
              if (!accepting || !session.inTransaction())
                throw new ApplicationError('INTERNAL_ERROR');
              const isNewAccount = !existing;
              if (existing && provisionNewUser) throw new ApplicationError('INTERNAL_ERROR');
              if (!existing) {
                if (!provisionNewUser) throw new ApplicationError('ACCOUNT_UNAVAILABLE');
                // Under snapshot isolation a formerly absent ID can become visible here only via own writes.
                await provisionNewUser(session);
              }
              if (!accepting || !session.inTransaction())
                throw new ApplicationError('INTERNAL_ERROR');
              const locked = await lockUserForSessionMutation({
                connection: options.connection,
                session,
                userId,
                environment: options.environment,
                testTime: options.testClock?.(),
              });
              const rules = resolveSessionRules(
                locked.user,
                locked.observedAt,
                isNewAccount,
                options.settings.policies.sessions,
              );
              const activeCount = await db()
                .collection<SessionRecord>(sessionsCollectionName)
                .countDocuments(
                  {
                    userId,
                    revokedAt: null,
                    idleExpiresAt: { $gt: locked.observedAt },
                    $or: [
                      { scope: 'full' },
                      { scope: 'onboarding', onboardingExpiresAt: { $gt: locked.observedAt } },
                    ],
                  },
                  { session, maxTimeMS: 5000 },
                );
              if (activeCount >= options.settings.policies.sessions.maxActive)
                throw new ApplicationError('SESSION_LIMIT_REACHED');
              const id = new Types.ObjectId();
              const refresh = prepare(id.toHexString(), 1, 0);
              const row = sessionRecordSchema.safeParse({
                _id: id,
                userId,
                ...rules,
                name: null,
                browser: data.browser,
                os: data.os,
                createdAt: locked.observedAt,
                lastActiveAt: locked.observedAt,
                lastRefreshedAt: null,
                lastRotatedAt: null,
                revokedAt: null,
                revocationReason: null,
                credentialVersion: 1,
                currentGeneration: 0,
                currentTokenDigest: refresh.digest,
                currentRefreshKeyId: refresh.keyId,
                recentConsumptions: [],
                mutationVersion: 1,
              });
              if (!row.success) throw unavailable();
              if (!accepting || !session.inTransaction())
                throw new ApplicationError('INTERNAL_ERROR');
              await db()
                .collection<SessionRecord>(sessionsCollectionName)
                .insertOne(row.data, { session });
              const facts: CreatedSessionFacts = {
                id: id.toHexString(),
                userId: data.userId,
                scope: rules.scope,
                isNewAccount,
                createdAt: new Date(locked.observedAt),
                idleExpiresAt: new Date(rules.idleExpiresAt),
                managementAllowedAt: new Date(rules.managementAllowedAt),
              };
              candidate = {
                facts,
                refresh,
                expected: {
                  sub: row.data.userId.toHexString(),
                  sid: row.data._id.toHexString(),
                  purpose: row.data.scope,
                  credentialVersion: row.data.credentialVersion,
                },
              };
              return {
                ...facts,
                createdAt: new Date(facts.createdAt),
                idleExpiresAt: new Date(facts.idleExpiresAt),
                managementAllowedAt: new Date(facts.managementAllowedAt),
              };
            } catch (error: unknown) {
              if (session.inTransaction()) {
                try {
                  await session.abortTransaction();
                } catch {
                  /* Coordinator fails closed. */
                }
              }
              throw error;
            } finally {
              if (owned) creating = false;
            }
          },
        });
      } finally {
        accepting = false;
      }
      if (creating) throw new ApplicationError('INTERNAL_ERROR');
      let securityEventId: string | undefined;
      if (authenticationMode) {
        const result = authenticationOutcomeSchema.safeParse(value);
        if (
          !result.success ||
          (result.data.kind === 'rejected' && candidate !== undefined) ||
          (result.data.kind === 'verified' &&
            (!candidate ||
              result.data.sessionId !== candidate.facts.id ||
              (candidate.facts.isNewAccount
                ? result.data.securityEventId !== undefined
                : result.data.securityEventId === undefined)))
        )
          throw new ApplicationError('INTERNAL_ERROR');
        if (result.data.kind === 'verified') securityEventId = result.data.securityEventId;
      }
      return {
        securityEventId,
        value: { result: value, facts: candidate?.facts, expected: candidate?.expected },
        pending: candidate?.refresh,
      };
    }, intent);
    return committed;
  }
  function creationResult<T>(committed: {
    value: { result: T; facts?: CreatedSessionFacts };
    refreshToken?: string;
  }) {
    return {
      value: committed.value.result,
      created:
        committed.value.facts && committed.refreshToken
          ? { ...committed.value.facts, refreshToken: committed.refreshToken }
          : undefined,
    };
  }

  async function withCreation<T>(work: (context: CreationContext) => Promise<T>) {
    return creationResult(await createCommitted(work));
  }
  async function withAuthenticationCreation<T extends AuthenticationCreationOutcome>(
    work: (context: CreationContext) => Promise<T>,
    intent?: SecurityEventIntent,
  ) {
    if (!authenticationIssuer) throw new ApplicationError('INTERNAL_ERROR');
    const committed = await createCommitted(work, true, intent);
    const result = creationResult(committed);
    if (!result.created) return { ...result, access: undefined };
    if (!committed.value.expected) throw unavailable();
    const access = await issueCommittedAccess(
      authenticationIssuer,
      committed.value.expected,
      committed.assertIssuanceBound,
    );
    return { ...result, access };
  }
  return {
    ready,
    withCreation,
    withAuthenticationCreation,
    async create(input: unknown) {
      const result = await withCreation((context) => context.create(input));
      if (!result.created) throw unavailable();
      return result.created;
    },
  };
}
