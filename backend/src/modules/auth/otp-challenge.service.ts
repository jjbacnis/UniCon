/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Coordinates internal OTP slots and committed rejection outcomes; never sends mail or issues credentials.
 */
import mongoose = require('mongoose');
import type { ClientSession, Connection } from 'mongoose';
import type { AuthenticationPolicies } from '../../config/authentication-policies';
import type { findInstitutionByEmail } from '../institutions/institutions.service';
import { normalizeEmail } from '../users/users.identity';
import { ApplicationError } from '../../shared/errors';
import { checkedTime, retryAfterSeconds } from '../../shared/rate-limit/gcra';
import { createAuthenticationRateLimitPolicies } from '../../shared/rate-limit/rate-limit.policies';
import type { createRateLimitService } from '../../shared/rate-limit/rate-limit.service';
import { RateLimitStorageError } from '../../shared/rate-limit/mongo-rate-limit.store';
import { challengeIdSchema } from './otp-auth.validation';
import type { ChallengeDTO } from './auth.dto';
import {
  deriveOtp,
  matchesOtp,
  newChallengeId,
  otpPurpose,
  otpSlotId,
  type OtpKeyRing,
} from './otp-code';
import {
  otpCollectionName,
  terminalSlotRetentionMs,
  verifyOtpIndexes,
  type OtpChallenge,
} from './otp-challenge.model';

export interface VerifiedOtpIdentity {
  email: string;
  institutionId: string;
  challengeId: string;
}
export interface OtpRejection {
  kind: 'rejected';
  code: 'OTP_INVALID' | 'OTP_CHALLENGE_LOCKED';
  retryAfterSeconds?: number;
}
export type OtpTransactionOutcome =
  | OtpRejection
  | { kind: 'verified'; identity: VerifiedOtpIdentity; verifiedAt: Date };
export type OtpVerificationOutcome<T> = OtpRejection | { kind: 'verified'; value: T };
export interface OtpVerificationContext {
  session: ClientSession;
  identity: VerifiedOtpIdentity;
  verifiedAt: Date;
}

/** Map only after the owning transaction has committed the rejection outcome. */
export function otpRejectionError(outcome: OtpRejection): ApplicationError {
  return new ApplicationError(outcome.code, { retryAfterSeconds: outcome.retryAfterSeconds });
}

export function createOtpChallengeService(options: {
  connection: Connection;
  environment: 'development' | 'test' | 'production';
  keys: OtpKeyRing;
  pseudonymKey: string;
  policies: AuthenticationPolicies;
  rateLimits: ReturnType<typeof createRateLimitService>;
  findInstitutionByEmail: typeof findInstitutionByEmail;
  testClock?: () => Date;
}) {
  if (
    (options.testClock && options.environment !== 'test') ||
    !options.keys.keys.some((key) => key.id === options.keys.activeKeyId)
  )
    throw new ApplicationError('INTERNAL_ERROR');
  const policies = options.policies.otp;
  const limits = createAuthenticationRateLimitPolicies(options.policies);
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  let readiness: Promise<void> | undefined;
  const collection = () => {
    if (!options.connection.db || options.connection.readyState !== 1) throw unavailable();
    return options.connection.db.collection<OtpChallenge>(otpCollectionName);
  };
  const ready = async () => {
    if (!readiness)
      readiness = verifyOtpIndexes(options.connection).catch(() => {
        readiness = undefined;
        throw unavailable();
      });
    await readiness;
    await options.rateLimits.ready();
  };
  const requireTransaction = (session: ClientSession) => {
    if (!session.inTransaction()) throw new ApplicationError('INTERNAL_ERROR');
  };
  const parseHandle = (value: unknown): string => {
    const result = challengeIdSchema.safeParse(value);
    if (!result.success) throw new ApplicationError('VALIDATION_ERROR');
    return result.data;
  };
  const cleanup = (expires: Date, locked?: Date) =>
    new Date(
      checkedTime(Math.max(expires.getTime(), locked?.getTime() ?? 0) + terminalSlotRetentionMs),
    );
  const dto = (slot: OtpChallenge): ChallengeDTO => ({
    challengeId: slot.challengeId,
    expiresAt: slot.expiresAt.toISOString(),
    resendAvailableAt: slot.resendAvailableAt.toISOString(),
  });
  function validateSlot(slot: OtpChallenge): void {
    if (
      !challengeIdSchema.safeParse(slot.challengeId).success ||
      normalizeEmail(slot.email) !== slot.email ||
      !(slot.institutionId instanceof mongoose.Types.ObjectId) ||
      slot.purpose !== otpPurpose ||
      !Number.isSafeInteger(slot.version) ||
      slot.version < 1 ||
      slot.version >= Number.MAX_SAFE_INTEGER ||
      !Number.isSafeInteger(slot.failedAttempts) ||
      slot.failedAttempts < 0 ||
      slot.failedAttempts > policies.maxIncorrectAttempts ||
      !Number.isSafeInteger(slot.resendCount) ||
      slot.resendCount < 0 ||
      slot.resendCount > policies.maxResends ||
      !['ACTIVE', 'CONSUMED', 'LOCKED', 'EXPIRED'].includes(slot.state)
    )
      throw unavailable();
    for (const date of [
      slot.createdAt,
      slot.expiresAt,
      slot.resendAvailableAt,
      slot.lastObservedAt,
      slot.cleanupAt,
      ...(slot.lockedUntil ? [slot.lockedUntil] : []),
      ...(slot.consumedAt ? [slot.consumedAt] : []),
    ]) {
      if (!(date instanceof Date)) throw unavailable();
      checkedTime(date.getTime());
    }
    if (
      slot.expiresAt.getTime() !== slot.createdAt.getTime() + policies.lifetimeSeconds * 1000 ||
      slot.cleanupAt.getTime() < cleanup(slot.expiresAt, slot.lockedUntil).getTime() ||
      (slot.state === 'ACTIVE' &&
        (slot.failedAttempts >= policies.maxIncorrectAttempts ||
          slot.lockedUntil !== undefined ||
          slot.consumedAt !== undefined)) ||
      (slot.state === 'LOCKED' &&
        (!slot.lockedUntil || slot.failedAttempts !== policies.maxIncorrectAttempts)) ||
      (slot.state === 'CONSUMED' && !slot.consumedAt)
    )
      throw unavailable();
  }
  function time(slot: OtpChallenge | undefined, at: Date): Date {
    if (!(at instanceof Date)) throw unavailable();
    checkedTime(at.getTime());
    // Cross-resource rollback fails closed rather than borrowing a web-host clock or rewinding a slot.
    if (slot && (at < slot.lastObservedAt || at < slot.createdAt)) throw unavailable();
    return at;
  }
  function assertUsable(slot: OtpChallenge, at: Date): void {
    if (slot.state === 'CONSUMED') throw new ApplicationError('OTP_INVALID');
    if (slot.state === 'LOCKED')
      throw new ApplicationError('OTP_CHALLENGE_LOCKED', {
        retryAfterSeconds: retryAfterSeconds(
          Math.max(1, (slot.lockedUntil?.getTime() ?? at.getTime()) - at.getTime()),
        ),
      });
    if (slot.state === 'EXPIRED' || slot.expiresAt <= at) throw new ApplicationError('OTP_EXPIRED');
    if (slot.state !== 'ACTIVE') throw unavailable();
  }
  const codeContext = (slot: OtpChallenge) => ({
    challengeId: slot.challengeId,
    email: slot.email,
    institutionId: slot.institutionId.toHexString(),
    keyId: slot.keyId,
    purpose: slot.purpose,
    createdAt: slot.createdAt,
  });
  async function lookup(
    session: ClientSession,
    handle: string,
  ): Promise<{ slot: OtpChallenge; observedAt: Date }> {
    const observedAt = options.testClock?.();
    const rows = await collection()
      .aggregate<OtpChallenge & { observedAt: Date }>(
        [
          { $match: { challengeId: handle } },
          { $set: { observedAt: observedAt ? { $literal: observedAt } : '$$NOW' } },
        ],
        { session, maxTimeMS: 5000 },
      )
      .toArray();
    const slot = rows[0];
    if (!slot) throw new ApplicationError('OTP_INVALID');
    validateSlot(slot);
    return { slot, observedAt: time(slot, slot.observedAt) };
  }
  async function mutation(
    session: ClientSession,
    slot: OtpChallenge,
    at: Date,
    fields: mongoose.mongo.Document,
    increments: mongoose.mongo.Document = {},
  ) {
    const result = await collection().updateOne(
      {
        _id: slot._id,
        challengeId: slot.challengeId,
        version: slot.version,
        state: slot.state,
        expiresAt: slot.expiresAt,
      },
      {
        $set: { ...fields, lastObservedAt: at },
        $inc: { version: 1, ...increments },
      },
      { session, maxTimeMS: 5000 },
    );
    if (result.matchedCount !== 1) throw new RateLimitStorageError(true);
  }

  async function requestInTransaction(
    session: ClientSession,
    input: unknown,
    reservedAt: Date,
  ): Promise<ChallengeDTO> {
    requireTransaction(session);
    await ready();
    const email = normalizeEmail(input);
    const institution = await options.findInstitutionByEmail(email, session);
    if (!institution) throw new ApplicationError('UNSUPPORTED_EMAIL_DOMAIN');
    const id = otpSlotId(email, options.pseudonymKey, options.environment);
    const previous = await collection().findOne({ _id: id }, { session, maxTimeMS: 5000 });
    if (previous) validateSlot(previous);
    const at = time(previous ?? undefined, reservedAt);
    if (previous?.lockedUntil && previous.lockedUntil > at)
      throw new ApplicationError('OTP_CHALLENGE_LOCKED', {
        retryAfterSeconds: retryAfterSeconds(previous.lockedUntil.getTime() - at.getTime()),
      });
    if (previous?.state === 'ACTIVE' && previous.expiresAt > at) {
      if (!previous.institutionId.equals(institution._id)) throw unavailable();
      await mutation(session, previous, at, {});
      return dto(previous);
    }
    let challengeId: string | undefined;
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = newChallengeId();
      if (candidate !== previous?.challengeId) {
        challengeId = candidate;
        break;
      }
    }
    if (!challengeId) throw unavailable();
    const slot: OtpChallenge = {
      _id: id,
      challengeId,
      email,
      institutionId: institution._id,
      keyId: options.keys.activeKeyId,
      purpose: otpPurpose,
      state: 'ACTIVE',
      createdAt: at,
      expiresAt: new Date(checkedTime(at.getTime() + policies.lifetimeSeconds * 1000)),
      resendAvailableAt: new Date(
        checkedTime(at.getTime() + policies.resendCooldownSeconds * 1000),
      ),
      resendCount: 0,
      failedAttempts: 0,
      version: (previous?.version ?? 0) + 1,
      lastObservedAt: at,
      cleanupAt: at,
    };
    slot.cleanupAt = cleanup(slot.expiresAt);
    deriveOtp(codeContext(slot), options.keys); // Prove key availability before committing a new slot; never persist code.
    try {
      if (previous) {
        const result = await collection().replaceOne(
          { _id: id, challengeId: previous.challengeId, version: previous.version },
          slot,
          { session, maxTimeMS: 5000 },
        );
        if (result.matchedCount !== 1) throw new RateLimitStorageError(true);
      } else await collection().insertOne(slot, { session });
    } catch (error: unknown) {
      if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000)
        throw new RateLimitStorageError(true);
      throw error;
    }
    return dto(slot);
  }

  async function resendInTransaction(
    session: ClientSession,
    input: unknown,
  ): Promise<ChallengeDTO> {
    requireTransaction(session);
    await ready();
    const { slot, observedAt: at } = await lookup(session, parseHandle(input));
    assertUsable(slot, at);
    if (slot.resendCount >= policies.maxResends)
      throw new ApplicationError('RATE_LIMIT_EXCEEDED', {
        retryAfterSeconds: retryAfterSeconds(slot.expiresAt.getTime() - at.getTime()),
      });
    if (slot.resendAvailableAt > at)
      throw new ApplicationError('RATE_LIMIT_EXCEEDED', {
        retryAfterSeconds: retryAfterSeconds(slot.resendAvailableAt.getTime() - at.getTime()),
      });
    deriveOtp(codeContext(slot), options.keys);
    const available = new Date(checkedTime(at.getTime() + policies.resendCooldownSeconds * 1000));
    await mutation(session, slot, at, { resendAvailableAt: available }, { resendCount: 1 });
    return {
      challengeId: slot.challengeId,
      expiresAt: slot.expiresAt.toISOString(),
      resendAvailableAt: available.toISOString(),
    };
  }

  async function verifyInTransaction(
    session: ClientSession,
    input: unknown,
    code: unknown,
  ): Promise<OtpTransactionOutcome> {
    requireTransaction(session);
    await ready();
    if (typeof code !== 'string' || code.length !== 6 || !/^[0-9]{6}$/.test(code))
      throw new ApplicationError('VALIDATION_ERROR');
    const { slot, observedAt } = await lookup(session, parseHandle(input));
    assertUsable(slot, observedAt);
    const correct = matchesOtp(codeContext(slot), code, options.keys); // Missing key throws before any failure reservation.
    const at = time(
      slot,
      await options.rateLimits.reserveInTransaction(session, [
        {
          policy: limits.failedVerificationEmail,
          subject: { kind: 'email', value: slot.email },
          mode: correct ? 'check' : 'consume',
        },
      ]),
    );
    assertUsable(slot, at);
    if (!correct) {
      const locked = slot.failedAttempts + 1 === policies.maxIncorrectAttempts;
      const lockedUntil = locked
        ? new Date(checkedTime(at.getTime() + policies.lockCooldownSeconds * 1000))
        : undefined;
      await mutation(
        session,
        slot,
        at,
        {
          state: locked ? 'LOCKED' : 'ACTIVE',
          cleanupAt: cleanup(slot.expiresAt, lockedUntil),
          ...(lockedUntil ? { lockedUntil } : {}),
        },
        { failedAttempts: 1 },
      );
      return locked
        ? {
            kind: 'rejected',
            code: 'OTP_CHALLENGE_LOCKED',
            retryAfterSeconds: policies.lockCooldownSeconds,
          }
        : { kind: 'rejected', code: 'OTP_INVALID' };
    }
    await mutation(session, slot, at, {
      state: 'CONSUMED',
      consumedAt: at,
      cleanupAt: cleanup(slot.expiresAt),
    });
    return {
      kind: 'verified',
      identity: {
        email: slot.email,
        institutionId: slot.institutionId.toHexString(),
        challengeId: slot.challengeId,
      },
      verifiedAt: at,
    };
  }
  return {
    ready,
    requestInTransaction,
    resendInTransaction,
    verifyInTransaction,
    async request(input: unknown): Promise<ChallengeDTO> {
      await ready();
      const email = normalizeEmail(input);
      return options.rateLimits.withReservations(
        [{ policy: limits.requestCodeEmail, subject: { kind: 'email', value: email } }],
        ({ session, reservedAt }) => requestInTransaction(session, email, reservedAt),
      );
    },
    async resend(input: unknown): Promise<ChallengeDTO> {
      return options.rateLimits.withTransaction((session) => resendInTransaction(session, input));
    },
    async verify<T = undefined>(
      input: unknown,
      code: unknown,
      afterConsumption?: (context: OtpVerificationContext) => Promise<T>,
    ): Promise<OtpVerificationOutcome<T | undefined>> {
      return options.rateLimits.withTransaction(async (session) => {
        const outcome = await verifyInTransaction(session, input, code);
        if (outcome.kind === 'rejected') return outcome;
        const value = afterConsumption
          ? await afterConsumption({
              session,
              identity: outcome.identity,
              verifiedAt: outcome.verifiedAt,
            })
          : undefined;
        return { kind: 'verified' as const, value };
      });
    },
  };
}
