/**
 * @file db.ts
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Connects using validated startup settings and an explicit database name.
 * Database driver errors are replaced with a safe message without raw causes.
 */

import mongoose = require('mongoose');
import type { Environment } from './environment';

async function connectDatabase(
  config: Pick<Environment, 'MONGODB_URI' | 'MONGODB_DATABASE_NAME'>,
): Promise<typeof mongoose> {
  try {
    await mongoose.connect(config.MONGODB_URI, {
      dbName: config.MONGODB_DATABASE_NAME,
      autoCreate: false,
      autoIndex: false,
    });
    console.log('MongoDB connected');
    return mongoose;
  } catch {
    throw new Error('MongoDB connection failed; check database configuration and availability');
  }
}

export = connectDatabase;
