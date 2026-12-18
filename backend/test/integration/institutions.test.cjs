/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves real index ownership, concurrent insertion and caller-owned Institution transactions.
 */
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { useTestDatabase } = require('../support/database.cjs');
const Institution = require('../../dist/modules/institutions/institutions.model');
const {
  createInstitution,
  findInstitutionByEmail,
} = require('../../dist/modules/institutions/institutions.service');
const { toInstitutionDTO } = require('../../dist/modules/institutions/institutions.dto');
const context = useTestDatabase();
const fixture = (slug, overrides = {}) => ({
  name: 'Synthetic College',
  shortName: 'Synthetic',
  slug,
  emailDomains: [`${slug}.synthetic.invalid`],
  registrationEnabled: true,
  ...overrides,
});

before(
  async () => {
    // The run-owned connection deliberately disables automatic collection/index creation.
    // Await both explicit operations and inspect the actual indexes before running any race.
    await Institution.createCollection();
    await Institution.createIndexes();
    const indexes = await Institution.listIndexes();
    for (const [name, key] of [
      ['institution_slug_unique', { slug: 1 }],
      ['institution_domain_unique', { emailDomains: 1 }],
    ]) {
      const index = indexes.find((value) => value.name === name);
      assert.ok(index);
      assert.deepEqual(index.key, key);
      assert.equal(index.unique, true);
      assert.equal(index.partialFilterExpression, undefined);
      assert.notEqual(index.sparse, true);
    }
  },
  { timeout: 10000 },
);

test(
  'save/reload normalizes identity and serializes timestamps; matching is exact',
  { timeout: 15000 },
  async () => {
    const saved = await createInstitution(
      fixture(' EXACT-COLLEGE ', {
        emailDomains: [' STUDENTS.EXACT.SYNTHETIC.INVALID ', 'EXACT.SYNTHETIC.INVALID'],
      }),
    );
    const reloaded = await Institution.findById(saved._id).lean();
    assert.equal(reloaded.slug, 'exact-college');
    assert.ok(reloaded.createdAt instanceof Date);
    assert.ok(reloaded.updatedAt instanceof Date);
    assert.equal(toInstitutionDTO(reloaded).id, saved.id);
    for (const email of [
      ' A.B+tag@STUDENTS.EXACT.SYNTHETIC.INVALID ',
      'employee@exact.synthetic.invalid',
    ]) {
      const found = await findInstitutionByEmail(email);
      assert.equal(found._id.toString(), saved.id);
      assert.equal(found.__v, undefined);
    }
    for (const email of [
      'a@sub.exact.synthetic.invalid',
      'a@exact.synthetic.invalid.evil',
      'a@notexact.synthetic.invalid',
      'a@synthetic.invalid',
    ]) {
      assert.equal(await findInstitutionByEmail(email), null);
    }
  },
);

test(
  'disabled registration never releases domains and lookup still resolves the owner',
  { timeout: 15000 },
  async () => {
    const saved = await createInstitution(
      fixture('disabled-college', {
        registrationEnabled: false,
        emailDomains: ['disabled.synthetic.invalid', 'staff.disabled.synthetic.invalid'],
      }),
    );
    const found = await findInstitutionByEmail('existing@DISABLED.SYNTHETIC.INVALID');
    assert.equal(found.registrationEnabled, false);
    assert.equal(found._id.toString(), saved.id);
    for (const [index, domain] of saved.emailDomains.entries()) {
      await assert.rejects(
        createInstitution(fixture(`competing-disabled-${index}`, { emailDomains: [domain] })),
        (error) => error.errorCode === 'DUPLICATE_RESOURCE',
      );
    }
    const enabled = await createInstitution(fixture('disable-later'));
    await Institution.updateOne({ _id: enabled._id }, { $set: { registrationEnabled: false } });
    await assert.rejects(
      createInstitution(fixture('take-disabled', { emailDomains: enabled.emailDomains })),
      (error) => error.errorCode === 'DUPLICATE_RESOURCE',
    );
    assert.equal(
      (await findInstitutionByEmail(`a@${enabled.emailDomains[0]}`)).registrationEnabled,
      false,
    );
  },
);

test(
  'concurrent normalized slug creation has exactly one winner under the real unique index',
  { timeout: 15000 },
  async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, index) =>
        createInstitution(
          fixture(index % 2 ? ' RACE-SLUG ' : 'race-slug', {
            emailDomains: [`slug-race-${index}.synthetic.invalid`],
          }),
        ),
      ),
    );
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    for (const result of results.filter((result) => result.status === 'rejected')) {
      assert.equal(result.reason.errorCode, 'DUPLICATE_RESOURCE');
    }
    assert.equal(await Institution.countDocuments({ slug: 'race-slug' }), 1);
  },
);

test(
  'concurrent shared domain creation has exactly one owner across registration states',
  { timeout: 15000 },
  async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, index) =>
        createInstitution(
          fixture(`domain-race-${index}`, {
            registrationEnabled: index % 2 === 0,
            emailDomains: [
              index % 2 ? ' SHARED.SYNTHETIC.INVALID ' : 'shared.synthetic.invalid',
              `private-${index}.synthetic.invalid`,
            ],
          }),
        ),
      ),
    );
    const successes = results.filter((result) => result.status === 'fulfilled');
    assert.equal(successes.length, 1);
    for (const result of results.filter((result) => result.status === 'rejected')) {
      assert.equal(result.reason.errorCode, 'DUPLICATE_RESOURCE');
    }
    assert.equal(await Institution.countDocuments({ emailDomains: 'shared.synthetic.invalid' }), 1);
    for (const [index, result] of results.entries()) {
      const owner = await Institution.findOne({
        emailDomains: `private-${index}.synthetic.invalid`,
      });
      assert.equal(owner !== null, result.status === 'fulfilled');
    }
  },
);

test(
  'normalized duplicates inside an array fail before writing any Institution',
  { timeout: 15000 },
  async () => {
    const before = await Institution.countDocuments();
    await assert.rejects(
      createInstitution(
        fixture('intra-array', {
          emailDomains: ['intra.synthetic.invalid', ' INTRA.SYNTHETIC.INVALID '],
        }),
      ),
      (error) => error.errorCode === 'VALIDATION_ERROR',
    );
    assert.equal(await Institution.countDocuments(), before);
  },
);

test(
  'optional ClientSession applies to both creation and lookup across commit and rollback',
  { timeout: 15000 },
  async () => {
    const session = await context.mongoose.startSession();
    const options = { maxCommitTimeMS: 3000, writeConcern: { w: 'majority' } };
    const failure = new Error('Synthetic Institution transaction rollback');
    try {
      await assert.rejects(
        session.withTransaction(async () => {
          const created = await createInstitution(fixture('rollback-college'), session);
          const inside = await findInstitutionByEmail(
            'a@rollback-college.synthetic.invalid',
            session,
          );
          assert.equal(inside._id.toString(), created.id);
          assert.equal(await findInstitutionByEmail('a@rollback-college.synthetic.invalid'), null);
          throw failure;
        }, options),
        (error) => error === failure,
      );
      assert.equal(await findInstitutionByEmail('a@rollback-college.synthetic.invalid'), null);
      await session.withTransaction(async () => {
        await createInstitution(fixture('commit-college'), session);
        assert.ok(await findInstitutionByEmail('a@commit-college.synthetic.invalid', session));
      }, options);
      assert.ok(await findInstitutionByEmail('a@commit-college.synthetic.invalid'));
      assert.equal(session.inTransaction(), false);
    } finally {
      await session.endSession();
    }
  },
);
