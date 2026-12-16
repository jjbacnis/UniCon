/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Validates projected persisted facts and constructs separate explicit self/administrator allowlists.
 */
import { Types } from 'mongoose';
import { z } from 'zod';
import { ApplicationError } from '../../shared/errors';
import { normalizedEmailSchema } from './users.identity';
import { createInstitutionSchema } from '../institutions/institutions.validation';
const email = z.string().refine((value) => normalizedEmailSchema.safeParse(value).data === value);
const account = z.object({
  _id: z.instanceof(Types.ObjectId),
  email,
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  admin: z.boolean(),
  status: z.enum(['active', 'suspended', 'deleted']),
});
const self = account.extend({
  institutionId: z.instanceof(Types.ObjectId),
  emailVerifiedAt: z.date().refine((date) => date.getTime() >= 0),
  onboardingCompletedAt: z.date().nullable(),
  avatarUrl: z.url().optional(),
});
const institution = z.object({
  _id: z.instanceof(Types.ObjectId),
  name: z
    .string()
    .refine((value) => createInstitutionSchema.shape.name.safeParse(value).data === value),
  shortName: z
    .string()
    .refine((value) => createInstitutionSchema.shape.shortName.safeParse(value).data === value),
  slug: z
    .string()
    .refine((value) => createInstitutionSchema.shape.slug.safeParse(value).data === value),
});
export function toSelfUserDTO(source: unknown, institutionSource: unknown) {
  const user = self.safeParse(source),
    college = institution.safeParse(institutionSource);
  if (
    !user.success ||
    !college.success ||
    !user.data.institutionId.equals(college.data._id) ||
    (user.data.onboardingCompletedAt && user.data.onboardingCompletedAt < user.data.emailVerifiedAt)
  )
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const data = user.data;
  return {
    id: data._id.toHexString(),
    email: data.email,
    emailVerifiedAt: data.emailVerifiedAt.toISOString(),
    institution: {
      id: college.data._id.toHexString(),
      name: college.data.name,
      shortName: college.data.shortName,
      slug: college.data.slug,
    },
    ...(data.firstName === undefined ? {} : { firstName: data.firstName }),
    ...(data.lastName === undefined ? {} : { lastName: data.lastName }),
    ...(data.avatarUrl === undefined ? {} : { avatarUrl: data.avatarUrl }),
    onboardingCompletedAt: data.onboardingCompletedAt?.toISOString() ?? null,
    onboardingState: data.onboardingCompletedAt ? ('complete' as const) : ('incomplete' as const),
  };
}
export function toAdminUserDTO(source: unknown) {
  const parsed = account.safeParse(source);
  if (!parsed.success) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const data = parsed.data;
  return {
    id: data._id.toHexString(),
    email: data.email,
    ...(data.firstName === undefined ? {} : { firstName: data.firstName }),
    ...(data.lastName === undefined ? {} : { lastName: data.lastName }),
    fullName: [data.firstName, data.lastName].filter(Boolean).join(' '),
    admin: data.admin,
    status: data.status,
  };
}
export type SelfUserDTO = ReturnType<typeof toSelfUserDTO>;
export type AdminUserDTO = ReturnType<typeof toAdminUserDTO>;
