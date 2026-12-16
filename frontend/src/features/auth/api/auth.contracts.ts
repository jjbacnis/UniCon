/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Validates the mounted authentication wire envelopes; refresh stays browser-owned.
 */
import { z } from 'zod';
export const scopeSchema = z.enum(['onboarding', 'full']);
export const accessSchema = z.strictObject({
  accessToken: z.string().min(1).max(8192),
  expiresIn: z.number().int().min(1).max(900),
  scope: scopeSchema,
});
export const accessResponseSchema = z.strictObject({
  success: z.literal(true),
  data: accessSchema,
});
export const challengeResponseSchema = z.strictObject({
  success: z.literal(true),
  data: z.strictObject({
    challengeId: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    expiresAt: z.iso.datetime(),
    resendAvailableAt: z.iso.datetime(),
  }),
});
export const emptyResponseSchema = z.undefined();
export type Access = z.infer<typeof accessSchema>;
