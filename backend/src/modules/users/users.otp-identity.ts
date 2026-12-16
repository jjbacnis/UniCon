/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Resolves proven institutional identities and prepares attempt-bound provisioning; no production User insert is supplied.
 */
import mongoose = require('mongoose');
import { Types, type ClientSession, type Connection } from 'mongoose';
import { z } from 'zod';
import { ApplicationError } from '../../shared/errors';
import { captureTransactionAttempt } from '../../shared/database/transaction-attempt';
import { RateLimitStorageError } from '../../shared/rate-limit/mongo-rate-limit.store';
import { normalizedEmailSchema, getEmailDomain } from './users.identity';
import { createInstitutionSchema } from '../institutions/institutions.validation';
import { lockInstitutionForRegistration } from '../institutions/institutions.registration-fence';
const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
const inputSchema = z.strictObject({
  email: normalizedEmailSchema,
  institutionId: z.string().regex(/^[a-f0-9]{24}$/),
  verifiedAt: z.date().refine((date) => date.getTime() >= 0),
});
const identityProjection = Object.freeze({
  _id: 1,
  email: 1,
  institutionId: 1,
  emailVerifiedAt: 1,
});
const identitySchema = z.strictObject({
  _id: z.instanceof(Types.ObjectId),
  email: normalizedEmailSchema,
  institutionId: z.instanceof(Types.ObjectId),
  emailVerifiedAt: z.date(),
});
const institutionProjection = Object.freeze({ _id: 1, emailDomains: 1, registrationEnabled: 1 });
const institutionSchema = z.strictObject({
  _id: z.instanceof(Types.ObjectId),
  emailDomains: createInstitutionSchema.shape.emailDomains,
  registrationEnabled: z.boolean(),
});
const provisionProjection = Object.freeze({
  ...identityProjection,
  status: 1,
  admin: 1,
  onboardingCompletedAt: 1,
  sessionMutationVersion: 1,
});
const provisionSchema = identitySchema.extend({
  status: z.literal('active'),
  admin: z.literal(false),
  onboardingCompletedAt: z.null(),
  sessionMutationVersion: z.literal(0),
});
export interface NewOtpUser {
  readonly userId: string;
  readonly email: string;
  readonly institutionId: string;
  readonly emailVerifiedAt: Date;
  readonly status: 'active';
  readonly admin: false;
  readonly onboardingCompletedAt: null;
  readonly sessionMutationVersion: 0;
}
export type OtpIdentityResolution =
  | { readonly kind: 'existing'; readonly userId: string }
  | {
      readonly kind: 'prepared';
      readonly userId: string;
      readonly provisionNewUser: (session: ClientSession) => Promise<void>;
    };
export function createOtpIdentityResolver(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  insertUser: (draft: Readonly<NewOtpUser>, session: ClientSession) => Promise<void>;
  testClock?: () => Date;
}) {
  if (
    typeof options.insertUser !== 'function' ||
    (options.testClock && options.environment !== 'test')
  )
    throw new ApplicationError('INTERNAL_ERROR');
  const db = () => {
    if (!options.connection.db || options.connection.readyState !== 1) throw unavailable();
    return options.connection.db;
  };
  let readiness: Promise<void> | undefined;
  async function verifyIndexes() {
    for (const [collection, field] of [
      ['users', 'email'],
      ['institutions', 'emailDomains'],
    ]) {
      const indexes = await db().collection(collection).listIndexes().toArray();
      if (
        !indexes.some(
          (index) =>
            Object.keys(index.key).length === 1 &&
            index.key[field] === 1 &&
            index.unique === true &&
            !index.sparse &&
            !index.partialFilterExpression &&
            (!index.collation || index.collation.locale === 'simple'),
        )
      )
        throw unavailable();
    }
  }
  async function ready() {
    if (!readiness)
      readiness = verifyIndexes().catch(() => {
        readiness = undefined;
        throw unavailable();
      });
    await readiness;
  }
  async function resolveInTransaction(
    session: ClientSession,
    input: unknown,
  ): Promise<OtpIdentityResolution> {
    if (!session.inTransaction()) throw new ApplicationError('INTERNAL_ERROR');
    const attempt = captureTransactionAttempt(session);
    const requireAttempt = (supplied: ClientSession) => attempt.assert(supplied);
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) throw new ApplicationError('VALIDATION_ERROR');
    const email = parsed.data.email,
      institutionId = parsed.data.institutionId;
    const verifiedAtMs = parsed.data.verifiedAt.getTime();
    await ready();
    requireAttempt(session);
    const existing = await db()
      .collection('users')
      .findOne({ email }, { session, projection: identityProjection, maxTimeMS: 5000 });
    requireAttempt(session);
    if (existing) {
      const facts = identitySchema.safeParse(existing);
      if (
        !facts.success ||
        facts.data.email !== existing.email ||
        facts.data.email !== email ||
        facts.data.institutionId.toHexString() !== institutionId ||
        facts.data.emailVerifiedAt.getTime() < 0 ||
        facts.data.emailVerifiedAt.getTime() > verifiedAtMs
      )
        throw unavailable();
      // Existing login revalidates current identity ownership read-only; disabled registration is allowed.
      const institution = await db()
        .collection('institutions')
        .findOne(
          { _id: facts.data.institutionId },
          { session, projection: institutionProjection, maxTimeMS: 5000 },
        );
      requireAttempt(session);
      const currentInstitution = institutionSchema.safeParse(institution);
      if (
        !currentInstitution.success ||
        currentInstitution.data._id.toHexString() !== institutionId ||
        JSON.stringify(currentInstitution.data.emailDomains) !==
          JSON.stringify(institution?.emailDomains) ||
        !currentInstitution.data.emailDomains.includes(getEmailDomain(email))
      )
        throw unavailable();
      return Object.freeze({ kind: 'existing', userId: facts.data._id.toHexString() });
    }
    const userId = new Types.ObjectId().toHexString();
    let invoked = false;
    const provisionNewUser = async (supplied: ClientSession): Promise<void> => {
      try {
        requireAttempt(supplied);
        if (invoked) throw new ApplicationError('INTERNAL_ERROR');
        invoked = true;
        const locked = await lockInstitutionForRegistration({
          connection: options.connection,
          session,
          institutionId: new Types.ObjectId(institutionId),
          email,
          verifiedAt: new Date(verifiedAtMs),
          environment: options.environment,
          testClock: options.testClock,
        });
        requireAttempt(supplied);
        // Only this injected operation may insert. No production schema bypass/default adapter exists.
        await options.insertUser(
          Object.freeze({
            userId,
            email,
            institutionId,
            emailVerifiedAt: new Date(verifiedAtMs),
            status: 'active' as const,
            admin: false as const,
            onboardingCompletedAt: null,
            sessionMutationVersion: 0 as const,
          }),
          session,
        );
        requireAttempt(supplied);
        const inserted = await db()
          .collection('users')
          .findOne(
            { _id: new Types.ObjectId(userId) },
            {
              session,
              projection: provisionProjection,
              maxTimeMS: 5000,
            },
          );
        requireAttempt(supplied);
        const facts = provisionSchema.safeParse(inserted);
        if (
          !facts.success ||
          facts.data._id.toHexString() !== userId ||
          facts.data.email !== inserted?.email ||
          facts.data.email !== email ||
          facts.data.institutionId.toHexString() !== institutionId ||
          facts.data.emailVerifiedAt.getTime() !== verifiedAtMs ||
          locked.observedAt.getTime() < verifiedAtMs
        )
          throw unavailable();
      } catch (error: unknown) {
        // Abort only the captured attempt, never an unrelated/new transaction using the same session.
        if (attempt.isCurrent()) {
          try {
            await session.abortTransaction();
          } catch {
            /* The owning coordinator returns no success. */
          }
        }
        if (
          error instanceof mongoose.mongo.MongoServerError &&
          error.code === 11000 &&
          z.strictObject({ email: z.literal(1) }).safeParse(error.keyPattern).success &&
          z.strictObject({ email: z.literal(email) }).safeParse(error.keyValue).success
        )
          throw new RateLimitStorageError(true);
        throw error;
      }
    };
    return Object.freeze({ kind: 'prepared', userId, provisionNewUser });
  }
  return { ready, resolveInTransaction };
}
