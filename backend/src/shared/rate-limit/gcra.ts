/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Implements exact rational GCRA arithmetic using integral milliseconds multiplied by request rate.
 */
import { ApplicationError } from '../errors';
export const maximumDateMs = 8640000000000000;
export function checkedTime(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > maximumDateMs)
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  return value;
}
export function ceilDivide(value: bigint, divisor: bigint): bigint {
  return (value + divisor - 1n) / divisor;
}
export function evaluateGcra(
  nowMs: number,
  tatUnits: bigint | undefined,
  policy: { requests: number; periodMs: number; burst: number },
) {
  checkedTime(nowMs);
  const rate = BigInt(policy.requests),
    period = BigInt(policy.periodMs);
  const nowUnits = BigInt(nowMs) * rate;
  const previous = tatUnits ?? nowUnits;
  const allowedAt = previous - BigInt(policy.burst - 1) * period;
  if (nowUnits < allowedAt)
    return {
      allowed: false as const,
      retryAfterMs: Number(ceilDivide(allowedAt - nowUnits, rate)),
    };
  const nextTatUnits = (previous > nowUnits ? previous : nowUnits) + period;
  const debtEndsAt = checkedTime(Number(ceilDivide(nextTatUnits, rate)));
  return { allowed: true as const, nextTatUnits, debtEndsAt };
}
export function retryAfterSeconds(milliseconds: number): number {
  const seconds = Math.max(1, Math.ceil(milliseconds / 1000));
  if (!Number.isSafeInteger(seconds) || seconds > 31 * 86400)
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  return seconds;
}
