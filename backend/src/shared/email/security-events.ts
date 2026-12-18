/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Persists durable Security events independently of mail transport, ledgers and sending budgets.
 */
import mongoose = require('mongoose');
import { Types, type Connection, type ClientSession } from 'mongoose';
import { ApplicationError } from '../errors';
import { RateLimitStorageError } from '../rate-limit/mongo-rate-limit.store';
import { normalizeEmail } from '../../modules/users/users.identity';
import { securityDetailsSchema } from './email.templates';
import {
  securityEventsCollection,
  verifyEmailIndexes,
  type SecurityEvent,
} from './email-delivery.model';
export function createSecurityEventWriter(options: {
  connection: Connection;
  retentionDays: number;
}) {
  if (options.retentionDays !== 30) throw new ApplicationError('INTERNAL_ERROR');
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const db = () => {
    if (!options.connection.db || options.connection.readyState !== 1) throw unavailable();
    return options.connection.db;
  };
  let readiness: Promise<void> | undefined;
  const ready = async () => {
    if (!readiness)
      readiness = verifyEmailIndexes(options.connection, 'events').catch(() => {
        readiness = undefined;
        throw unavailable();
      });
    await readiness;
  };
  const requireTransaction = (session: ClientSession) => {
    if (!session.inTransaction()) throw new ApplicationError('INTERNAL_ERROR');
  };
  async function record(
    session: ClientSession,
    input: {
      userId: string;
      sessionId: string;
      to: string;
      kind: SecurityEvent['kind'];
      occurredAt: Date;
      browser: string;
      os: string;
    },
  ): Promise<string> {
    requireTransaction(session);
    await ready();
    if (
      !/^[a-f0-9]{24}$/.test(input.userId) ||
      !/^[a-f0-9]{24}$/.test(input.sessionId) ||
      !['newSignIn', 'sessionCompromise'].includes(input.kind)
    )
      throw unavailable();
    const safe = securityDetailsSchema.safeParse({
      occurredAt: input.occurredAt.toISOString(),
      browser: input.browser,
      os: input.os,
    });
    if (!safe.success) throw unavailable();
    const existing = await db()
      .collection<SecurityEvent>(securityEventsCollection)
      .findOne({ sessionId: input.sessionId, kind: input.kind }, { session });
    if (existing) {
      if (existing.userId !== input.userId) throw unavailable();
      return existing._id;
    }
    const event: SecurityEvent = {
      userId: input.userId,
      sessionId: input.sessionId,
      kind: input.kind,
      occurredAt: input.occurredAt,
      to: normalizeEmail(input.to),
      browser: safe.data.browser,
      os: safe.data.os,
      _id: new Types.ObjectId().toHexString(),
      category: 'Security',
      emailState: 'pending',
      cleanupAt: new Date(input.occurredAt.getTime() + options.retentionDays * 86400000),
    };
    try {
      await db().collection<SecurityEvent>(securityEventsCollection).insertOne(event, { session });
    } catch (error: unknown) {
      if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000)
        throw new RateLimitStorageError(true);
      throw error;
    }
    return event._id;
  }
  return { ready, record };
}
