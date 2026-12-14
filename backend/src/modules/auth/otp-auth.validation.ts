/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines future P5 HTTP contracts; these schemas are not mounted on legacy password routes.
 */

import { z } from 'zod';
import { normalizedEmailSchema } from '../users/users.identity';

const empty = z.strictObject({});

// Keep the contract alias while sharing one policy with identity lookup and future rate limiting.
export const institutionalEmailSchema = normalizedEmailSchema;
export const challengeIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/)
  .refine((value) => Buffer.from(value, 'base64url').toString('base64url') === value);

export const requestCodeRequestSchema = z.strictObject({
  body: z.strictObject({ email: institutionalEmailSchema }),
  params: empty,
  query: empty,
});
export const resendCodeRequestSchema = z.strictObject({
  body: z.strictObject({ challengeId: challengeIdSchema }),
  params: empty,
  query: empty,
});
export const verifyCodeRequestSchema = z.strictObject({
  body: z.strictObject({
    challengeId: challengeIdSchema,
    code: z
      .string()
      .length(6)
      .regex(/^[0-9]{6}$/),
  }),
  params: empty,
  query: empty,
});
/** Refresh/logout have no request body, including an empty JSON object. */
export const cookieAuthenticationRequestSchema = z.strictObject({
  body: z.undefined(),
  params: empty,
  query: empty,
});

export const challengeDataSchema = z.strictObject({
  challengeId: challengeIdSchema,
  expiresAt: z.iso.datetime(),
  resendAvailableAt: z.iso.datetime(),
});
export const accessDataSchema = z.strictObject({
  accessToken: z.string().min(1).max(8192),
  expiresIn: z.number().int().positive().max(900),
  scope: z.enum(['onboarding', 'full']),
});
export const challengeResponseSchema = z.strictObject({
  success: z.literal(true),
  data: challengeDataSchema,
});
export const accessResponseSchema = z.strictObject({
  success: z.literal(true),
  data: accessDataSchema,
});

export type RequestCodeInput = z.output<typeof requestCodeRequestSchema>['body'];
export type ResendCodeInput = z.output<typeof resendCodeRequestSchema>['body'];
export type VerifyCodeInput = z.output<typeof verifyCodeRequestSchema>['body'];
