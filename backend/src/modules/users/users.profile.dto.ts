/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Shapes the mounted P6 self-profile DTO with strict persistence validation and private defaults.
 */
import { z } from 'zod';
import { toSelfUserDTO } from './users.dto';
import { ApplicationError } from '../../shared/errors';
import {
  profileNameSchema,
  profilePrivacyDefaults,
  selfProfileFieldsSchema,
} from './users.profile.validation';

const optionalFields = selfProfileFieldsSchema.partial();
const sourceSchema = z.object({
  firstName: z
    .string()
    .refine((value) => profileNameSchema.safeParse(value).data === value)
    .optional(),
  lastName: z
    .string()
    .refine((value) => profileNameSchema.safeParse(value).data === value)
    .optional(),
  ...optionalFields.shape,
});

/** Input is a projected lean User, never a document or a request body. Used by mounted GET/PATCH self. */
export function toSelfProfileDTO(source: unknown, institutionSource: unknown) {
  const identity = toSelfUserDTO(source, institutionSource);
  const parsed = sourceSchema.safeParse(source);
  if (!parsed.success || (identity.onboardingState === 'complete' && !parsed.data.firstName))
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const data = parsed.data;
  const fields = selfProfileFieldsSchema.parse({
    birthday: data.birthday === undefined ? null : data.birthday,
    bio: data.bio === undefined ? null : data.bio,
    education:
      data.education === undefined
        ? { program: null, semester: null, expectedGraduation: null }
        : data.education,
    lifestyle:
      data.lifestyle === undefined
        ? { homeCountry: null, city: null, housing: null, languages: null }
        : data.lifestyle,
    privacy: data.privacy === undefined ? profilePrivacyDefaults : data.privacy,
  });
  return {
    ...identity,
    birthday: fields.birthday,
    bio: fields.bio,
    education: {
      program: fields.education.program,
      semester: fields.education.semester,
      expectedGraduation: fields.education.expectedGraduation,
    },
    lifestyle: {
      homeCountry: fields.lifestyle.homeCountry,
      city: fields.lifestyle.city,
      housing: fields.lifestyle.housing,
      languages: fields.lifestyle.languages,
    },
    privacy: {
      profile: fields.privacy.profile,
      presence: fields.privacy.presence,
      fields: { ...fields.privacy.fields },
    },
  };
}
export type SelfProfileDTO = ReturnType<typeof toSelfProfileDTO>;
