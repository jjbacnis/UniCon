/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Reads canonical profile facts and completes a fenced User inside the caller-owned transaction.
 */
import { Types, type ClientSession, type Connection } from 'mongoose';
import { z } from 'zod';
import { ApplicationError } from '../../shared/errors';
import { RateLimitStorageError } from '../../shared/rate-limit/mongo-rate-limit.store';
import { normalizedEmailSchema } from './users.identity';
import {
  firstCompletionBodySchema,
  profileNameSchema,
  profilePrivacyDefaults,
  selfProfileFieldsSchema,
  type FirstCompletionInput,
} from './users.profile.validation';
const name = z.string().refine((value) => profileNameSchema.safeParse(value).data === value);
const factsSchema = z.object({
  _id: z.instanceof(Types.ObjectId),
  email: normalizedEmailSchema,
  institutionId: z.instanceof(Types.ObjectId),
  emailVerifiedAt: z.date(),
  onboardingCompletedAt: z.date().nullable(),
  status: z.literal('active'),
  admin: z.boolean(),
  sessionMutationVersion: z
    .number()
    .int()
    .min(1)
    .max(Number.MAX_SAFE_INTEGER - 1),
  firstName: name.optional(),
  lastName: name.optional(),
  avatarUrl: z.url().optional(),
  ...selfProfileFieldsSchema.partial().shape,
});
export type OnboardingProfileFacts = z.output<typeof factsSchema>;
const projection = Object.freeze({
  _id: 1,
  email: 1,
  institutionId: 1,
  emailVerifiedAt: 1,
  onboardingCompletedAt: 1,
  status: 1,
  admin: 1,
  sessionMutationVersion: 1,
  firstName: 1,
  lastName: 1,
  avatarUrl: 1,
  birthday: 1,
  bio: 1,
  education: 1,
  lifestyle: 1,
  privacy: 1,
});
export function createOnboardingProfile(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  testClock?: () => Date;
}) {
  if (options.testClock && options.environment !== 'test')
    throw new ApplicationError('INTERNAL_ERROR');
  const collection = (session: ClientSession) => {
    if (!session.inTransaction() || !options.connection.db)
      throw new ApplicationError('INTERNAL_ERROR');
    return options.connection.db.collection('users');
  };
  return {
    async read(session: ClientSession, userId: Types.ObjectId, now: Date) {
      const source = await collection(session).findOne(
        { _id: userId },
        { session, projection, maxTimeMS: 5000 },
      );
      const parsed = factsSchema.safeParse(source);
      if (
        !parsed.success ||
        parsed.data.email !== source?.email ||
        parsed.data.emailVerifiedAt.getTime() < 0 ||
        parsed.data.emailVerifiedAt > now ||
        (parsed.data.birthday !== undefined &&
          parsed.data.birthday !== null &&
          parsed.data.birthday > now.toISOString().slice(0, 10)) ||
        (parsed.data.onboardingCompletedAt !== null &&
          (parsed.data.onboardingCompletedAt < parsed.data.emailVerifiedAt ||
            parsed.data.onboardingCompletedAt > now ||
            !parsed.data.firstName))
      )
        throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
      return parsed.data;
    },
    async completeFirst(
      session: ClientSession,
      facts: OnboardingProfileFacts,
      input: FirstCompletionInput,
      observedAt: Date,
    ) {
      // Revalidate the narrow internal write API; request objects are never Mongo update objects.
      const parsed = firstCompletionBodySchema.safeParse(input);
      if (!parsed.success) throw new ApplicationError('VALIDATION_ERROR');
      const body = parsed.data;
      if (facts.onboardingCompletedAt !== null) throw new ApplicationError('INTERNAL_ERROR');
      const sampled = options.testClock?.();
      const at = sampled ? { $literal: sampled } : '$$NOW';
      const updated = await collection(session).findOneAndUpdate(
        {
          _id: facts._id,
          status: 'active',
          onboardingCompletedAt: null,
          sessionMutationVersion: facts.sessionMutationVersion,
          $expr: { $and: [{ $gte: [at, observedAt] }, { $gte: [at, '$emailVerifiedAt'] }] },
        },
        [
          {
            $set: {
              firstName: { $literal: body.firstName },
              ...(body.lastName === undefined
                ? {}
                : { lastName: body.lastName === null ? '$$REMOVE' : { $literal: body.lastName } }),
              birthday: { $literal: facts.birthday === undefined ? null : facts.birthday },
              bio: { $literal: facts.bio === undefined ? null : facts.bio },
              education: {
                $literal:
                  facts.education === undefined
                    ? { program: null, semester: null, expectedGraduation: null }
                    : facts.education,
              },
              lifestyle: {
                $literal:
                  facts.lifestyle === undefined
                    ? { homeCountry: null, city: null, housing: null, languages: null }
                    : facts.lifestyle,
              },
              privacy: {
                $literal: facts.privacy === undefined ? profilePrivacyDefaults : facts.privacy,
              },
              onboardingCompletedAt: at,
              updatedAt: at,
            },
          },
        ],
        {
          session,
          projection: { _id: 1, onboardingCompletedAt: 1 },
          returnDocument: 'after',
          maxTimeMS: 5000,
        },
      );
      if (!updated) throw new RateLimitStorageError(true);
      const completedAt = updated.onboardingCompletedAt;
      if (
        !(completedAt instanceof Date) ||
        !Number.isFinite(completedAt.getTime()) ||
        completedAt < observedAt
      )
        throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
      return completedAt;
    },
  };
}
