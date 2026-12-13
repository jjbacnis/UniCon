/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Validates curated Institution input without provider-specific mailbox rewrites or domain suffix rules.
 */

import { z } from 'zod';
import { domainToASCII } from 'node:url';
import { isIP } from 'node:net';

const boundedName = (maximum: number) =>
  z
    .string()
    .max(maximum * 2)
    .regex(/^[^\x00-\x1f\x7f-\x9f]+$/)
    .trim()
    .min(1)
    .max(maximum);

export const institutionDomainSchema = z
  .string()
  .max(320)
  .regex(/^[\x20-\x7e]+$/)
  .trim()
  .toLowerCase()
  .min(1)
  .max(253)
  .refine((domain) => {
    const labels = domain.split('.');
    return (
      labels.length >= 2 &&
      isIP(domain) === 0 &&
      domainToASCII(domain) === domain &&
      !/^\d+$/.test(labels[labels.length - 1] ?? '') &&
      labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
    );
  });

export const createInstitutionSchema = z.strictObject({
  name: boundedName(200),
  shortName: boundedName(50),
  slug: z
    .string()
    .max(200)
    .regex(/^[\x20-\x7e]+$/)
    .trim()
    .toLowerCase()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  emailDomains: z
    .array(institutionDomainSchema)
    .min(1)
    .max(20)
    .refine((domains) => new Set(domains).size === domains.length),
  registrationEnabled: z.boolean(),
});

export type CreateInstitutionInput = z.output<typeof createInstitutionSchema>;
