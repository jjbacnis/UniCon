/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Owns commit-gated Session creation; unsigned losing/ambiguous candidates never leave the coordinator.
 */
import { createHmac } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Types, type ClientSession, type Connection } from 'mongoose';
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
import {
  deploymentAudience,
  prepareInitialRefresh,
  refreshMacInput,
} from './sessions.refresh-state';
export interface CreatedSessionFacts {
  id: string;
  userId: string;
  scope: SessionScope;
  isNewAccount: boolean;
  createdAt: Date;
  idleExpiresAt: Date;
  managementAllowedAt: Date;
}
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
  const monotonicTime = options.testMonotonicClock ?? (() => performance.now());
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
  async function withCreation<T>(work: (context: CreationContext) => Promise<T>) {
    await ready();
    const startedAt = monotonicTime();
    if (!Number.isFinite(startedAt) || startedAt < 0) throw unavailable();
    const committed = await options.transactions.withTransaction(async (session) => {
      let candidate:
        | { facts: CreatedSessionFacts; refresh: ReturnType<typeof prepareInitialRefresh> }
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
                      { scope: 'full', onboardingExpiresAt: null },
                      { scope: 'onboarding', onboardingExpiresAt: { $gt: locked.observedAt } },
                    ],
                  },
                  { session, maxTimeMS: 5000 },
                );
              if (activeCount >= options.settings.policies.sessions.maxActive)
                throw new ApplicationError('SESSION_LIMIT_REACHED');
              const id = new Types.ObjectId();
              const refresh = prepareInitialRefresh(
                id.toHexString(),
                options.settings.refreshKeys,
                audience,
              );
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
              candidate = { facts, refresh };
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
      return { value, candidate };
    });
    if (!committed.candidate) return { value: committed.value, created: undefined };
    // No caller-accessible signer/finalize API: only the coordinator's confirmed winning result reaches HMAC.
    const endedAt = monotonicTime();
    if (
      !Number.isFinite(endedAt) ||
      endedAt < startedAt ||
      endedAt - startedAt > maxIssuanceDelayMs
    )
      throw unavailable();
    const { facts, refresh } = committed.candidate;
    const key = options.settings.refreshKeys.keys.find((entry) => entry.id === refresh.keyId);
    if (
      !key ||
      options.settings.refreshKeys.activeKeyId !== key.id ||
      key.lastSignedAt !== undefined ||
      Buffer.byteLength(key.secret, 'utf8') < 32
    )
      throw unavailable();
    const mac = createHmac('sha256', key.secret)
      .update(refreshMacInput(refresh.body, audience))
      .digest('base64url');
    return {
      value: committed.value,
      created: { ...facts, refreshToken: `${refresh.body}.${mac}` },
    };
  }
  return {
    ready,
    withCreation,
    async create(input: unknown) {
      const result = await withCreation((context) => context.create(input));
      if (!result.created) throw unavailable();
      return result.created;
    },
  };
}
