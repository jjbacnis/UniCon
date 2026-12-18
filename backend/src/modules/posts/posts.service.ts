/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Creates independent private Posts under current full-Session authority and reads only the owner scope.
 */

import { Types, type ClientSession, type Connection } from 'mongoose';
import { z } from 'zod';
import Post = require('./posts.model');
import {
  createPublicationEvent,
  ownEventProjection,
  toOwnEventPreview,
} from '../events/events.publication';
import { postBodySchema } from './posts.validation';
import { toOwnPostDTO } from './posts.dto';
import { ApplicationError } from '../../shared/errors';
import type { createAccessTokens, AccessClaims } from '../auth/access-token';
import type { createTransactionCoordinator } from '../../shared/database/transaction-coordinator';
import { lockUserForSessionMutation } from '../users/users.session-fence';
import { sessionAccountProjection, validateSessionAccount } from '../users/users.auth-facts';
import { getEmailDomain } from '../users/users.identity';
import {
  parseSessionAuthorization,
  requireSessionAccountScope,
  sessionAuthProjection,
} from '../sessions/sessions.auth-facts';

export function createPostsService(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  tokens: Pick<ReturnType<typeof createAccessTokens>, 'verify' | 'assertTime'>;
  transactions: ReturnType<typeof createTransactionCoordinator>;
}) {
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  function database() {
    if (!options.connection.db || options.connection.readyState !== 1) throw unavailable();
    return options.connection.db;
  }
  async function authorize(session: ClientSession, claims: AccessClaims) {
    const db = database();
    const rows = await db
      .collection('sessions')
      .aggregate(
        [
          { $match: { _id: new Types.ObjectId(claims.sid) } },
          { $project: sessionAuthProjection },
          { $set: { observedAt: '$$NOW' } },
        ],
        { session, maxTimeMS: 5000 },
      )
      .toArray();
    if (!rows[0]) throw new ApplicationError('SESSION_EXPIRED');
    const current = parseSessionAuthorization(rows[0], claims);
    options.tokens.assertTime(claims, current.now);
    const user = await db.collection('users').findOne(
      { _id: new Types.ObjectId(claims.sub) },
      {
        session,
        maxTimeMS: 5000,
        projection: { ...sessionAccountProjection, institutionId: 1, firstName: 1 },
      },
    );
    if (!user) throw new ApplicationError('ACCOUNT_UNAVAILABLE');
    const account = validateSessionAccount(
      {
        _id: user._id,
        email: user.email,
        status: user.status,
        admin: user.admin,
        onboardingCompletedAt: user.onboardingCompletedAt,
      },
      new Types.ObjectId(claims.sub),
      current.now,
    );
    requireSessionAccountScope(current.session, account);
    if (current.session.scope !== 'full') throw new ApplicationError('ONBOARDING_REQUIRED');
    const identity = z
      .strictObject({
        institutionId: z.instanceof(Types.ObjectId),
        firstName: z
          .string()
          .min(1)
          .max(80)
          .refine((value) => value === value.trim() && !/[\p{Cc}\p{Cf}]/u.test(value)),
      })
      .safeParse({ institutionId: user.institutionId, firstName: user.firstName });
    if (!identity.success) throw unavailable();
    const institution = await db
      .collection('institutions')
      .findOne(
        { _id: identity.data.institutionId },
        { session, projection: { emailDomains: 1 }, maxTimeMS: 5000 },
      );
    const domains = z.array(z.string().min(1)).safeParse(institution?.emailDomains);
    if (!domains.success || !domains.data.includes(getEmailDomain(account.actor.email)))
      throw unavailable();
    return {
      userId: new Types.ObjectId(claims.sub),
      institutionId: identity.data.institutionId,
      firstName: identity.data.firstName,
      now: current.now,
    };
  }
  async function create(input: unknown, rawBearer: unknown) {
    const parsed = postBodySchema.safeParse(input);
    if (!parsed.success) throw new ApplicationError('VALIDATION_ERROR');
    const claims = options.tokens.verify(rawBearer);
    return options.transactions.withTransaction(async (session) => {
      await lockUserForSessionMutation({
        connection: options.connection,
        environment: options.environment,
        session,
        userId: new Types.ObjectId(claims.sub),
      });
      const identity = await authorize(session, claims);
      const event = parsed.data.event
        ? await createPublicationEvent({
            connection: options.connection,
            session,
            identity,
            input: parsed.data.event,
            description: parsed.data.content,
          })
        : undefined;
      // Model validation and writes use the same connection and transaction as authorization.
      const model = options.connection.models.Post ?? options.connection.model('Post', Post.schema);
      const post = new model({
        authorId: identity.userId,
        institutionId: identity.institutionId,
        visibility: 'onlyMe',
        ...(event ? { eventId: new Types.ObjectId(event.id) } : {}),
        content: parsed.data.content,
        createdAt: identity.now,
      });
      await post.save({ session });
      const final = await authorize(session, claims);
      if (final.now < identity.now) throw unavailable();
      return toOwnPostDTO(
        {
          _id: post._id,
          content: parsed.data.content,
          createdAt: identity.now,
          ...(event ? { eventId: new Types.ObjectId(event.id) } : {}),
        },
        final.firstName,
        event,
      );
    });
  }
  async function listOwn(rawBearer: unknown) {
    const claims = options.tokens.verify(rawBearer);
    return options.transactions.withTransaction(async (session) => {
      const identity = await authorize(session, claims);
      // Intersect author, verified institution and explicit private visibility. No foreign author/profile joins.
      const posts = await database()
        .collection('posts')
        .find(
          {
            authorId: identity.userId,
            institutionId: identity.institutionId,
            visibility: 'onlyMe',
          },
          {
            session,
            projection: { _id: 1, content: 1, createdAt: 1, eventId: 1 },
            maxTimeMS: 5000,
          },
        )
        .sort({ createdAt: -1, _id: -1 })
        .limit(50)
        .toArray();
      const eventIds = posts.flatMap((post) => {
        if (post.eventId === undefined) return [];
        if (!(post.eventId instanceof Types.ObjectId)) throw unavailable();
        return [post.eventId];
      });
      // Resolve the Event independently under the same owner/institution/private snapshot.
      // A missing/ineligible link contributes no Event fields or identifier to the response.
      const events = eventIds.length
        ? await database()
            .collection('events')
            .find(
              {
                _id: { $in: eventIds },
                createdBy: identity.userId,
                institutionId: identity.institutionId,
                visibility: 'onlyMe',
              },
              { session, projection: ownEventProjection, maxTimeMS: 5000 },
            )
            .toArray()
        : [];
      const previews = new Map(
        events.map((event) => {
          const preview = toOwnEventPreview(event);
          return [preview.id, preview];
        }),
      );
      const final = await authorize(session, claims);
      if (final.now < identity.now) throw unavailable();
      return posts.map((post) =>
        toOwnPostDTO(
          post,
          final.firstName,
          post.eventId instanceof Types.ObjectId
            ? previews.get(post.eventId.toHexString())
            : undefined,
        ),
      );
    });
  }
  return { create, listOwn };
}
