/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Composes unmounted OTP/email reservations atomically and sends only after confirmed commit.
 */
import type { Connection, ClientSession } from 'mongoose';
import type { AuthenticationSettings } from '../../config/authentication';
import { RateLimitStorageError } from '../../shared/rate-limit/mongo-rate-limit.store';
import type { createRateLimitService } from '../../shared/rate-limit/rate-limit.service';
import { createAuthenticationRateLimitPolicies } from '../../shared/rate-limit/rate-limit.policies';
import { createEmailService } from '../../shared/email/email.service';
import type { EmailAdapter } from '../../shared/email/email-adapter';
import type { EmailDelivery } from '../../shared/email/email-delivery.model';
import { ApplicationError } from '../../shared/errors';
import { normalizeEmail } from '../users/users.identity';
import { otpCollectionName, type OtpChallenge } from './otp-challenge.model';
import { deriveOtp, otpPurpose, otpSlotId } from './otp-code';
import type { createOtpChallengeService } from './otp-challenge.service';
import { challengeIdSchema } from './otp-auth.validation';
export function createOtpEmailService(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  settings: AuthenticationSettings;
  rateLimits: ReturnType<typeof createRateLimitService>;
  challenges: ReturnType<typeof createOtpChallengeService>;
  adapter: EmailAdapter;
  testClock?: () => Date;
}) {
  const slots = () => {
    if (!options.connection.db) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
    return options.connection.db.collection<OtpChallenge>(otpCollectionName);
  };
  async function resolveOtpCode(delivery: Readonly<EmailDelivery>): Promise<string> {
    const content = delivery.content;
    if (content.kind !== 'otp') throw new ApplicationError('INTERNAL_ERROR');
    const current = await slots().findOne({
      challengeId: content.challengeId,
      email: delivery.to,
      state: 'ACTIVE',
    });
    if (
      !current ||
      current.keyId !== content.keyId ||
      current.institutionId.toHexString() !== content.institutionId ||
      current.createdAt.getTime() !== content.challengeCreatedAt.getTime() ||
      current.expiresAt.getTime() !== content.expiresAt.getTime()
    )
      throw new ApplicationError('EMAIL_DELIVERY_UNAVAILABLE');
    return deriveOtp(
      {
        challengeId: content.challengeId,
        email: delivery.to,
        institutionId: content.institutionId,
        keyId: content.keyId,
        createdAt: content.challengeCreatedAt,
        purpose: otpPurpose,
      },
      options.settings.otpKeys,
    );
  }
  const email = createEmailService({
    connection: options.connection,
    environment: options.environment,
    settings: options.settings.email,
    policies: options.settings.policies,
    rateLimits: options.rateLimits,
    adapter: options.adapter,
    resolveOtpCode,
    testClock: options.testClock,
  });
  const limits = createAuthenticationRateLimitPolicies(options.settings.policies);
  async function record(session: ClientSession, slot: OtpChallenge, at: Date) {
    return email.recordInTransaction(session, {
      to: slot.email,
      reservedAt: at,
      content: {
        kind: 'otp',
        resendNumber: slot.resendCount,
        challengeId: slot.challengeId,
        institutionId: slot.institutionId.toHexString(),
        keyId: slot.keyId,
        challengeCreatedAt: slot.createdAt,
        expiresAt: slot.expiresAt,
      },
    });
  }
  async function finish(result: {
    challenge: { challengeId: string; expiresAt: string; resendAvailableAt: string };
    deliveryId?: string;
  }) {
    if (result.deliveryId) {
      try {
        const outcome = await email.deliver(result.deliveryId);
        if (outcome.status !== 'accepted') throw new ApplicationError('EMAIL_DELIVERY_UNAVAILABLE');
      } catch {
        throw new ApplicationError('EMAIL_DELIVERY_UNAVAILABLE');
      }
    }
    return result.challenge;
  }
  return {
    email,
    async request(input: unknown) {
      await options.challenges.ready();
      await email.ready();
      const address = normalizeEmail(input);
      const result = await options.rateLimits.withTransaction(async (session) => {
        // Read-only classification precedes one globally sorted reservation bundle.
        const sampled = options.testClock?.();
        const rows = await slots()
          .aggregate<OtpChallenge & { observedAt: Date }>(
            [
              {
                $match: {
                  _id: otpSlotId(address, options.settings.rateLimitKey, options.environment),
                },
              },
              { $set: { observedAt: sampled ? { $literal: sampled } : '$$NOW' } },
            ],
            { session, maxTimeMS: 5000 },
          )
          .toArray();
        const previous = rows[0];
        const reuse =
          !!previous && previous.state === 'ACTIVE' && previous.expiresAt > previous.observedAt;
        const requestLimits = [
          { policy: limits.requestCodeEmail, subject: { kind: 'email' as const, value: address } },
        ];
        const at = reuse
          ? await options.rateLimits.reserveInTransaction(session, requestLimits)
          : await email.reserveBudgetsInTransaction(session, 'otp', address, requestLimits);
        const reuseAtReservation =
          !!previous && previous.state === 'ACTIVE' && previous.expiresAt > at;
        if (reuse !== reuseAtReservation) throw new RateLimitStorageError(true);
        const challenge = await options.challenges.requestInTransaction(session, address, at);
        if (reuse) return { challenge };
        const slot = await slots().findOne({ challengeId: challenge.challengeId }, { session });
        if (!slot) throw new ApplicationError('INTERNAL_ERROR');
        return { challenge, deliveryId: await record(session, slot, at) };
      });
      return finish(result);
    },
    async resend(input: unknown) {
      const parsed = challengeIdSchema.safeParse(input);
      if (!parsed.success) throw new ApplicationError('VALIDATION_ERROR');
      await options.challenges.ready();
      await email.ready();
      const result = await options.rateLimits.withTransaction(async (session) => {
        const slot = await slots().findOne({ challengeId: parsed.data }, { session });
        if (!slot) throw new ApplicationError('OTP_INVALID');
        const at = await email.reserveBudgetsInTransaction(session, 'otp', slot.email);
        const challenge = await options.challenges.resendInTransaction(session, parsed.data);
        const updated = await slots().findOne({ challengeId: parsed.data }, { session });
        if (!updated) throw new ApplicationError('INTERNAL_ERROR');
        return { challenge, deliveryId: await record(session, updated, at) };
      });
      return finish(result);
    },
  };
}
