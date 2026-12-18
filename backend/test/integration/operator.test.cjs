/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Runs operator apply logic only inside the existing run-owned connection/cleanup safety boundary.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { useTestDatabase } = require('../support/database.cjs');
const Institution = require('../../dist/modules/institutions/institutions.model');
const {
  createInstitutionSchema,
} = require('../../dist/modules/institutions/institutions.validation');
const {
  applyInstitutionCreation,
  ensureInstitutionIndexes,
} = require('../../dist/operator/institutions-create');
useTestDatabase();
const fixture = (slug, changes = {}) =>
  createInstitutionSchema.parse({
    name: 'Synthetic Operator College',
    shortName: 'Synthetic',
    slug,
    emailDomains: [`${slug}.operator.invalid`],
    registrationEnabled: true,
    ...changes,
  });

before(
  async () => {
    // Build and inspect real indexes before concurrent command operations; never relax CLI target guards.
    await ensureInstitutionIndexes();
    const indexes = await Institution.listIndexes();
    assert.equal(indexes.find((index) => index.name === 'institution_domain_unique').unique, true);
    assert.equal(indexes.find((index) => index.name === 'institution_slug_unique').unique, true);
  },
  { timeout: 15000 },
);

test(
  'operator create then identical retry is a no-op preserving identity, timestamps and fields',
  { timeout: 15000 },
  async () => {
    const input = fixture('operator-idempotent', {
      emailDomains: ['students.operator-idempotent.invalid', 'operator-idempotent.invalid'],
    });
    const created = await applyInstitutionCreation(input);
    assert.equal(created.status, 'created');
    const original = await Institution.findById(created.affectedId).lean();
    const repeated = await applyInstitutionCreation({
      ...input,
      emailDomains: [...input.emailDomains].reverse(),
    });
    assert.deepEqual(repeated, { status: 'noop', affectedId: created.affectedId });
    assert.deepEqual(await Institution.findById(created.affectedId).lean(), original);
  },
);

test(
  'concurrent identical operator commands create one Institution and converge on the same ID',
  { timeout: 15000 },
  async () => {
    const input = fixture('operator-concurrent');
    const results = await Promise.all(
      Array.from({ length: 20 }, () => applyInstitutionCreation(input)),
    );
    assert.equal(results.filter((result) => result.status === 'created').length, 1);
    assert.equal(results.filter((result) => result.status === 'noop').length, 19);
    assert.equal(new Set(results.map((result) => result.affectedId)).size, 1);
    assert.equal(await Institution.countDocuments({ slug: input.slug }), 1);
  },
);

test(
  'different slug fields conflict without updating existing data or releasing disabled domains',
  { timeout: 15000 },
  async () => {
    const input = fixture('operator-conflict', { registrationEnabled: false });
    const created = await applyInstitutionCreation(input);
    const original = await Institution.findById(created.affectedId).lean();
    for (const changes of [
      { name: 'Different Synthetic' },
      { shortName: 'Different' },
      { registrationEnabled: true },
      { emailDomains: ['different.operator.invalid'] },
    ]) {
      assert.deepEqual(await applyInstitutionCreation({ ...input, ...changes }), {
        status: 'conflict',
      });
    }
    assert.deepEqual(
      await applyInstitutionCreation(
        fixture('operator-domain-conflict', { emailDomains: input.emailDomains }),
      ),
      { status: 'conflict' },
    );
    assert.deepEqual(await Institution.findById(created.affectedId).lean(), original);
  },
);

test(
  'concurrent different Institutions cannot take ownership of the same domain',
  { timeout: 15000 },
  async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        applyInstitutionCreation(
          fixture(`operator-owner-${index}`, {
            emailDomains: ['exclusive.operator.invalid'],
            registrationEnabled: index % 2 === 0,
          }),
        ),
      ),
    );
    assert.equal(results.filter((result) => result.status === 'created').length, 1);
    assert.equal(results.filter((result) => result.status === 'conflict').length, 9);
    assert.equal(
      await Institution.countDocuments({ emailDomains: 'exclusive.operator.invalid' }),
      1,
    );
  },
);
