/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Stores Institutions with exclusive domain ownership, including when registration is disabled.
 */

import mongoose = require('mongoose');
import { createInstitutionSchema } from './institutions.validation';

interface InstitutionFields {
  name: string;
  shortName: string;
  slug: string;
  emailDomains: string[];
  registrationEnabled: boolean;
  registrationMutationVersion?: number;
  createdAt: Date;
  updatedAt: Date;
}

const institutionSchema = new mongoose.Schema<InstitutionFields>(
  {
    name: { type: String, required: true },
    shortName: { type: String, required: true },
    slug: { type: String, required: true },
    emailDomains: { type: [String], required: true, default: undefined },
    registrationEnabled: { type: Boolean, required: true },
    registrationMutationVersion: {
      type: Number,
      default: 0,
      select: false,
      min: 0,
      max: Number.MAX_SAFE_INTEGER - 1,
      validate: Number.isSafeInteger,
    },
  },
  {
    collection: 'institutions',
    timestamps: true,
    strict: 'throw',
    autoCreate: false,
    autoIndex: false,
  },
);

// A unique multikey index enforces cross-document ownership, not uniqueness within one array.
// https://www.mongodb.com/docs/manual/core/indexes/index-types/index-multikey/
institutionSchema.index({ slug: 1 }, { unique: true, name: 'institution_slug_unique' });
institutionSchema.index({ emailDomains: 1 }, { unique: true, name: 'institution_domain_unique' });

institutionSchema.pre('validate', function () {
  const result = createInstitutionSchema.safeParse({
    name: this.name,
    shortName: this.shortName,
    slug: this.slug,
    emailDomains: this.emailDomains,
    registrationEnabled: this.registrationEnabled,
  });
  if (result.success) {
    this.set(result.data);
    return;
  }
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (typeof field === 'string') this.invalidate(field, 'Invalid institution data');
  }
});

const Institution = mongoose.model<InstitutionFields>('Institution', institutionSchema);
export = Institution;
