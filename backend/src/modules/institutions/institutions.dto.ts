/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Maps internal Institution records through an explicit allowlist; no public catalog is mounted.
 */

import type Institution = require('./institutions.model');

type InstitutionSource = Pick<
  ReturnType<typeof Institution.hydrate>,
  | '_id'
  | 'name'
  | 'shortName'
  | 'slug'
  | 'emailDomains'
  | 'registrationEnabled'
  | 'createdAt'
  | 'updatedAt'
>;

export interface InstitutionDTO {
  id: string;
  name: string;
  shortName: string;
  slug: string;
  emailDomains: string[];
  registrationEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export function toInstitutionDTO(institution: InstitutionSource): InstitutionDTO {
  return {
    id: institution._id.toString(),
    name: institution.name,
    shortName: institution.shortName,
    slug: institution.slug,
    emailDomains: [...institution.emailDomains],
    registrationEnabled: institution.registrationEnabled,
    createdAt: institution.createdAt.toISOString(),
    updatedAt: institution.updatedAt.toISOString(),
  };
}
