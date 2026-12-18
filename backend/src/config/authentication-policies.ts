/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines validated initial authentication policies; no admission or token operations run here.
 */

import { z } from 'zod';

const seconds = z
  .number()
  .int()
  .min(1)
  .max(31 * 24 * 60 * 60);
const count = z.number().int().min(1).max(100_000);
const gcra = z.strictObject({ requests: count, periodSeconds: seconds, burst: count });
const window = z.strictObject({ limit: count, windowSeconds: seconds });

const policiesSchema = z
  .strictObject({
    otp: z
      .strictObject({
        digits: z.literal(6).default(6),
        lifetimeSeconds: z.literal(600).default(600),
        maxIncorrectAttempts: z.literal(5).default(5),
        resendCooldownSeconds: z.literal(60).default(60),
        maxResends: z.literal(3).default(3),
        lockCooldownSeconds: z.literal(300).default(300),
      })
      .prefault({}),
    sessions: z
      .strictObject({
        accessTokenSeconds: z.literal(900).default(900),
        fullIdleSeconds: z.literal(2592000).default(2592000),
        onboardingSeconds: z.literal(86400).default(86400),
        managementCooldownSeconds: z.literal(86400).default(86400),
        activityUpdateSeconds: seconds.min(300).default(300),
        maxActive: z.literal(20).default(20),
        refreshGraceSeconds: seconds.max(60).default(5),
        graceRingCapacity: z.literal(8).default(8),
        signingRotationDays: z.literal(90).default(90),
        retiredKeyRetentionDays: z.literal(35).default(35),
      })
      .prefault({}),
    gcra: z
      .strictObject({
        requestCodeEmail: gcra.default({ requests: 15, periodSeconds: 3600, burst: 4 }),
        requestCodeIp: gcra.default({ requests: 30, periodSeconds: 600, burst: 10 }),
        resendCodeIp: gcra.default({ requests: 30, periodSeconds: 600, burst: 10 }),
        verifyCodeIp: gcra.default({ requests: 100, periodSeconds: 600, burst: 20 }),
        refreshSession: gcra.default({ requests: 6, periodSeconds: 60, burst: 2 }),
        refreshIp: gcra.default({ requests: 300, periodSeconds: 60, burst: 20 }),
      })
      .prefault({}),
    rolling: z
      .strictObject({
        failedVerificationEmail: window.default({ limit: 15, windowSeconds: 3600 }),
        otpSendingEmail: window.default({ limit: 10, windowSeconds: 3600 }),
        securitySendingUser: window.default({ limit: 5, windowSeconds: 3600 }),
      })
      .prefault({}),
    emailBudget: z
      .strictObject({
        hourly: count.default(30),
        daily: count.default(90),
        monthly: count.default(2700),
        otpHourly: count.default(24),
        otpDaily: count.default(72),
        otpMonthly: count.default(2160),
      })
      .prefault({}),
    operationalRetentionDays: z.literal(30).default(30),
  })
  .superRefine((policies, context) => {
    const session = policies.sessions;
    const refresh = policies.gcra.refreshSession;
    // A conservative admission bound keeps all individually live grace records in the fixed ring.
    if (
      refresh.burst +
        Math.ceil((session.refreshGraceSeconds * refresh.requests) / refresh.periodSeconds) >
      session.graceRingCapacity
    ) {
      context.addIssue({ code: 'custom', message: 'Refresh admission exceeds grace capacity' });
    }
    const budget = policies.emailBudget;
    if (
      budget.otpHourly * 5 > budget.hourly * 4 ||
      budget.otpDaily * 5 > budget.daily * 4 ||
      budget.otpMonthly * 5 > budget.monthly * 4
    ) {
      context.addIssue({ code: 'custom', message: 'OTP must preserve security email capacity' });
    }
  });

/** Returned policy objects are isolated per parse and immutable, including nested rate records. */
export const authenticationPoliciesSchema = policiesSchema.transform((policies) =>
  Object.freeze({
    ...policies,
    otp: Object.freeze(policies.otp),
    sessions: Object.freeze(policies.sessions),
    gcra: Object.freeze({
      requestCodeEmail: Object.freeze(policies.gcra.requestCodeEmail),
      requestCodeIp: Object.freeze(policies.gcra.requestCodeIp),
      resendCodeIp: Object.freeze(policies.gcra.resendCodeIp),
      verifyCodeIp: Object.freeze(policies.gcra.verifyCodeIp),
      refreshSession: Object.freeze(policies.gcra.refreshSession),
      refreshIp: Object.freeze(policies.gcra.refreshIp),
    }),
    rolling: Object.freeze({
      failedVerificationEmail: Object.freeze(policies.rolling.failedVerificationEmail),
      otpSendingEmail: Object.freeze(policies.rolling.otpSendingEmail),
      securitySendingUser: Object.freeze(policies.rolling.securitySendingUser),
    }),
    emailBudget: Object.freeze(policies.emailBudget),
  }),
);

export type AuthenticationPolicies = z.output<typeof authenticationPoliciesSchema>;
