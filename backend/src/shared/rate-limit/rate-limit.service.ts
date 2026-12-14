/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Coordinates bounded reservation transactions and caller-owned atomic business bundles without HTTP.
 */
import mongoose = require('mongoose');
import type { ClientSession, Connection } from 'mongoose';
import { setTimeout as delay } from 'node:timers/promises';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { ApplicationError } from '../errors';
import { createRateLimitKeys, type RateLimitSubject } from './rate-limit.keys';
import {
  MongoRateLimitStore,
  RateLimitStorageError,
  transient,
  unknownCommit,
} from './mongo-rate-limit.store';
import {
  operationalDefaults,
  parsePolicy,
  type RateLimitPolicy,
  type RateLimitOperationalSettings,
} from './rate-limit.policies';

export interface ReservationRequest {
  policy: RateLimitPolicy;
  subject: RateLimitSubject;
  mode?: 'consume' | 'check';
}
export interface ReservationContext {
  session: ClientSession;
  reservedAt: Date;
}
export type ReservationDecision =
  | { allowed: true; reservedAt: Date }
  | { allowed: false; retryAfterSeconds: number };
const settingsSchema = z
  .strictObject({
    maxClockRollbackMs: z.number().int().min(0).max(60000),
    cleanupGraceMs: z.number().int().min(1).max(86400000),
    maxTransactionAttempts: z.number().int().min(1).max(32),
    maxCommitAttempts: z.number().int().min(1).max(8),
    maxBundleSize: z.number().int().min(1).max(64),
    maxTimeMs: z.number().int().min(1).max(30000),
  })
  .refine((value) => value.cleanupGraceMs > value.maxClockRollbackMs);

export function createRateLimitService(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  pseudonymKey: string;
  operational?: Partial<RateLimitOperationalSettings>;
  testClock?: () => Date;
}) {
  const parsed = settingsSchema.safeParse({ ...operationalDefaults, ...options.operational });
  if (!parsed.success || (options.testClock && options.environment !== 'test'))
    throw new ApplicationError('INTERNAL_ERROR');
  const settings = parsed.data;
  const keys = createRateLimitKeys(options.pseudonymKey, options.environment);
  const store = new MongoRateLimitStore(
    options.connection,
    keys.binding,
    settings,
    options.environment,
    options.testClock,
  );
  const prepare = (requests: readonly ReservationRequest[]) => {
    if (!requests.length || requests.length > settings.maxBundleSize)
      throw new ApplicationError('INTERNAL_ERROR');
    const prepared = requests.map((request) => {
      const policy = parsePolicy(request.policy);
      if (
        (request.mode !== undefined && request.mode !== 'consume' && request.mode !== 'check') ||
        (request.mode === 'check' && policy.algorithm !== 'rolling')
      )
        throw new ApplicationError('INTERNAL_ERROR');
      return { key: keys.key(policy.id, request.subject), policy, mode: request.mode };
    });
    if (new Set(prepared.map((request) => request.key)).size !== prepared.length)
      throw new ApplicationError('INTERNAL_ERROR');
    return prepared;
  };
  async function reserveInTransaction(
    session: ClientSession,
    requests: readonly ReservationRequest[],
  ): Promise<Date> {
    // Validation failure must not leave an already-active caller transaction partially usable.
    try {
      return await store.reserveInTransaction(session, prepare(requests));
    } catch (error: unknown) {
      if (session.inTransaction()) {
        try {
          await session.abortTransaction();
        } catch {
          /* Caller must fail closed. */
        }
      }
      throw error;
    }
  }
  async function withTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
    await store.ready();
    let session: ClientSession;
    try {
      session = await options.connection.startSession();
    } catch {
      throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
    }
    try {
      for (let attempt = 0; attempt < settings.maxTransactionAttempts; attempt += 1) {
        let commitStarted = false;
        try {
          session.startTransaction({
            readConcern: { level: 'snapshot' },
            writeConcern: { w: 'majority' },
            maxCommitTimeMS: settings.maxTimeMs,
          });
          const value = await work(session);
          if (!session.inTransaction()) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
          commitStarted = true;
          for (let commitAttempt = 0; ; commitAttempt += 1) {
            try {
              await session.commitTransaction();
              break;
            } catch (error: unknown) {
              if (unknownCommit(error) && commitAttempt + 1 < settings.maxCommitAttempts) continue;
              if (unknownCommit(error)) throw new RateLimitStorageError(false);
              throw error;
            }
          }
          return value;
        } catch (error: unknown) {
          if (session.inTransaction()) {
            try {
              await session.abortTransaction();
            } catch {
              /* No success is returned. */
            }
          }
          if (transient(error) && attempt + 1 < settings.maxTransactionAttempts) {
            await delay(randomInt(1, 2 ** Math.min(attempt + 4, 10)));
            continue;
          }
          if (error instanceof ApplicationError) throw error;
          if (commitStarted || error instanceof mongoose.mongo.MongoError)
            throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
          throw error;
        }
      }
      throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
    } finally {
      try {
        await session.endSession();
      } catch {
        /* Credentials/side effects never belong in this callback. */
      }
    }
  }
  async function withReservations<T>(
    requests: readonly ReservationRequest[],
    work: (context: ReservationContext) => Promise<T>,
  ): Promise<T> {
    const prepared = prepare(requests);
    return withTransaction(async (session) => {
      const reservedAt = await store.reserveInTransaction(session, prepared);
      return work({ session, reservedAt });
    });
  }
  return {
    ready: () => store.ready(),
    withTransaction,
    reserveInTransaction,
    withReservations,
    async reserve(requests: readonly ReservationRequest[]): Promise<ReservationDecision> {
      try {
        const reservedAt = await withReservations(requests, async (context) => context.reservedAt);
        return { allowed: true, reservedAt };
      } catch (error: unknown) {
        if (
          error instanceof ApplicationError &&
          error.errorCode === 'RATE_LIMIT_EXCEEDED' &&
          error.retryAfterSeconds
        )
          return { allowed: false, retryAfterSeconds: error.retryAfterSeconds };
        throw error;
      }
    },
  };
}
