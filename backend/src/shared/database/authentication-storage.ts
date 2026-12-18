/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Inspects a fixed approved storage inventory without model imports, DDL or business writes.
 */
import type { Connection } from 'mongoose';
import { z } from 'zod';
import { ApplicationError } from '../errors';
import { userEmailIndex } from '../../modules/users/users.indexes';
interface IndexContract {
  name: string;
  key: Readonly<Record<string, number>>;
  unique?: true;
  ttl?: 0;
  alias?: true;
}
interface CollectionContract {
  name: string;
  indexes: readonly IndexContract[];
}
// A reviewed allowlist, not arbitrary model discovery. Changes require structural review.
export const authenticationStorageInventory: readonly CollectionContract[] = [
  { name: 'users', indexes: [{ ...userEmailIndex, alias: true }] },
  {
    name: 'institutions',
    indexes: [
      { name: 'institution_slug_unique', key: { slug: 1 }, unique: true },
      { name: 'institution_domain_unique', key: { emailDomains: 1 }, unique: true },
    ],
  },
  {
    name: 'rateLimitStates',
    indexes: [{ name: 'limiter_cleanup', key: { cleanupAt: 1 }, ttl: 0 }],
  },
  {
    name: 'emailQuotaCounters',
    indexes: [{ name: 'limiter_cleanup', key: { cleanupAt: 1 }, ttl: 0 }],
  },
  {
    name: 'otpChallenges',
    indexes: [
      { name: 'otp_challenge_id_unique', key: { challengeId: 1 }, unique: true },
      { name: 'otp_slot_cleanup', key: { cleanupAt: 1 }, ttl: 0 },
    ],
  },
  {
    name: 'sessions',
    indexes: [
      { name: 'session_user_active', key: { userId: 1, revokedAt: 1, idleExpiresAt: 1 } },
      { name: 'session_user_created', key: { userId: 1, createdAt: 1 } },
    ],
  },
  {
    name: 'emailDeliveries',
    indexes: [
      { name: 'email_attempt_unique', key: { attemptKey: 1 }, unique: true },
      { name: 'email_delivery_cleanup', key: { cleanupAt: 1 }, ttl: 0 },
    ],
  },
  {
    name: 'authSecurityEvents',
    indexes: [
      { name: 'security_session_kind_unique', key: { sessionId: 1, kind: 1 }, unique: true },
      { name: 'security_event_cleanup', key: { cleanupAt: 1 }, ttl: 0 },
    ],
  },
  {
    name: 'posts',
    indexes: [
      {
        name: 'post_owner_feed',
        key: { authorId: 1, institutionId: 1, visibility: 1, createdAt: -1, _id: -1 },
      },
    ],
  },
  { name: 'events', indexes: [] },
  { name: 'eventhistories', indexes: [] },
];
for (const collection of authenticationStorageInventory) {
  for (const index of collection.indexes) {
    Object.freeze(index.key);
    Object.freeze(index);
  }
  Object.freeze(collection.indexes);
  Object.freeze(collection);
}
Object.freeze(authenticationStorageInventory);
export class AuthenticationStoragePending extends Error {
  constructor() {
    super('Authentication indexes are still building');
    this.name = 'AuthenticationStoragePending';
  }
}
export class AuthenticationStorageConflict extends Error {
  constructor() {
    super('Authentication storage definitions are incompatible');
    this.name = 'AuthenticationStorageConflict';
  }
}
const conflict = () => new AuthenticationStorageConflict();
const rowSchema = z
  .object({
    name: z.string(),
    type: z.literal('collection'),
    // Only the approved ordinary-collection baseline is supported. Do not interpret or
    // repair validators, clustered/encrypted/TTL settings or future collection features.
    options: z.strictObject({
      collation: z.unknown().optional(),
      capped: z.boolean().optional(),
      validator: z.strictObject({}).optional(),
      validationLevel: z.enum(['off', 'strict', 'moderate']).optional(),
      validationAction: z.enum(['error', 'warn']).optional(),
    }),
  })
  .passthrough();
const indexSchema = z
  .object({
    name: z.string(),
    key: z.record(z.string(), z.union([z.number(), z.string()])),
    unique: z.boolean().optional(),
    sparse: z.boolean().optional(),
    partialFilterExpression: z.unknown().optional(),
    expireAfterSeconds: z.unknown().optional(),
    collation: z.unknown().optional(),
    hidden: z.boolean().optional(),
    prepareUnique: z.unknown().optional(),
    buildUUID: z.unknown().optional(),
  })
  .passthrough();
type StoredIndex = z.output<typeof indexSchema>;
export function sameOrderedIndexKey(left: unknown, right: unknown): boolean {
  if (
    typeof left !== 'object' ||
    left === null ||
    Array.isArray(left) ||
    typeof right !== 'object' ||
    right === null ||
    Array.isArray(right)
  )
    return false;
  return JSON.stringify(Object.entries(left)) === JSON.stringify(Object.entries(right));
}
function simpleCollation(value: unknown): boolean {
  return (
    value === undefined ||
    (typeof value === 'object' &&
      value !== null &&
      'locale' in value &&
      value.locale === 'simple' &&
      Object.keys(value).length === 1)
  );
}
function indexMatches(index: StoredIndex, expected: IndexContract): boolean {
  return (
    sameOrderedIndexKey(index.key, expected.key) &&
    (index.unique === true) === (expected.unique === true) &&
    !index.sparse &&
    index.partialFilterExpression === undefined &&
    index.expireAfterSeconds === expected.ttl &&
    simpleCollation(index.collation) &&
    !index.hidden &&
    (index.prepareUnique === undefined || index.prepareUnique === false) &&
    index.buildUUID === undefined
  );
}
export interface StorageSnapshot {
  name: string;
  metadata: unknown | undefined;
  indexes: readonly unknown[];
}
/** Missing structure is allowed only during preflight; incompatible existing structure is never repaired. */
export function inspectAuthenticationStorage(
  snapshots: readonly StorageSnapshot[],
  requireComplete: boolean,
): void {
  if (snapshots.length !== authenticationStorageInventory.length) throw conflict();
  for (const contract of authenticationStorageInventory) {
    const matches = snapshots.filter((snapshot) => snapshot.name === contract.name);
    if (matches.length !== 1) throw conflict();
    const snapshot = matches[0];
    if (snapshot.metadata === undefined) {
      if (requireComplete || snapshot.indexes.length) throw conflict();
      continue;
    }
    const parsed = rowSchema.safeParse(snapshot.metadata);
    if (
      !parsed.success ||
      parsed.data.name !== contract.name ||
      !simpleCollation(parsed.data.options.collation) ||
      parsed.data.options.capped
    )
      throw conflict();
    const indexes = snapshot.indexes.map((raw) => {
      if (
        typeof raw === 'object' &&
        raw !== null &&
        'buildUUID' in raw &&
        raw.buildUUID !== undefined
      )
        throw new AuthenticationStoragePending();
      const result = indexSchema.safeParse(raw);
      if (!result.success) throw conflict();
      return result.data;
    });
    if (new Set(indexes.map((index) => index.name)).size !== indexes.length) throw conflict();
    const primary = indexes.find((index) => index.name === '_id_');
    if (
      !primary ||
      !sameOrderedIndexKey(primary.key, { _id: 1 }) ||
      primary.unique === false ||
      primary.sparse ||
      primary.partialFilterExpression !== undefined ||
      primary.expireAfterSeconds !== undefined ||
      !simpleCollation(primary.collation) ||
      primary.hidden ||
      primary.prepareUnique !== undefined ||
      primary.buildUUID !== undefined
    )
      throw conflict();
    for (const index of indexes) {
      if (index === primary) continue;
      const expected = contract.indexes.find(
        (item) => item.name === index.name || sameOrderedIndexKey(item.key, index.key),
      );
      if (expected) {
        if ((index.name !== expected.name && !expected.alias) || !indexMatches(index, expected))
          throw conflict();
        continue;
      }
      const legacyQr =
        contract.name === 'users' &&
        sameOrderedIndexKey(index.key, { qrToken: 1 }) &&
        index.unique === true &&
        index.sparse === true;
      // Unknown unique/TTL/partial preparation can restrict or delete valid future state.
      const plainLookup =
        Object.keys(index.key).length === 1 &&
        Object.values(index.key).every((direction) => direction === 1 || direction === -1);
      if (
        (!plainLookup && !legacyQr) ||
        (index.unique && !legacyQr) ||
        (index.sparse && !legacyQr) ||
        index.partialFilterExpression !== undefined ||
        index.expireAfterSeconds !== undefined ||
        !simpleCollation(index.collation) ||
        index.hidden ||
        (index.prepareUnique !== undefined && index.prepareUnique !== false) ||
        index.buildUUID !== undefined
      )
        throw conflict();
    }
    if (
      requireComplete &&
      contract.indexes.some(
        (expected) =>
          !indexes.some(
            (index) =>
              (expected.alias || index.name === expected.name) && indexMatches(index, expected),
          ),
      )
    )
      throw conflict();
  }
}
export async function readAuthenticationStorage(
  connection: Connection,
): Promise<StorageSnapshot[]> {
  if (!connection.db || connection.readyState !== 1)
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const snapshots: StorageSnapshot[] = [];
  for (const contract of authenticationStorageInventory) {
    // Atlas Free metadata inspection supports exact names rather than an $in filter.
    const metadata = await connection.db
      .listCollections({ name: contract.name }, { nameOnly: false, maxTimeMS: 5000 })
      .toArray();
    const row = metadata.find((item) => item.name === contract.name);
    // Ordinary listIndexes also includes builds in progress. Request their build identity
    // explicitly so a visible specification is never mistaken for a completed index.
    // https://www.mongodb.com/docs/manual/reference/command/listindexes/
    const indexes =
      row?.type === 'collection'
        ? await connection.db
            .runCursorCommand(
              { listIndexes: contract.name, includeBuildUUIDs: true, cursor: {} },
              { timeoutMS: 5000 },
            )
            .toArray()
        : [];
    snapshots.push({ name: contract.name, metadata: row, indexes });
  }
  return snapshots;
}
export async function verifyAuthenticationTopology(connection: Connection): Promise<void> {
  if (!connection.db || connection.readyState !== 1)
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const hello: unknown = await connection.db.admin().command({ hello: 1 }, { timeoutMS: 5000 });
  const parsed = z
    .object({
      setName: z.string().min(1),
      isWritablePrimary: z.literal(true),
      logicalSessionTimeoutMinutes: z.number().finite().positive(),
    })
    .safeParse(hello);
  if (!parsed.success) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
}
export async function verifyAuthenticationStorage(connection: Connection): Promise<void> {
  try {
    await verifyAuthenticationTopology(connection);
    inspectAuthenticationStorage(await readAuthenticationStorage(connection), true);
  } catch {
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  }
}
