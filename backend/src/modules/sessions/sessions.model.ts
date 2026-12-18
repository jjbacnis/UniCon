/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines bounded Session-contained refresh state and explicit non-TTL Session indexes.
 */
import mongoose = require('mongoose');
import type { Connection } from 'mongoose';
import { z } from 'zod';
const uint32 = z.number().int().min(0).max(0xffffffff);
const objectId = z.instanceof(mongoose.Types.ObjectId);
const digest = z.instanceof(Buffer).refine((value) => value.length === 32);
export const sessionRecordSchema = z
  .strictObject({
    _id: objectId,
    userId: objectId,
    scope: z.enum(['onboarding', 'full']),
    name: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .regex(/^[^\u0000-\u001f\u007f]+$/)
      .nullable(),
    browser: z
      .string()
      .min(1)
      .max(80)
      .regex(/^[^\u0000-\u001f\u007f]+$/),
    os: z
      .string()
      .min(1)
      .max(80)
      .regex(/^[^\u0000-\u001f\u007f]+$/),
    createdAt: z.date(),
    lastActiveAt: z.date(),
    lastRefreshedAt: z.date().nullable(),
    lastRotatedAt: z.date().nullable(),
    idleExpiresAt: z.date(),
    onboardingExpiresAt: z.date().nullable(),
    managementAllowedAt: z.date(),
    revokedAt: z.date().nullable(),
    revocationReason: z.string().max(64).nullable(),
    credentialVersion: uint32.min(1),
    currentGeneration: uint32,
    currentTokenDigest: digest,
    currentRefreshKeyId: z.string().regex(/^[a-z0-9_-]{1,16}$/),
    recentConsumptions: z
      .array(z.strictObject({ generation: uint32, tokenDigest: digest, consumedAt: z.date() }))
      .max(8),
    mutationVersion: z
      .number()
      .int()
      .min(1)
      .max(Number.MAX_SAFE_INTEGER - 1),
  })
  .superRefine((value, context) => {
    if (
      value.createdAt.getTime() < 0 ||
      value.idleExpiresAt <= value.createdAt ||
      value.lastActiveAt < value.createdAt ||
      value.managementAllowedAt < value.createdAt ||
      (value.onboardingExpiresAt !== null && value.onboardingExpiresAt <= value.createdAt) ||
      (value.scope === 'onboarding' &&
        (!value.onboardingExpiresAt || value.idleExpiresAt > value.onboardingExpiresAt)) ||
      (value.revokedAt === null) !== (value.revocationReason === null) ||
      (value.revokedAt && value.revokedAt < value.createdAt)
    )
      context.addIssue({ code: 'custom', message: 'Invalid Session state' });
    const seen = new Set<number>();
    for (const entry of value.recentConsumptions) {
      if (
        seen.has(entry.generation) ||
        entry.generation >= value.currentGeneration ||
        entry.consumedAt < value.createdAt
      )
        context.addIssue({ code: 'custom', message: 'Invalid consumption state' });
      seen.add(entry.generation);
    }
  });
export type SessionRecord = z.output<typeof sessionRecordSchema>;
export const sessionsCollectionName = 'sessions';
const indexes = [
  { name: 'session_user_active', key: { userId: 1, revokedAt: 1, idleExpiresAt: 1 } },
  { name: 'session_user_created', key: { userId: 1, createdAt: 1 } },
] as const;
export async function verifySessionIndexes(connection: Connection): Promise<void> {
  if (!connection.db || connection.readyState !== 1)
    throw new Error('Session database unavailable');
  const actual = await connection.db.collection(sessionsCollectionName).listIndexes().toArray();
  if (
    !actual.some((index) => index.name === '_id_' && index.key._id === 1) ||
    actual.some((index) => index.expireAfterSeconds !== undefined)
  )
    throw new Error('Unsafe Session indexes');
  for (const expected of indexes) {
    const found = actual.find((entry) => entry.name === expected.name);
    if (
      !found ||
      JSON.stringify(found.key) !== JSON.stringify(expected.key) ||
      found.sparse ||
      found.partialFilterExpression ||
      found.unique
    )
      throw new Error('Session indexes unavailable');
  }
}
export async function ensureSessionIndexes(connection: Connection): Promise<void> {
  const modelName = 'AuthenticationSession';
  let model: mongoose.Model<SessionRecord>;
  if (connection.modelNames().includes(modelName))
    model = connection.model<SessionRecord>(modelName);
  else {
    const schema = new mongoose.Schema<SessionRecord>(
      {
        userId: { type: mongoose.Schema.Types.ObjectId, required: true },
        scope: { type: String, enum: ['onboarding', 'full'], required: true },
        name: { type: String, default: null, maxlength: 50 },
        browser: { type: String, required: true, maxlength: 80 },
        os: { type: String, required: true, maxlength: 80 },
        createdAt: { type: Date, required: true, immutable: true },
        lastActiveAt: { type: Date, required: true },
        lastRefreshedAt: { type: Date, default: null },
        lastRotatedAt: { type: Date, default: null },
        idleExpiresAt: { type: Date, required: true },
        onboardingExpiresAt: { type: Date, default: null },
        managementAllowedAt: { type: Date, required: true },
        revokedAt: { type: Date, default: null },
        revocationReason: { type: String, default: null, maxlength: 64 },
        credentialVersion: { type: Number, required: true, min: 1, max: 0xffffffff },
        currentGeneration: { type: Number, required: true, min: 0, max: 0xffffffff },
        currentTokenDigest: { type: Buffer, required: true },
        currentRefreshKeyId: { type: String, required: true },
        recentConsumptions: {
          type: [
            new mongoose.Schema(
              {
                generation: { type: Number, required: true },
                tokenDigest: { type: Buffer, required: true },
                consumedAt: { type: Date, required: true },
              },
              { _id: false },
            ),
          ],
          default: [],
          validate: (entries: unknown[]) => entries.length <= 8,
        },
        mutationVersion: { type: Number, required: true },
      },
      {
        collection: sessionsCollectionName,
        autoCreate: false,
        autoIndex: false,
        versionKey: false,
        strict: 'throw',
      },
    );
    for (const index of indexes) schema.index(index.key, { name: index.name });
    model = connection.model<SessionRecord>(modelName, schema);
  }
  await model.createCollection();
  await model.createIndexes({ maxTimeMS: 5000 });
  await verifySessionIndexes(connection);
}
