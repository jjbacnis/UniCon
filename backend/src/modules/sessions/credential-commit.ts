/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Shares confirmed-commit issuance across creation/rotation, checking the committed current body before MAC.
 */
import { createHmac } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Types, type ClientSession, type Connection } from 'mongoose';
import type { createRateLimitService } from '../../shared/rate-limit/rate-limit.service';
import { ApplicationError } from '../../shared/errors';
import {
  parseRefreshBody,
  prepareRefresh,
  refreshCommitment,
  refreshMacInput,
  sameRefreshDigest,
  type PendingRefresh,
  type RefreshKeys,
} from './refresh-credential';
/** A request-local, read-only observation surface; no caller callback is invoked. */
export interface SecurityEventIntent {
  readonly eventId: string | undefined;
}
const intents = new WeakMap<SecurityEventIntent, { claimed: boolean; eventId?: string }>();
export function createSecurityEventIntent(): SecurityEventIntent {
  const state: { claimed: boolean; eventId?: string } = { claimed: false };
  const intent = Object.freeze({
    get eventId() {
      return state.eventId;
    },
  });
  intents.set(intent, state);
  return intent;
}
export function createCredentialCommit(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  keys: RefreshKeys;
  audience: string;
  transactions: Pick<ReturnType<typeof createRateLimitService>, 'withTransaction'>;
  maxIssuanceDelayMs?: number;
  testMonotonicClock?: () => number;
}) {
  const limit = options.maxIssuanceDelayMs ?? 30000;
  if (
    (options.testMonotonicClock && options.environment !== 'test') ||
    !Number.isInteger(limit) ||
    limit < 100 ||
    limit > 60000
  )
    throw new ApplicationError('INTERNAL_ERROR');
  const clock = options.testMonotonicClock ?? (() => performance.now());
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  return {
    async run<T>(
      work: (
        session: ClientSession,
        prepare: (id: string, epoch: number, generation: number) => PendingRefresh,
      ) => Promise<{ value: T; pending?: PendingRefresh; securityEventId?: string }>,
      intent?: SecurityEventIntent,
    ) {
      const intentState = intent === undefined ? undefined : intents.get(intent);
      if (intent !== undefined && (!intentState || intentState.claimed))
        throw new ApplicationError('INTERNAL_ERROR');
      if (intentState) intentState.claimed = true;
      const startedAt = clock();
      if (!Number.isFinite(startedAt) || startedAt < 0) throw unavailable();
      let lastObservedAt = startedAt;
      // This checks time only; it cannot sign, recover or finalize a candidate.
      const assertIssuanceBound = () => {
        const observedAt = clock();
        if (
          !Number.isFinite(observedAt) ||
          observedAt < lastObservedAt ||
          observedAt - startedAt > limit
        )
          throw unavailable();
        lastObservedAt = observedAt;
        return observedAt - startedAt;
      };
      const committed = await options.transactions.withTransaction(async (session) => {
        const candidates = new WeakSet<PendingRefresh>();
        const prepare = (id: string, epoch: number, generation: number): PendingRefresh => {
          const raw = prepareRefresh(id, epoch, generation, options.keys, options.audience);
          const pending = Object.freeze({
            ...raw,
            get digest() {
              return Buffer.from(raw.digest);
            },
          });
          candidates.add(pending);
          return pending;
        };
        const result = await work(session, prepare);
        if (result.pending && !candidates.has(result.pending))
          throw new ApplicationError('INTERNAL_ERROR');
        if (
          result.securityEventId !== undefined &&
          (!result.pending || !/^[a-f0-9]{24}$/.test(result.securityEventId))
        )
          throw new ApplicationError('INTERNAL_ERROR');
        return result;
      });
      // Only the winning, confirmed outcome is visible. This synchronous assignment cannot run
      // caller code, and precedes every post-commit proof, signing and time-bound failure.
      if (intentState && committed.securityEventId !== undefined)
        intentState.eventId = committed.securityEventId;
      if (!committed.pending)
        return { value: committed.value, refreshToken: undefined, assertIssuanceBound };
      const pending = committed.pending;
      const parsed = parseRefreshBody(pending.body);
      if (
        !options.connection.db ||
        !sameRefreshDigest(pending.digest, refreshCommitment(pending.body, options.audience))
      )
        throw unavailable();
      // No caller may turn a prepared-but-uncommitted body into an authenticated historical candidate.
      const row = await options.connection.db
        .collection('sessions', { promoteBuffers: true })
        .findOne(
          {
            _id: new Types.ObjectId(parsed.sessionId),
            credentialVersion: parsed.epoch,
            currentGeneration: parsed.generation,
            currentRefreshKeyId: parsed.keyId,
            currentTokenDigest: pending.digest,
            revokedAt: null,
          },
          { projection: { _id: 1 }, readConcern: { level: 'majority' }, maxTimeMS: 5000 },
        );
      assertIssuanceBound();
      const key = options.keys.keys.find((entry) => entry.id === pending.keyId);
      if (
        !row ||
        !key ||
        options.keys.activeKeyId !== key.id ||
        key.staged ||
        key.lastSignedAt !== undefined ||
        Buffer.byteLength(key.secret, 'utf8') < 32
      )
        throw unavailable();
      const mac = createHmac('sha256', key.secret)
        .update(refreshMacInput(pending.body, options.audience))
        .digest('base64url');
      assertIssuanceBound();
      return {
        value: committed.value,
        refreshToken: `${pending.body}.${mac}`,
        assertIssuanceBound,
      };
    },
  };
}
