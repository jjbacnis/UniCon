/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Derives six-digit OTPs from versioned HMAC keys without persisting or logging code material.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AuthenticationSettings } from '../../config/authentication';
import { normalizeEmail, normalizedEmailSchema } from '../users/users.identity';
import { challengeIdSchema } from './otp-auth.validation';
import { ApplicationError } from '../../shared/errors';
export type OtpKeyRing = AuthenticationSettings['otpKeys'];
export const otpPurpose = 'institutional-email' as const;
export interface OtpDerivationContext {
  challengeId: string;
  email: string;
  institutionId: string;
  keyId: string;
  purpose: typeof otpPurpose;
  createdAt: Date;
}
export function newChallengeId(): string {
  return randomBytes(32).toString('base64url');
}

/** Exact rejection boundary for a uniform uint32; no statistical-distribution claim replaces this. */
export function otpFromSample(sample: number): string | undefined {
  if (!Number.isInteger(sample) || sample < 0 || sample > 0xffffffff)
    throw new ApplicationError('INTERNAL_ERROR');
  if (sample >= 4294000000) return undefined;
  return String(sample % 1000000).padStart(6, '0');
}
function frame(value: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(value.length);
  return Buffer.concat([length, value]);
}
export function deriveOtp(context: OtpDerivationContext, keys: OtpKeyRing): string {
  const key = keys.keys.find((candidate) => candidate.id === context.keyId);
  const normalized = normalizedEmailSchema.safeParse(context.email);
  if (
    !key ||
    Buffer.byteLength(key.secret, 'utf8') < 32 ||
    context.purpose !== otpPurpose ||
    !challengeIdSchema.safeParse(context.challengeId).success ||
    !/^[a-f0-9]{24}$/.test(context.institutionId) ||
    !normalized.success ||
    normalized.data !== context.email ||
    !(context.createdAt instanceof Date) ||
    !Number.isFinite(context.createdAt.getTime()) ||
    context.createdAt.getTime() < 0 ||
    (key.lastSignedAt !== undefined &&
      (!Number.isFinite(Date.parse(key.lastSignedAt)) ||
        context.createdAt.getTime() > Date.parse(key.lastSignedAt)))
  ) {
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  }
  const prefix = Buffer.concat(
    [
      'UniCon/OTP/v1',
      context.purpose,
      context.challengeId,
      context.email,
      context.institutionId,
    ].map((value) => frame(Buffer.from(value, 'utf8'))),
  );
  for (let counter = 0; counter < 128; counter++) {
    const encodedCounter = Buffer.alloc(4);
    encodedCounter.writeUInt32BE(counter);
    const digest = createHmac('sha256', key.secret)
      .update(prefix)
      .update(frame(encodedCounter))
      .digest();
    const code = otpFromSample(digest.readUInt32BE(0));
    if (code !== undefined) return code;
  }
  throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
}
export function matchesOtp(
  context: OtpDerivationContext,
  input: unknown,
  keys: OtpKeyRing,
): boolean {
  if (typeof input !== 'string' || input.length !== 6 || !/^[0-9]{6}$/.test(input)) return false;
  return timingSafeEqual(
    Buffer.from(deriveOtp(context, keys), 'ascii'),
    Buffer.from(input, 'ascii'),
  );
}
export function otpSlotId(email: string, secret: string, environment: string): string {
  if (Buffer.byteLength(secret, 'utf8') < 32) throw new ApplicationError('INTERNAL_ERROR');
  return (
    'otp:v1:' +
    createHmac('sha256', secret)
      .update(JSON.stringify(['UniCon/OTP-slot/v1', environment, normalizeEmail(email)]))
      .digest('hex')
  );
}
