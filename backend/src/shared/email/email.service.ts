/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Reserves durable logical sends before post-commit delivery; never stores rendered OTPs or runs a worker.
 */
import mongoose = require('mongoose');
import { Types, type Connection, type ClientSession } from 'mongoose';
import { RateLimitStorageError } from '../rate-limit/mongo-rate-limit.store';
import type { AuthenticationSettings } from '../../config/authentication';
import { normalizeEmail } from '../../modules/users/users.identity';
import { ApplicationError } from '../errors';
import type { createRateLimitService, ReservationRequest } from '../rate-limit/rate-limit.service';
import {
  createAuthenticationRateLimitPolicies,
  parsePolicy,
} from '../rate-limit/rate-limit.policies';
import type { EmailAdapter, DeliveryOutcome } from './email-adapter';
import { createFakeEmailAdapter } from './fake-email-adapter';
import { createResendEmailAdapter } from './resend-email-adapter';
import { renderEmail, templateVersion, securityDetailsSchema } from './email.templates';
import { checkedLogoUrl } from './email.layout';
import {
  deliveriesCollection,
  securityEventsCollection,
  deliverySchema,
  verifyEmailIndexes,
  type EmailDelivery,
  type DeliveryContent,
  type SecurityEvent,
} from './email-delivery.model';
export function selectEmailAdapter(
  environment: 'development' | 'test' | 'production',
  settings: AuthenticationSettings['email'],
): EmailAdapter {
  if (settings.adapter === 'fake') return createFakeEmailAdapter(environment).adapter;
  if (environment === 'test' || !settings.apiKey) throw new ApplicationError('INTERNAL_ERROR');
  return createResendEmailAdapter({
    apiKey: settings.apiKey,
    timeoutMs: settings.timeoutMs,
    maxRetries: settings.maxRetries,
  });
}
export function createEmailService(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  settings: AuthenticationSettings['email'];
  policies: AuthenticationSettings['policies'];
  rateLimits: ReturnType<typeof createRateLimitService>;
  adapter: EmailAdapter;
  resolveOtpCode: (delivery: Readonly<EmailDelivery>) => Promise<string>;
  testClock?: () => Date;
}) {
  if (
    (options.testClock && options.environment !== 'test') ||
    (options.environment === 'production' &&
      (options.adapter.kind !== 'resend' || options.settings.adapter !== 'resend')) ||
    (options.environment === 'test' && options.adapter.kind !== 'fake')
  )
    throw new ApplicationError('INTERNAL_ERROR');
  const limits = createAuthenticationRateLimitPolicies(options.policies);
  const unavailable = () => new ApplicationError('EMAIL_DELIVERY_UNAVAILABLE');
  const db = () => {
    if (!options.connection.db || options.connection.readyState !== 1) throw unavailable();
    return options.connection.db;
  };
  let readiness: Promise<void> | undefined;
  const ready = async () => {
    if (!readiness)
      readiness = verifyEmailIndexes(options.connection).catch(() => {
        readiness = undefined;
        throw unavailable();
      });
    await readiness;
    await options.rateLimits.ready();
  };
  const requireTransaction = (session: ClientSession) => {
    if (!session.inTransaction()) throw new ApplicationError('INTERNAL_ERROR');
  };
  const global = { kind: 'global', value: 'application' } as const;
  const total: ReservationRequest[] = [
    limits.emailHourly,
    limits.emailDaily,
    limits.emailMonthly,
  ].map((policy) => ({ policy, subject: global }));
  async function reserveBudgetsInTransaction(
    session: ClientSession,
    kind: DeliveryContent['kind'],
    subject: string,
    additionalRequests: readonly ReservationRequest[] = [],
  ): Promise<Date> {
    requireTransaction(session);
    await ready();
    const extra: ReservationRequest[] =
      kind === 'otp'
        ? [
            ...[limits.otpHourly, limits.otpDaily, limits.otpMonthly].map((policy) => ({
              policy,
              subject: global,
            })),
            { policy: limits.otpSendingEmail, subject: { kind: 'email', value: subject } },
          ]
        : [{ policy: limits.securitySendingUser, subject: { kind: 'user', value: subject } }];
    return options.rateLimits.reserveInTransaction(session, [
      ...additionalRequests,
      ...total,
      ...extra,
    ]);
  }
  async function recordInTransaction(
    session: ClientSession,
    input: { to: string; content: DeliveryContent; reservedAt: Date; id?: string },
  ): Promise<string> {
    requireTransaction(session);
    await ready();
    if (!options.settings.from || !options.settings.logoUrl) throw unavailable();
    const at = input.reservedAt;
    const sendBefore = new Date(
      Math.min(
        at.getTime() + 3600000,
        input.content.kind === 'otp' ? input.content.expiresAt.getTime() : Infinity,
      ),
    );
    if (!Number.isFinite(at.getTime()) || sendBefore <= at) throw unavailable();
    const row = deliverySchema.safeParse({
      _id: input.id ?? new Types.ObjectId().toHexString(),
      attemptKey:
        input.content.kind === 'otp'
          ? `otp:${input.content.challengeId}:${input.content.resendNumber}`
          : `security:${input.content.securityEventId}`,
      to: normalizeEmail(input.to),
      from: normalizeEmail(options.settings.from),
      logoUrl: checkedLogoUrl(options.settings.logoUrl),
      templateVersion,
      content: input.content,
      reservedAt: at,
      sendBefore,
      cleanupAt: new Date(at.getTime() + options.policies.operationalRetentionDays * 86400000),
      status: 'reserved',
    });
    if (!row.success) throw unavailable();
    await db().collection<EmailDelivery>(deliveriesCollection).insertOne(row.data, { session });
    return row.data._id;
  }
  async function deliver(
    id: string,
  ): Promise<DeliveryOutcome | { status: 'suppressed' | 'sending' }> {
    await ready();
    if (!/^[a-f0-9]{24}$/.test(id)) throw unavailable();
    const now = options.testClock?.();
    // Claim is outside the business transaction: only a committed reserved row can be claimed.
    const row = await db()
      .collection<EmailDelivery>(deliveriesCollection)
      .findOneAndUpdate(
        { _id: id, status: 'reserved', templateVersion },
        [{ $set: { status: 'sending', claimedAt: now ? { $literal: now } : '$$NOW' } }],
        { returnDocument: 'after', maxTimeMS: 5000 },
      );
    if (!row) {
      const existing = await db()
        .collection<EmailDelivery>(deliveriesCollection)
        .findOne({ _id: id }, { maxTimeMS: 5000 });
      if (!existing) throw unavailable();
      const parsed = deliverySchema.safeParse(existing);
      if (!parsed.success) throw unavailable();
      if (parsed.data.status === 'accepted' && parsed.data.providerId)
        return { status: 'accepted', providerId: parsed.data.providerId };
      if (parsed.data.status === 'failed' || parsed.data.status === 'unknown')
        return {
          status: parsed.data.status,
          reason:
            parsed.data.reason === 'expired' ? 'admission' : (parsed.data.reason ?? 'provider'),
        };
      return { status: parsed.data.status === 'sending' ? 'sending' : 'suppressed' };
    }
    const parsed = deliverySchema.safeParse(row);
    if (!parsed.success) throw unavailable();
    const delivery = parsed.data;
    const claimedAt = delivery.claimedAt;
    if (!claimedAt || claimedAt < delivery.reservedAt) throw unavailable();
    let outcome: DeliveryOutcome | { status: 'suppressed'; reason: 'expired' };
    if (claimedAt >= delivery.sendBefore) outcome = { status: 'suppressed', reason: 'expired' };
    else {
      try {
        const content = delivery.content;
        const input =
          content.kind === 'otp'
            ? {
                kind: 'otp' as const,
                code: await options.resolveOtpCode(delivery),
                lifetimeSeconds:
                  (content.expiresAt.getTime() - content.challengeCreatedAt.getTime()) / 1000,
              }
            : content;
        const rendered = renderEmail(input, delivery.logoUrl, delivery.templateVersion);
        outcome = await options.adapter
          .send({ from: delivery.from, to: delivery.to, ...rendered }, id, async () => {
            const admission = await options.rateLimits.reserve([
              {
                policy: parsePolicy({
                  id: 'email.provider-http',
                  algorithm: 'gcra',
                  requests: options.settings.httpRequestsPerSecond,
                  periodMs: 1000,
                  burst: 1,
                }),
                subject: global,
              },
            ]);
            return admission.allowed && admission.reservedAt < delivery.sendBefore;
          })
          .catch((): DeliveryOutcome => ({ status: 'unknown', reason: 'transport' }));
      } catch {
        outcome = { status: 'failed', reason: 'render' };
      }
    }
    // Persist only bounded categories. A crash/failed write leaves sending/unknown, never an automatic resend.
    await db()
      .collection<EmailDelivery>(deliveriesCollection)
      .updateOne({ _id: id, status: 'sending' }, [
        {
          $set: {
            ...outcome,
            completedAt: options.testClock ? { $literal: options.testClock() } : '$$NOW',
          },
        },
      ]);
    return outcome;
  }
  async function recordSecurityEventInTransaction(
    session: ClientSession,
    input: {
      userId: string;
      sessionId: string;
      to: string;
      kind: SecurityEvent['kind'];
      occurredAt: Date;
      browser: string;
      os: string;
    },
  ): Promise<string> {
    requireTransaction(session);
    await ready();
    if (
      !/^[a-f0-9]{24}$/.test(input.userId) ||
      !/^[a-f0-9]{24}$/.test(input.sessionId) ||
      !['newSignIn', 'sessionCompromise'].includes(input.kind)
    )
      throw unavailable();
    const safe = securityDetailsSchema.safeParse({
      occurredAt: input.occurredAt.toISOString(),
      browser: input.browser,
      os: input.os,
    });
    if (!safe.success) throw unavailable();
    const existing = await db()
      .collection<SecurityEvent>(securityEventsCollection)
      .findOne({ sessionId: input.sessionId, kind: input.kind }, { session });
    if (existing) {
      if (existing.userId !== input.userId) throw unavailable();
      return existing._id;
    }
    const event: SecurityEvent = {
      userId: input.userId,
      sessionId: input.sessionId,
      kind: input.kind,
      occurredAt: input.occurredAt,
      to: normalizeEmail(input.to),
      browser: safe.data.browser,
      os: safe.data.os,
      _id: new Types.ObjectId().toHexString(),
      category: 'Security',
      emailState: 'pending',
      cleanupAt: new Date(
        input.occurredAt.getTime() + options.policies.operationalRetentionDays * 86400000,
      ),
    };
    try {
      await db().collection<SecurityEvent>(securityEventsCollection).insertOne(event, { session });
    } catch (error: unknown) {
      if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000)
        throw new RateLimitStorageError(true);
      throw error;
    }
    return event._id;
  }
  async function sendSecurityEvent(id: string): Promise<{ status: string }> {
    // Always best effort after authentication/revocation commit; failure never undoes that operation.
    try {
      if (!/^[a-f0-9]{24}$/.test(id)) throw unavailable();
      const deliveryId = await options.rateLimits.withTransaction(async (session) => {
        const event = await db()
          .collection<SecurityEvent>(securityEventsCollection)
          .findOne({ _id: id }, { session });
        if (!event) throw unavailable();
        if (event.emailState !== 'pending') return event.emailDeliveryId;
        const at = await reserveBudgetsInTransaction(session, event.kind, event.userId);
        if (at < event.occurredAt || at >= event.cleanupAt) throw unavailable();
        const target = await recordInTransaction(session, {
          id,
          to: event.to,
          reservedAt: at,
          content: {
            kind: event.kind,
            securityEventId: id,
            occurredAt: event.occurredAt.toISOString(),
            browser: event.browser,
            os: event.os,
          },
        });
        const result = await db()
          .collection<SecurityEvent>(securityEventsCollection)
          .updateOne(
            { _id: id, emailState: 'pending' },
            { $set: { emailState: 'reserved', emailDeliveryId: target } },
            { session },
          );
        if (result.matchedCount !== 1) throw unavailable();
        return target;
      });
      return deliveryId ? await deliver(deliveryId) : { status: 'suppressed' };
    } catch (error: unknown) {
      if (error instanceof ApplicationError && error.errorCode === 'RATE_LIMIT_EXCEEDED') {
        try {
          await db()
            .collection<SecurityEvent>(securityEventsCollection)
            .updateOne({ _id: id, emailState: 'pending' }, { $set: { emailState: 'suppressed' } });
          return { status: 'suppressed' };
        } catch {
          return { status: 'unknown' };
        }
      }
      // Do not mark suppressed after ambiguous commit: reservation may have committed. Never refund.
      return { status: 'unknown' };
    }
  }
  return {
    ready,
    reserveBudgetsInTransaction,
    recordInTransaction,
    deliver,
    recordSecurityEventInTransaction,
    sendSecurityEvent,
  };
}
