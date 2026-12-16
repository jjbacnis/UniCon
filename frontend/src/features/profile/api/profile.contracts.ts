/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines explicit self-only P6 wire fields and leaf-patch inputs.
 */
import { z } from 'zod';
export const idSchema = z.string().regex(/^[a-f0-9]{24}$/);
const text = (max: number) => z.string().min(1).max(max);
const singleLine = (max: number) =>
  text(max)
    .regex(/^[^\p{Cc}\p{Cf}]+$/u)
    .trim()
    .min(1);
const name = singleLine(80);
const canonicalName = z.string().refine((value) => name.safeParse(value).data === value);
const visibility = z.enum(['everyone', 'friends', 'onlyMe']);
const education = z.strictObject({
  program: text(120).nullable(),
  semester: z.number().int().min(1).max(30).nullable(),
  expectedGraduation: z
    .string()
    .regex(/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/)
    .nullable(),
});
const lifestyle = z.strictObject({
  homeCountry: text(100).nullable(),
  city: text(100).nullable(),
  housing: text(100).nullable(),
  languages: z.array(text(50)).min(1).max(10).nullable(),
});
const privacyFields = z.strictObject({
  lastName: visibility,
  birthday: visibility,
  bio: visibility,
  program: visibility,
  semester: visibility,
  expectedGraduation: visibility,
  homeCountry: visibility,
  city: visibility,
  housing: visibility,
  languages: visibility,
});
const privacy = z.strictObject({
  profile: z.enum(['private', 'everyone', 'friends']),
  presence: z.enum(['hidden', 'everyone', 'friends']),
  fields: privacyFields,
});
export const selfProfileSchema = z
  .strictObject({
    id: idSchema,
    email: z
      .email()
      .max(254)
      .refine((value) => value === value.trim().toLowerCase() && /^[\x20-\x7e]+$/.test(value)),
    emailVerifiedAt: z.iso.datetime(),
    institution: z.strictObject({
      id: idSchema,
      name: text(200),
      shortName: text(50),
      slug: text(100),
    }),
    firstName: canonicalName.optional(),
    lastName: canonicalName.optional(),
    avatarUrl: z.url().optional(),
    onboardingCompletedAt: z.iso.datetime().nullable(),
    onboardingState: z.enum(['incomplete', 'complete']),
    birthday: z.iso.date().nullable(),
    bio: text(500).nullable(),
    education,
    lifestyle,
    privacy,
  })
  .refine((profile) =>
    profile.onboardingState === 'complete'
      ? !!profile.firstName &&
        profile.onboardingCompletedAt !== null &&
        Date.parse(profile.onboardingCompletedAt) >= Date.parse(profile.emailVerifiedAt)
      : profile.onboardingCompletedAt === null,
  );
export const selfResponseSchema = z.strictObject({
  success: z.literal(true),
  data: selfProfileSchema,
});
const nonempty = (value: object) => Object.values(value).some((entry) => entry !== undefined);
export const completionSchema = z.strictObject({
  firstName: name.optional(),
  lastName: name.nullable().optional(),
});
export const profilePatchSchema = z
  .strictObject({
    firstName: name.optional(),
    lastName: name.nullable().optional(),
    birthday: z.iso.date().nullable().optional(),
    bio: text(500).nullable().optional(),
    education: education.partial().refine(nonempty).optional(),
    lifestyle: lifestyle.partial().refine(nonempty).optional(),
    privacy: privacy
      .partial()
      .extend({ fields: privacyFields.partial().refine(nonempty).optional() })
      .refine(nonempty)
      .optional(),
  })
  .refine(nonempty);
export type SelfProfile = z.infer<typeof selfProfileSchema>;
export type ProfilePatch = z.infer<typeof profilePatchSchema>;
