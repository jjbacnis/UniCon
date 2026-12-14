/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines finite operational email/security records and explicit index setup, never automatic provisioning.
 */
import type { Connection } from 'mongoose';
import { z } from 'zod';
import { normalizedEmailSchema } from '../../modules/users/users.identity';
import { securityDetailsSchema, templateVersion } from './email.templates';
import { checkedLogoUrl } from './email.layout';
export const deliveriesCollection = 'emailDeliveries';
export const securityEventsCollection = 'authSecurityEvents';
const id = z.string().regex(/^[a-f0-9]{24}$/);
export const deliveryContentSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('otp'),
    resendNumber: z.number().int().min(0).max(3),
    challengeId: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    institutionId: id,
    keyId: z.string().regex(/^[a-z0-9_-]{1,16}$/),
    challengeCreatedAt: z.date(),
    expiresAt: z.date(),
  }),
  z.strictObject({
    kind: z.enum(['newSignIn', 'sessionCompromise']),
    securityEventId: id,
    ...securityDetailsSchema.shape,
  }),
]);
export type DeliveryContent = z.output<typeof deliveryContentSchema>;
export const deliverySchema = z.strictObject({
  _id: id,
  attemptKey: z.string().regex(/^(otp:[A-Za-z0-9_-]{43}:[0-3]|security:[a-f0-9]{24})$/),
  to: normalizedEmailSchema,
  from: normalizedEmailSchema,
  logoUrl: z.string().refine((value) => {
    try {
      checkedLogoUrl(value);
      return true;
    } catch {
      return false;
    }
  }),
  templateVersion: z.literal(templateVersion),
  content: deliveryContentSchema,
  reservedAt: z.date(),
  sendBefore: z.date(),
  cleanupAt: z.date(),
  status: z.enum(['reserved', 'sending', 'accepted', 'failed', 'unknown', 'suppressed']),
  claimedAt: z.date().optional(),
  completedAt: z.date().optional(),
  providerId: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,128}$/)
    .optional(),
  reason: z.enum(['provider', 'timeout', 'transport', 'admission', 'render', 'expired']).optional(),
});
export type EmailDelivery = z.output<typeof deliverySchema>;
export interface SecurityEvent {
  _id: string;
  userId: string;
  sessionId: string;
  category: 'Security';
  kind: 'newSignIn' | 'sessionCompromise';
  to: string;
  occurredAt: Date;
  browser: string;
  os: string;
  emailState: 'pending' | 'reserved' | 'suppressed';
  emailDeliveryId?: string;
  cleanupAt: Date;
}
const indexes = [
  {
    collection: deliveriesCollection,
    name: 'email_attempt_unique',
    key: { attemptKey: 1 },
    ttl: false,
  },
  {
    collection: deliveriesCollection,
    name: 'email_delivery_cleanup',
    key: { cleanupAt: 1 },
    ttl: true,
  },
  {
    collection: securityEventsCollection,
    name: 'security_event_cleanup',
    key: { cleanupAt: 1 },
    ttl: true,
  },
  {
    collection: securityEventsCollection,
    name: 'security_session_kind_unique',
    key: { sessionId: 1, kind: 1 },
    ttl: false,
  },
] as const;
export async function verifyEmailIndexes(
  connection: Connection,
  scope: 'all' | 'events' = 'all',
): Promise<void> {
  if (!connection.db || connection.readyState !== 1) throw new Error('Email database unavailable');
  for (const expected of indexes.filter(
    (index) => scope === 'all' || index.collection === securityEventsCollection,
  )) {
    const actual = (
      await connection.db.collection(expected.collection).listIndexes().toArray()
    ).find((entry) => entry.name === expected.name);
    if (
      !actual ||
      JSON.stringify(actual.key) !== JSON.stringify(expected.key) ||
      actual.sparse ||
      actual.partialFilterExpression ||
      (expected.ttl ? actual.expireAfterSeconds !== 0 : actual.unique !== true)
    )
      throw new Error('Required email indexes unavailable');
  }
}
export async function ensureEmailIndexes(connection: Connection): Promise<void> {
  if (!connection.db || connection.readyState !== 1) throw new Error('Email database unavailable');
  for (const name of [deliveriesCollection, securityEventsCollection]) {
    if (!(await connection.db.listCollections({ name }, { nameOnly: true }).hasNext()))
      await connection.db.createCollection(name);
  }
  for (const index of indexes)
    await connection.db.collection(index.collection).createIndex(index.key, {
      name: index.name,
      ...(index.ttl ? { expireAfterSeconds: 0 } : { unique: true }),
      maxTimeMS: 5000,
    });
  await verifyEmailIndexes(connection);
}
