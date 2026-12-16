/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Reuses bounded snapshot/majority transaction retries independently of rate reservations or issuance.
 */
import mongoose = require('mongoose');
import type { ClientSession, Connection } from 'mongoose';
import { setTimeout as delay } from 'node:timers/promises';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { ApplicationError } from '../errors';
import { withTransactionAttempt } from './transaction-attempt';
import {
  RateLimitStorageError,
  transient,
  unknownCommit,
} from '../rate-limit/mongo-rate-limit.store';
const settingsSchema = z.strictObject({
  maxTransactionAttempts: z.number().int().min(1).max(32),
  maxCommitAttempts: z.number().int().min(1).max(8),
  maxTimeMs: z.number().int().min(1).max(30000),
});
export function createTransactionCoordinator(options: {
  connection: Connection;
  settings: z.input<typeof settingsSchema>;
}) {
  const parsed = settingsSchema.safeParse(options.settings);
  if (!parsed.success) throw new ApplicationError('INTERNAL_ERROR');
  const settings = parsed.data;
  async function withTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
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
          const value = await withTransactionAttempt(session, () => work(session));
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
  return { withTransaction };
}
