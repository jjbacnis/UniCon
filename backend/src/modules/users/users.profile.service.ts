/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Applies self-profile leaf patches under current transactional authority without changing Sessions.
 */
import { Types, type ClientSession, type Connection } from 'mongoose';
import { isDeepStrictEqual } from 'node:util';
import type { createAccessTokens, AccessClaims } from '../auth/access-token';
import type { createTransactionCoordinator } from '../../shared/database/transaction-coordinator';
import { ApplicationError } from '../../shared/errors';
import { RateLimitStorageError } from '../../shared/rate-limit/mongo-rate-limit.store';
import { lockUserForSessionMutation } from './users.session-fence';
import { sessionAccountProjection, validateSessionAccount } from './users.auth-facts';
import {
  parseSessionAuthorization,
  requireSessionAccountScope,
  sessionAuthProjection,
} from '../sessions/sessions.auth-facts';
import { createOnboardingProfile } from './users.onboarding';
import { toSelfProfileDTO } from './users.profile.dto';
import { assertProfileBirthdayAt, patchSelfProfileBodySchema } from './users.profile.validation';

export function createProfileManagement(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  tokens: Pick<ReturnType<typeof createAccessTokens>, 'verify' | 'assertTime'>;
  transactions: ReturnType<typeof createTransactionCoordinator>;
  testClock?: () => Date;
}) {
  if (options.testClock && options.environment !== 'test')
    throw new ApplicationError('INTERNAL_ERROR');
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const profile = createOnboardingProfile(options);
  async function patch(input: unknown, rawBearer: unknown) {
    const parsed = patchSelfProfileBodySchema.safeParse(input);
    if (!parsed.success) throw new ApplicationError('VALIDATION_ERROR');
    // Only the cryptographic verifier can supply authority; callers pass the original raw token.
    const claims = options.tokens.verify(rawBearer);
    let lastObserved = -1;
    const observe = (at: Date) => {
      if (!Number.isFinite(at.getTime()) || at.getTime() < 0 || at.getTime() < lastObserved)
        throw unavailable();
      lastObserved = at.getTime();
      return at;
    };
    const time = () => (options.testClock ? { $literal: observe(options.testClock()) } : '$$NOW');
    try {
      const database = options.connection.db;
      if (!database || options.connection.readyState !== 1) throw unavailable();
      const users = database.collection('users');
      const sessions = database.collection('sessions');
      async function authorize(session: ClientSession, identity: AccessClaims) {
        const rows = await sessions
          .aggregate(
            [
              { $match: { _id: new Types.ObjectId(identity.sid) } },
              { $project: sessionAuthProjection },
              { $set: { observedAt: time() } },
            ],
            { session, maxTimeMS: 5000 },
          )
          .toArray();
        if (!rows[0]) throw new ApplicationError('SESSION_EXPIRED');
        const current = parseSessionAuthorization(rows[0], identity);
        observe(current.now);
        const source = await users.findOne(
          { _id: new Types.ObjectId(identity.sub) },
          {
            session,
            projection: sessionAccountProjection,
            maxTimeMS: 5000,
          },
        );
        const account = validateSessionAccount(
          source,
          new Types.ObjectId(identity.sub),
          current.now,
        );
        requireSessionAccountScope(current.session, account);
        options.tokens.assertTime(identity, current.now);
        if (current.session.scope !== 'full') throw new ApplicationError('ONBOARDING_REQUIRED');
        return current;
      }
      return await options.transactions.withTransaction(async (session) => {
        const locked = await lockUserForSessionMutation({
          connection: options.connection,
          session,
          userId: new Types.ObjectId(claims.sub),
          environment: options.environment,
          testTime: options.testClock ? observe(options.testClock()) : undefined,
        });
        observe(locked.observedAt);
        const current = await authorize(session, claims);
        const facts = await profile.read(session, locked.user._id, current.now);
        const institution = await database.collection('institutions').findOne(
          { _id: facts.institutionId },
          {
            session,
            projection: { _id: 1, name: 1, shortName: 1, slug: 1 },
            maxTimeMS: 5000,
          },
        );
        const before = toSelfProfileDTO(facts, institution);
        const body = parsed.data;
        const next = {
          ...facts,
          firstName: body.firstName ?? facts.firstName,
          ...('lastName' in body
            ? { lastName: body.lastName === null ? undefined : body.lastName }
            : {}),
          birthday: body.birthday === undefined ? before.birthday : body.birthday,
          bio: body.bio === undefined ? before.bio : body.bio,
          education: { ...before.education, ...body.education },
          lifestyle: { ...before.lifestyle, ...body.lifestyle },
          privacy: {
            ...before.privacy,
            ...body.privacy,
            fields: { ...before.privacy.fields, ...body.privacy?.fields },
          },
        };
        assertProfileBirthdayAt(next.birthday, current.now);
        const result = toSelfProfileDTO(next, institution);
        const changes: Record<string, unknown> = {};
        // Keys come only from this fixed list. Nested groups are complete validated merged values.
        for (const key of [
          'firstName',
          'lastName',
          'birthday',
          'bio',
          'education',
          'lifestyle',
          'privacy',
        ] as const) {
          if (body[key] !== undefined && !isDeepStrictEqual(before[key], result[key]))
            changes[key] =
              key === 'lastName' && body.lastName === null ? '$$REMOVE' : { $literal: result[key] };
        }
        if (Object.keys(changes).length) {
          const at = time();
          const updated = await users.findOneAndUpdate(
            {
              _id: facts._id,
              status: 'active',
              sessionMutationVersion: facts.sessionMutationVersion,
              onboardingCompletedAt: facts.onboardingCompletedAt,
              $expr: {
                $and: [
                  { $gte: [at, current.now] },
                  { $gte: [at, new Date(claims.iat * 1000)] },
                  { $lt: [at, new Date(claims.exp * 1000)] },
                  { $lt: [at, current.session.idleExpiresAt] },
                ],
              },
            },
            [{ $set: { ...changes, updatedAt: at } }],
            {
              session,
              projection: { _id: 1, observedAt: at },
              returnDocument: 'after',
              maxTimeMS: 5000,
            },
          );
          if (!updated) throw new RateLimitStorageError(true);
          if (!(updated.observedAt instanceof Date)) throw unavailable();
          observe(updated.observedAt);
        }
        // This also runs on identical assignments. Any denial aborts the business write and User fence.
        await authorize(session, claims);
        return result;
      });
    } catch (error: unknown) {
      if (error instanceof ApplicationError) throw error;
      throw unavailable();
    }
  }
  return { patch };
}
