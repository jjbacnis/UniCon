/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Applies idempotent Institution creation after target guards; never updates or removes existing data.
 */
import Institution = require('../modules/institutions/institutions.model');
import { createInstitution } from '../modules/institutions/institutions.service';
import type { CreateInstitutionInput } from '../modules/institutions/institutions.validation';
import { ApplicationError } from '../shared/errors';

export type InstitutionApplyOutcome =
  | { status: 'created' | 'noop'; affectedId: string }
  | { status: 'conflict' };

export async function ensureInstitutionIndexes(): Promise<void> {
  await Institution.createCollection();
  await Institution.createIndexes({ maxTimeMS: 10000 });
  const indexes = await Institution.listIndexes();
  for (const [name, field] of [
    ['institution_slug_unique', 'slug'],
    ['institution_domain_unique', 'emailDomains'],
  ]) {
    const index = indexes.find((item) => item.name === name);
    if (
      !index ||
      Object.keys(index.key).length !== 1 ||
      index.key[field] !== 1 ||
      index.unique !== true ||
      index.partialFilterExpression !== undefined ||
      index.sparse === true ||
      (index.collation !== undefined && index.collation.locale !== 'simple')
    ) {
      throw new Error('Required Institution indexes unavailable');
    }
  }
}

export async function applyInstitutionCreation(
  input: CreateInstitutionInput,
): Promise<InstitutionApplyOutcome> {
  // Index creation is idempotent and never uses syncIndexes/dropIndexes. Call only after explicit apply.
  await ensureInstitutionIndexes();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const existing = await Institution.findOne({ slug: input.slug })
      .readConcern('majority')
      .maxTimeMS(5000)
      .lean();
    if (existing) {
      const identical =
        existing.name === input.name &&
        existing.shortName === input.shortName &&
        existing.registrationEnabled === input.registrationEnabled &&
        JSON.stringify([...existing.emailDomains].sort()) ===
          JSON.stringify([...input.emailDomains].sort());
      return identical
        ? { status: 'noop', affectedId: existing._id.toString() }
        : { status: 'conflict' };
    }
    try {
      const created = await createInstitution(input);
      return { status: 'created', affectedId: created._id.toString() };
    } catch (error: unknown) {
      if (!(error instanceof ApplicationError) || error.errorCode !== 'DUPLICATE_RESOURCE')
        throw error;
      // A concurrent winner may now own this slug. Re-read with a bounded retry, never update it.
    }
  }
  return { status: 'conflict' };
}
