/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines endpoint-independent reservation policies and adapts validated authentication settings.
 */
import { z } from 'zod';
import type { AuthenticationPolicies } from '../../config/authentication-policies';
import { ApplicationError } from '../errors';
const milliseconds = z
  .number()
  .int()
  .min(1)
  .max(31 * 86400000);
const count = z.number().int().min(1).max(100000);
const id = z.string().regex(/^[a-z][a-z0-9.-]{0,63}$/);
export const rateLimitPolicySchema = z.discriminatedUnion('algorithm', [
  z.strictObject({
    id,
    algorithm: z.literal('gcra'),
    requests: count,
    periodMs: milliseconds,
    burst: count,
  }),
  z.strictObject({ id, algorithm: z.literal('rolling'), limit: count, windowMs: milliseconds }),
  z.strictObject({ id, algorithm: z.literal('cooldown'), durationMs: milliseconds }),
  z.strictObject({
    id,
    algorithm: z.literal('quota'),
    limit: count,
    period: z.enum(['hour', 'day', 'month']),
  }),
]);
export type RateLimitPolicy = z.output<typeof rateLimitPolicySchema>;
export const operationalDefaults = Object.freeze({
  maxClockRollbackMs: 5000,
  cleanupGraceMs: 60000,
  maxTransactionAttempts: 8,
  maxCommitAttempts: 3,
  maxBundleSize: 32,
  maxTimeMs: 5000,
});
export type RateLimitOperationalSettings = Readonly<
  Record<keyof typeof operationalDefaults, number>
>;

export function parsePolicy(input: unknown): RateLimitPolicy {
  const result = rateLimitPolicySchema.safeParse(input);
  if (!result.success) throw new ApplicationError('INTERNAL_ERROR');
  return result.data;
}

export function createAuthenticationRateLimitPolicies(settings: AuthenticationPolicies) {
  const gcra = (
    id: string,
    value: AuthenticationPolicies['gcra']['requestCodeEmail'],
  ): RateLimitPolicy =>
    parsePolicy({
      id,
      algorithm: 'gcra',
      requests: value.requests,
      periodMs: value.periodSeconds * 1000,
      burst: value.burst,
    });
  const rolling = (
    id: string,
    value: AuthenticationPolicies['rolling']['otpSendingEmail'],
  ): RateLimitPolicy =>
    parsePolicy({
      id,
      algorithm: 'rolling',
      limit: value.limit,
      windowMs: value.windowSeconds * 1000,
    });
  const quota = (id: string, limit: number, period: 'hour' | 'day' | 'month'): RateLimitPolicy =>
    parsePolicy({ id, algorithm: 'quota', limit, period });
  return Object.freeze({
    requestCodeEmail: gcra('request-code.email', settings.gcra.requestCodeEmail),
    requestCodeIp: gcra('request-code.ip', settings.gcra.requestCodeIp),
    resendCodeIp: gcra('resend-code.ip', settings.gcra.resendCodeIp),
    verifyCodeIp: gcra('verify-code.ip', settings.gcra.verifyCodeIp),
    refreshSession: gcra('refresh.session', settings.gcra.refreshSession),
    refreshIp: gcra('refresh.ip', settings.gcra.refreshIp),
    failedVerificationEmail: rolling(
      'failed-verification.email',
      settings.rolling.failedVerificationEmail,
    ),
    otpSendingEmail: rolling('otp-sending.email', settings.rolling.otpSendingEmail),
    securitySendingUser: rolling('security-sending.user', settings.rolling.securitySendingUser),
    emailHourly: quota('email.total.hour', settings.emailBudget.hourly, 'hour'),
    emailDaily: quota('email.total.day', settings.emailBudget.daily, 'day'),
    emailMonthly: quota('email.total.month', settings.emailBudget.monthly, 'month'),
    otpHourly: quota('email.otp.hour', settings.emailBudget.otpHourly, 'hour'),
    otpDaily: quota('email.otp.day', settings.emailBudget.otpDaily, 'day'),
    otpMonthly: quota('email.otp.month', settings.emailBudget.otpMonthly, 'month'),
  });
}
