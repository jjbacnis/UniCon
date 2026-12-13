/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Describes scoped limiter collections without auto provisioning; TTL is cleanup only.
 */
import mongoose = require('mongoose');
import type { Connection } from 'mongoose';
export interface RateLimitState {
  _id: string;
  algorithm: 'gcra' | 'rolling' | 'cooldown' | 'quota' | 'binding';
  signature: string;
  version: number;
  sampledAt?: Date;
  lastObservedAt?: Date;
  cleanupAt?: Date;
  admitted?: boolean;
  tatUnits?: mongoose.mongo.Decimal128;
  arrivals?: Date[];
  untilAt?: Date;
  count?: number;
  periodStart?: Date;
  periodEnd?: Date;
}
export const stateCollectionName = 'rateLimitStates';
export const quotaCollectionName = 'emailQuotaCounters';
function model(connection: Connection, name: string, collection: string) {
  if (connection.modelNames().includes(name)) return connection.model<RateLimitState>(name);
  const schema = new mongoose.Schema<RateLimitState>(
    {
      _id: { type: String, required: true },
      algorithm: { type: String, required: true },
      signature: { type: String, required: true },
      version: { type: Number, required: true },
      sampledAt: Date,
      lastObservedAt: Date,
      cleanupAt: Date,
      admitted: Boolean,
      tatUnits: mongoose.Schema.Types.Decimal128,
      arrivals: { type: [Date], default: undefined },
      untilAt: Date,
      count: Number,
      periodStart: Date,
      periodEnd: Date,
    },
    { collection, autoCreate: false, autoIndex: false, versionKey: false, strict: 'throw' },
  );
  schema.index({ cleanupAt: 1 }, { expireAfterSeconds: 0, name: 'limiter_cleanup' });
  return connection.model<RateLimitState>(name, schema);
}
export async function ensureRateLimitIndexes(connection: Connection): Promise<void> {
  for (const [name, collection] of [
    ['RateLimitState', stateCollectionName],
    ['EmailQuotaCounter', quotaCollectionName],
  ]) {
    const record = model(connection, name, collection);
    await record.createCollection();
    await record.createIndexes({ maxTimeMS: 5000 });
  }
  await verifyRateLimitIndexes(connection);
}
export async function verifyRateLimitIndexes(connection: Connection): Promise<void> {
  if (!connection.db || connection.readyState !== 1)
    throw new Error('Limiter database unavailable');
  for (const collection of [stateCollectionName, quotaCollectionName]) {
    const indexes = await connection.db.collection(collection).listIndexes().toArray();
    if (
      !indexes.some((index) => index.name === '_id_' && index.key._id === 1) ||
      !indexes.some(
        (index) =>
          index.name === 'limiter_cleanup' &&
          index.key.cleanupAt === 1 &&
          Object.keys(index.key).length === 1 &&
          index.expireAfterSeconds === 0 &&
          !index.partialFilterExpression,
      )
    ) {
      throw new Error('Required limiter indexes unavailable');
    }
  }
}
