/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Samples MongoDB time without a target lookup, persistent clock document or limiter reservation.
 */
import type { ClientSession, Connection } from 'mongoose';
import { ApplicationError } from '../errors';
export function createDatabaseClock(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  testClock?: () => Date;
}) {
  if (options.testClock && options.environment !== 'test')
    throw new ApplicationError('INTERNAL_ERROR');
  return {
    async sample(session?: ClientSession): Promise<Date> {
      if (!options.connection.db || options.connection.readyState !== 1)
        throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
      const rows = options.testClock
        ? [{ now: options.testClock() }]
        : await options.connection.db
            .aggregate([{ $documents: [{}] }, { $project: { _id: 0, now: '$$NOW' } }], {
              session,
              readPreference: 'primary',
              maxTimeMS: 5000,
            })
            .toArray();
      const now = rows[0]?.now;
      if (!(now instanceof Date) || !Number.isFinite(now.getTime()) || now.getTime() < 0)
        throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
      return now;
    },
  };
}
