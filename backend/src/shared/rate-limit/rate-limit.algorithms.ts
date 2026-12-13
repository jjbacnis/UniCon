/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines strict rolling windows, cooldowns, calendar quotas and conservative logical time.
 */
import { ApplicationError } from '../errors';
import { checkedTime } from './gcra';
export function logicalTime(
  sampleMs: number,
  observations: readonly number[],
  maxRollbackMs: number,
): number {
  checkedTime(sampleMs);
  for (const value of observations) {
    checkedTime(value);
    if (value - sampleMs > maxRollbackMs) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  }
  return Math.max(sampleMs, ...observations);
}
export function evaluateRolling(
  nowMs: number,
  arrivals: readonly number[],
  limit: number,
  windowMs: number,
) {
  const live = arrivals.filter((value) => value > nowMs - windowMs);
  if (live.length >= limit)
    return { allowed: false as const, retryAfterMs: live[live.length - limit] + windowMs - nowMs };
  return {
    allowed: true as const,
    arrivals: [...live, nowMs],
    endsAt: checkedTime(nowMs + windowMs),
  };
}
export function evaluateCooldown(nowMs: number, untilMs: number | undefined, durationMs: number) {
  if (untilMs !== undefined && nowMs < untilMs)
    return { allowed: false as const, retryAfterMs: untilMs - nowMs };
  return { allowed: true as const, untilMs: checkedTime(nowMs + durationMs) };
}
export function utcPeriod(nowMs: number, period: 'hour' | 'day' | 'month') {
  checkedTime(nowMs);
  if (period !== 'month') {
    const length = period === 'hour' ? 3600000 : 86400000;
    const startMs = Math.floor(nowMs / length) * length;
    return { startMs, endMs: checkedTime(startMs + length) };
  }
  const date = new Date(nowMs);
  return {
    startMs: Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1),
    endMs: checkedTime(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)),
  };
}
export function evaluateQuota(
  nowMs: number,
  count: number,
  periodEndMs: number | undefined,
  limit: number,
  period: 'hour' | 'day' | 'month',
) {
  const current = utcPeriod(nowMs, period);
  const used = periodEndMs !== undefined && nowMs < periodEndMs ? count : 0;
  if (used >= limit)
    return { allowed: false as const, retryAfterMs: (periodEndMs ?? current.endMs) - nowMs };
  return { allowed: true as const, count: used + 1, ...current };
}
