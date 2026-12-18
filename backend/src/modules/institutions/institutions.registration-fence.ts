/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Serializes new-account registration against real writes disabling the same Institution document.
 */
import { Types, type ClientSession, type Connection } from 'mongoose';
import { z } from 'zod';
import { ApplicationError } from '../../shared/errors';
import { RateLimitStorageError } from '../../shared/rate-limit/mongo-rate-limit.store';
import { getEmailDomain } from '../users/users.identity';
import { createInstitutionSchema } from './institutions.validation';
const maximumVersion = Number.MAX_SAFE_INTEGER - 1;
const version = z.number().int().min(0).max(maximumVersion);
const factsSchema = z.strictObject({
  _id: z.instanceof(Types.ObjectId),
  emailDomains: createInstitutionSchema.shape.emailDomains,
  registrationEnabled: z.boolean(),
  registrationMutationVersion: version.optional(),
  observedAt: z.date(),
});
const projection = Object.freeze({
  _id: 1,
  emailDomains: 1,
  registrationEnabled: 1,
  registrationMutationVersion: 1,
});
export async function lockInstitutionForRegistration(options: {
  connection: Connection;
  session: ClientSession;
  institutionId: Types.ObjectId;
  email: string;
  verifiedAt: Date;
  environment: 'development' | 'test' | 'production';
  testClock?: () => Date;
}): Promise<{ observedAt: Date }> {
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const validTime = (value: Date) =>
    value instanceof Date && Number.isFinite(value.getTime()) && value.getTime() >= 0;
  if (
    !options.session.inTransaction() ||
    !(options.institutionId instanceof Types.ObjectId) ||
    !validTime(options.verifiedAt) ||
    (options.testClock && options.environment !== 'test')
  )
    throw new ApplicationError('INTERNAL_ERROR');
  if (!options.connection.db || options.connection.readyState !== 1) throw unavailable();
  const domain = getEmailDomain(options.email);
  const time = () => {
    if (!options.testClock) return '$$NOW';
    const sampled = options.testClock();
    if (!validTime(sampled)) throw unavailable();
    return { $literal: sampled };
  };
  const collection = options.connection.db.collection('institutions');
  const rows = await collection
    .aggregate(
      [
        { $match: { _id: options.institutionId } },
        { $project: projection },
        { $set: { observedAt: time() } },
      ],
      { session: options.session, maxTimeMS: 5000 },
    )
    .toArray();
  const parsed = factsSchema.safeParse(rows[0]);
  if (!parsed.success) throw unavailable();
  const row = parsed.data;
  if (
    !row._id.equals(options.institutionId) ||
    row.observedAt < options.verifiedAt ||
    JSON.stringify(row.emailDomains) !== JSON.stringify(rows[0].emailDomains) ||
    !row.emailDomains.includes(domain)
  )
    throw unavailable();
  if (!row.registrationEnabled) throw new ApplicationError('REGISTRATION_UNAVAILABLE');
  if (
    row.registrationMutationVersion !== undefined &&
    row.registrationMutationVersion >= maximumVersion
  )
    throw unavailable();
  const at = time();
  const updated = await collection.findOneAndUpdate(
    {
      _id: row._id,
      registrationEnabled: true,
      emailDomains: domain,
      registrationMutationVersion:
        row.registrationMutationVersion === undefined
          ? { $exists: false }
          : row.registrationMutationVersion,
      $expr: { $gte: [at, row.observedAt] },
    },
    { $inc: { registrationMutationVersion: 1 } },
    {
      session: options.session,
      returnDocument: 'after',
      projection: { ...projection, observedAt: at },
      maxTimeMS: 5000,
    },
  );
  if (!updated) throw new RateLimitStorageError(true);
  const result = factsSchema.safeParse(updated);
  if (
    !result.success ||
    result.data.registrationMutationVersion !== (row.registrationMutationVersion ?? 0) + 1 ||
    !result.data._id.equals(row._id) ||
    !result.data.registrationEnabled ||
    JSON.stringify(result.data.emailDomains) !== JSON.stringify(row.emailDomains) ||
    result.data.observedAt < row.observedAt
  )
    throw unavailable();
  return { observedAt: result.data.observedAt };
}
