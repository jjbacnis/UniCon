/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Provides internal creation and exact mailbox-domain lookup with caller-owned transactions.
 */

import type { ClientSession } from 'mongoose';
import mongoose = require('mongoose');
import Institution = require('./institutions.model');
import { createInstitutionSchema } from './institutions.validation';
import { getEmailDomain } from '../users/users.identity';
import { ApplicationError } from '../../shared/errors';

export async function createInstitution(input: unknown, session?: ClientSession) {
  const result = createInstitutionSchema.safeParse(input);
  if (!result.success) throw new ApplicationError('VALIDATION_ERROR');
  try {
    const institution = new Institution(result.data);
    await institution.save({ session });
    return institution;
  } catch (error: unknown) {
    if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
      throw new ApplicationError('DUPLICATE_RESOURCE');
    }
    // Preserve driver error labels for the caller's transaction retry/commit handling.
    throw error;
  }
}

export async function findInstitutionByEmail(input: unknown, session?: ClientSession) {
  const domain = getEmailDomain(input);
  // registrationEnabled gates future User creation, never domain ownership or existing-user login.
  return Institution.findOne(
    { emailDomains: domain },
    {
      _id: 1,
      name: 1,
      shortName: 1,
      slug: 1,
      emailDomains: 1,
      registrationEnabled: 1,
      createdAt: 1,
      updatedAt: 1,
    },
  )
    .session(session ?? null)
    .lean()
    .exec();
}
