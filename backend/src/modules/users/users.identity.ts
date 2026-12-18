/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines the shared mailbox identity policy for future OTP, lookup and rate-limit keys.
 */

import { z } from 'zod';
import { ApplicationError } from '../../shared/errors';

// Check the raw string before trimming: tabs/newlines/Unicode must not disappear into an identity.
export const normalizedEmailSchema = z
  .string()
  .max(320)
  .regex(/^[\x20-\x7e]+$/)
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email());

export function normalizeEmail(input: unknown): string {
  const result = normalizedEmailSchema.safeParse(input);
  if (!result.success) throw new ApplicationError('VALIDATION_ERROR');
  return result.data;
}

export function getEmailDomain(input: unknown): string {
  const email = normalizeEmail(input);
  return email.slice(email.lastIndexOf('@') + 1);
}
