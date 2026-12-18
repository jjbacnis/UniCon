/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Loads only current account authorization facts; no password, refresh state or profile content.
 */
import { Types, type Connection } from 'mongoose';
import { z } from 'zod';
import { ApplicationError } from '../../shared/errors';
import { requireActiveAccount } from '../../shared/authorization';
import { normalizedEmailSchema } from './users.identity';
export const sessionAccountProjection = Object.freeze({
  _id: 1,
  email: 1,
  status: 1,
  admin: 1,
  onboardingCompletedAt: 1,
});
const accountSchema = z.strictObject({
  _id: z.instanceof(Types.ObjectId),
  email: normalizedEmailSchema,
  status: z.literal('active'),
  admin: z.boolean(),
  onboardingCompletedAt: z.date().nullable(),
});
export async function loadSessionAccount(
  connection: Connection,
  userId: Types.ObjectId,
  now: Date,
) {
  if (!connection.db) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const row = await connection.db
    .collection('users')
    .findOne({ _id: userId }, { projection: sessionAccountProjection, maxTimeMS: 5000 });
  return validateSessionAccount(row, userId, now);
}

export function validateSessionAccount(
  row: {
    _id?: unknown;
    email?: unknown;
    status?: unknown;
    admin?: unknown;
    onboardingCompletedAt?: unknown;
  } | null,
  userId: Types.ObjectId,
  now: Date,
) {
  if (!row) throw new ApplicationError('ACCOUNT_UNAVAILABLE');
  const actor = requireActiveAccount({
    id: userId.toHexString(),
    email: typeof row.email === 'string' ? row.email : '',
    status: row.status,
    admin: row.admin,
  });
  const parsed = accountSchema.safeParse(row);
  if (
    !parsed.success ||
    parsed.data.email !== row.email ||
    (parsed.data.onboardingCompletedAt &&
      (parsed.data.onboardingCompletedAt.getTime() < 0 || parsed.data.onboardingCompletedAt > now))
  )
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  return { actor, onboardingCompletedAt: parsed.data.onboardingCompletedAt };
}
