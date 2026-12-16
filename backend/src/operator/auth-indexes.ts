/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Adds approved missing structure only after complete read-only preflight, then proves actual readiness.
 */
import mongoose = require('mongoose');
import { setTimeout as delay } from 'node:timers/promises';
import { ApplicationError } from '../shared/errors';
import type { Connection } from 'mongoose';
import {
  authenticationStorageInventory,
  AuthenticationStorageConflict,
  AuthenticationStoragePending,
  inspectAuthenticationStorage,
  readAuthenticationStorage,
  sameOrderedIndexKey,
  verifyAuthenticationStorage,
  verifyAuthenticationTopology,
} from '../shared/database/authentication-storage';
export type AuthenticationIndexesOutcome = { status: 'ready' | 'conflict' };
export async function applyAuthenticationIndexes(
  connection: Connection,
): Promise<AuthenticationIndexesOutcome> {
  await verifyAuthenticationTopology(connection);
  let snapshot: Awaited<ReturnType<typeof readAuthenticationStorage>> | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    const observed = await readAuthenticationStorage(connection);
    try {
      inspectAuthenticationStorage(observed, false);
      snapshot = observed;
      break;
    } catch (error: unknown) {
      if (error instanceof AuthenticationStorageConflict) return { status: 'conflict' };
      if (!(error instanceof AuthenticationStoragePending)) throw error;
      if (attempt === 2) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
      await delay(25 * (attempt + 1));
    }
  }
  if (!snapshot) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  if (!connection.db) throw new Error('Authentication storage unavailable');
  try {
    for (const contract of authenticationStorageInventory) {
      const existing = snapshot.find((item) => item.name === contract.name);
      if (existing?.metadata === undefined) {
        try {
          await connection.db.createCollection(contract.name, { maxTimeMS: 5000 });
        } catch (error: unknown) {
          if (!(error instanceof mongoose.mongo.MongoServerError) || error.code !== 48) throw error;
        }
      }
      for (const expected of contract.indexes) {
        // Existing definitions were validated during complete preflight, including allowed email aliases.
        if (
          existing?.indexes.some(
            (raw) =>
              typeof raw === 'object' &&
              raw !== null &&
              'name' in raw &&
              (raw.name === expected.name || expected.alias) &&
              'key' in raw &&
              typeof raw.key === 'object' &&
              raw.key !== null &&
              sameOrderedIndexKey(raw.key, expected.key),
          )
        )
          continue;
        await connection.db.collection(contract.name).createIndex(expected.key, {
          name: expected.name,
          ...(expected.unique ? { unique: true } : {}),
          ...(expected.ttl === 0 ? { expireAfterSeconds: 0 } : {}),
          collation: { locale: 'simple' },
          maxTimeMS: 5000,
        });
      }
    }
  } catch {
    // Another preparer may have completed the identical structure. Only a fresh full proof
    // can acknowledge readiness; a failed verification preserves uncertainty, never rollback.
    await verifyAuthenticationStorage(connection);
    return { status: 'ready' };
  }
  await verifyAuthenticationStorage(connection);
  return { status: 'ready' };
}
