/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines mounted P6 profile contracts; privacy preferences grant no cross-user access.
 */
import { z } from 'zod';
import { ApplicationError } from '../../shared/errors';

// Lengths count UTF-16 code units. Names are Unicode text, not ASCII identifiers.
const singleLine = (maximum: number) =>
  z
    .string()
    .regex(/^[^\p{Cc}\p{Cf}]+$/u)
    .trim()
    .min(1)
    .max(maximum);
export const profileNameSchema = singleLine(80);
const biography = z
  .string()
  .refine((value) => !/[\p{Cf}\p{Cc}]/u.test(value.replace(/\n/g, '')))
  .trim()
  .min(1)
  .max(500);
const birthday = z.iso.date().regex(/^(19|20|21)\d{2}-/);
const graduation = z.string().regex(/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/);
const languages = z
  .array(singleLine(50))
  .min(1)
  .max(10)
  .refine((values) => new Set(values.map((value) => value.toLowerCase())).size === values.length);

export const educationSchema = z.strictObject({
  program: singleLine(120).nullable(),
  semester: z.number().int().min(1).max(30).nullable(),
  expectedGraduation: graduation.nullable(),
});
export const lifestyleSchema = z.strictObject({
  homeCountry: singleLine(100).nullable(),
  city: singleLine(100).nullable(),
  housing: singleLine(100).nullable(),
  languages: languages.nullable(),
});
export const fieldVisibilitySchema = z.enum(['everyone', 'friends', 'onlyMe']);
export const profilePrivacySchema = z.strictObject({
  profile: z.enum(['private', 'everyone', 'friends']),
  presence: z.enum(['hidden', 'everyone', 'friends']),
  fields: z.strictObject({
    lastName: fieldVisibilitySchema,
    birthday: fieldVisibilitySchema,
    bio: fieldVisibilitySchema,
    program: fieldVisibilitySchema,
    semester: fieldVisibilitySchema,
    expectedGraduation: fieldVisibilitySchema,
    homeCountry: fieldVisibilitySchema,
    city: fieldVisibilitySchema,
    housing: fieldVisibilitySchema,
    languages: fieldVisibilitySchema,
  }),
});
export const profilePrivacyDefaults = Object.freeze({
  profile: 'private' as const,
  presence: 'hidden' as const,
  fields: Object.freeze({
    lastName: 'onlyMe' as const,
    birthday: 'onlyMe' as const,
    bio: 'onlyMe' as const,
    program: 'onlyMe' as const,
    semester: 'onlyMe' as const,
    expectedGraduation: 'onlyMe' as const,
    homeCountry: 'onlyMe' as const,
    city: 'onlyMe' as const,
    housing: 'onlyMe' as const,
    languages: 'onlyMe' as const,
  }),
});
const nonempty = (value: object) => Object.values(value).some((entry) => entry !== undefined);
const privacyPatch = profilePrivacySchema
  .partial()
  .extend({ fields: profilePrivacySchema.shape.fields.partial().refine(nonempty).optional() })
  .refine(nonempty);

// Empty input is only usable when the fenced User has already completed onboarding.
export const completeOnboardingBodySchema = z.strictObject({
  firstName: profileNameSchema.optional(),
  lastName: profileNameSchema.nullable().optional(),
});
export const firstCompletionBodySchema = completeOnboardingBodySchema.required({ firstName: true });
export const patchSelfProfileBodySchema = z
  .strictObject({
    firstName: profileNameSchema.optional(),
    lastName: profileNameSchema.nullable().optional(),
    birthday: birthday.nullable().optional(),
    bio: biography.nullable().optional(),
    education: educationSchema.partial().refine(nonempty).optional(),
    lifestyle: lifestyleSchema.partial().refine(nonempty).optional(),
    privacy: privacyPatch.optional(),
  })
  .refine(nonempty);
const empty = z.strictObject({});
export const completeOnboardingRequestSchema = z.strictObject({
  body: completeOnboardingBodySchema,
  params: empty,
  query: empty,
});
export const patchSelfProfileRequestSchema = z.strictObject({
  body: patchSelfProfileBodySchema,
  params: empty,
  query: empty,
});

/** Profile writes call this after acquiring current DB time, never from a client clock or Date.now(). */
export function assertProfileBirthdayAt(value: string | null | undefined, observedAt: Date): void {
  if (
    !(observedAt instanceof Date) ||
    !Number.isFinite(observedAt.getTime()) ||
    observedAt.getTime() < 0
  )
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  if (
    value !== undefined &&
    value !== null &&
    (!birthday.safeParse(value).success || value > observedAt.toISOString().slice(0, 10))
  )
    throw new ApplicationError('VALIDATION_ERROR');
}

export type CompleteOnboardingInput = z.output<typeof completeOnboardingBodySchema>;
export type FirstCompletionInput = z.output<typeof firstCompletionBodySchema>;
export type PatchSelfProfileInput = z.output<typeof patchSelfProfileBodySchema>;
export type ProfilePrivacy = z.output<typeof profilePrivacySchema>;

// Missing optional extensions on a P5 identity have explicit safe defaults. Malformed present
// values do not fall back. Persisted text is canonical; reads must never trim corruption away.
const canonical = <T extends z.ZodType<string>>(schema: T) =>
  z.string().refine((value) => schema.safeParse(value).data === value);
export const selfProfileFieldsSchema = z.strictObject({
  birthday: birthday.nullable(),
  bio: canonical(biography).nullable(),
  education: educationSchema.extend({ program: canonical(singleLine(120)).nullable() }),
  lifestyle: lifestyleSchema.extend({
    homeCountry: canonical(singleLine(100)).nullable(),
    city: canonical(singleLine(100)).nullable(),
    housing: canonical(singleLine(100)).nullable(),
    languages: z
      .array(canonical(singleLine(50)))
      .min(1)
      .max(10)
      .refine(
        (values) => new Set(values.map((value) => value.toLowerCase())).size === values.length,
      )
      .nullable(),
  }),
  privacy: profilePrivacySchema,
});
