/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Exercises Institution validation, schema, DTO and safe internal service boundaries without a database.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const Institution = require('../dist/modules/institutions/institutions.model');
const {
  createInstitutionSchema,
  institutionDomainSchema,
} = require('../dist/modules/institutions/institutions.validation');
const {
  createInstitution,
  findInstitutionByEmail,
} = require('../dist/modules/institutions/institutions.service');
const { toInstitutionDTO } = require('../dist/modules/institutions/institutions.dto');
const input = {
  name: 'Synthetic College',
  shortName: 'Synthetic',
  slug: 'synthetic-college',
  emailDomains: ['students.synthetic.invalid', 'synthetic.invalid'],
  registrationEnabled: true,
};

test('Institution input normalizes curated names, slug and domains with explicit registration flag', async () => {
  const raw = {
    ...input,
    name: ' Synthetic College ',
    shortName: ' Synthetic ',
    slug: ' SYNTHETIC-COLLEGE ',
    emailDomains: [' STUDENTS.SYNTHETIC.INVALID ', 'SYNTHETIC.INVALID'],
  };
  assert.deepEqual(createInstitutionSchema.parse(raw), input);
  const document = new Institution(raw);
  await document.validate();
  assert.equal(document.slug, input.slug);
  assert.deepEqual([...document.emailDomains], input.emailDomains);
  assert.equal(document.name, input.name);
  assert.equal(document.createdAt, undefined);
});

test('Institution strict input rejects internal fields, coercion and unsafe names/slugs', () => {
  for (const extra of [
    { _id: '000000000000000000000001' },
    { createdAt: '2030-01-01' },
    { admin: true },
    { campus: 'Synthetic' },
  ]) {
    assert.equal(createInstitutionSchema.safeParse({ ...input, ...extra }).success, false);
  }
  for (const field of Object.keys(input)) {
    const missing = { ...input };
    delete missing[field];
    assert.equal(createInstitutionSchema.safeParse(missing).success, false);
  }
  for (const changes of [
    { name: '' },
    { name: ' '.repeat(4) },
    { name: 'a\n' },
    { name: 'a'.repeat(201) },
    { shortName: 'a'.repeat(51) },
    { slug: 'a'.repeat(101) },
    { slug: 'a_b' },
    { slug: 'a--b' },
    { slug: '-a' },
    { slug: 'a/' },
    { slug: 'a\n' },
    { registrationEnabled: 'false' },
    { registrationEnabled: 0 },
  ]) {
    assert.equal(createInstitutionSchema.safeParse({ ...input, ...changes }).success, false);
  }
});

test('domains require canonical DNS labels, not wildcards, suffixes, IPs, URLs or Unicode conversion', () => {
  for (const domain of [
    '*.synthetic.invalid',
    '.synthetic.invalid',
    'synthetic.invalid.',
    'https://synthetic.invalid',
    'synthetic.invalid:443',
    'a..invalid',
    '-a.invalid',
    'a-.invalid',
    'a_b.invalid',
    `${'a'.repeat(64)}.invalid`,
    'a'.repeat(254),
    'localhost',
    '127.0.0.1',
    '[::1]',
    'synthetıc.invalid',
    'a@synthetic.invalid',
    'synthetic.invalid\n',
    '\tsynthetic.invalid',
    'syn thetic.invalid',
    'xn--.invalid',
    '',
    null,
  ]) {
    assert.equal(institutionDomainSchema.safeParse(domain).success, false, String(domain));
  }
  assert.equal(institutionDomainSchema.parse(' XN--BCHER-KVA.INVALID '), 'xn--bcher-kva.invalid');
});

test('domain arrays reject empty/oversized lists and duplicates after normalization in validation and model', async () => {
  for (const emailDomains of [
    [],
    ['synthetic.invalid', 'SYNTHETIC.INVALID'],
    [' synthetic.invalid ', 'synthetic.invalid'],
    Array.from({ length: 21 }, (_, i) => `d${i}.invalid`),
    ['synthetic.invalid\n'],
  ]) {
    assert.equal(createInstitutionSchema.safeParse({ ...input, emailDomains }).success, false);
    await assert.rejects(
      new Institution({ ...input, emailDomains }).validate(),
      (error) => error instanceof mongoose.Error.ValidationError,
    );
  }
});

test('Institution DTO is an explicit allowlist with detached domain array and UTC dates', () => {
  const document = new Institution({
    ...input,
    registrationEnabled: false,
    createdAt: new Date('2030-01-01T00:00:00Z'),
    updatedAt: new Date('2030-02-01T00:00:00Z'),
  });
  document.__v = 99;
  const dto = toInstitutionDTO(document);
  assert.deepEqual(dto, {
    id: document._id.toString(),
    ...input,
    registrationEnabled: false,
    createdAt: '2030-01-01T00:00:00.000Z',
    updatedAt: '2030-02-01T00:00:00.000Z',
  });
  dto.emailDomains.push('other.invalid');
  assert.equal(document.emailDomains.length, 2);
});

test('invalid service input fails safely before any persistence or lookup', async (context) => {
  let calls = 0;
  context.mock.method(Institution.prototype, 'save', async () => {
    calls++;
    throw new Error('Unexpected save');
  });
  context.mock.method(Institution, 'findOne', () => {
    calls++;
    throw new Error('Unexpected query');
  });
  for (const raw of [
    { ...input, registrationEnabled: 'false' },
    { ...input, emailDomains: [] },
    { ...input, admin: true },
  ]) {
    await assert.rejects(createInstitution(raw), (error) => error.errorCode === 'VALIDATION_ERROR');
  }
  await assert.rejects(
    findInstitutionByEmail('a@synthetic.invalid\n'),
    (error) => error.errorCode === 'VALIDATION_ERROR',
  );
  assert.equal(calls, 0);
});

test('creation maps only real duplicate-key errors and preserves transaction retry labels', async (context) => {
  const duplicate = new mongoose.mongo.MongoServerError({
    code: 11000,
    errmsg: 'synthetic-internal-sentinel',
  });
  context.mock.method(Institution.prototype, 'save', async () => {
    throw duplicate;
  });
  await assert.rejects(
    createInstitution(input),
    (error) =>
      error.errorCode === 'DUPLICATE_RESOURCE' &&
      !error.message.includes('sentinel') &&
      error.cause === undefined,
  );
  const failure = new mongoose.mongo.MongoServerError({
    code: 112,
    errmsg: 'synthetic-transaction-conflict',
  });
  failure.addErrorLabel('TransientTransactionError');
  context.mock.method(Institution.prototype, 'save', async () => {
    throw failure;
  });
  await assert.rejects(
    createInstitution(input),
    (error) => error === failure && error.hasErrorLabel('TransientTransactionError'),
  );
  const lookalike = { code: 11000, message: 'not a driver instance' };
  context.mock.method(Institution.prototype, 'save', async () => {
    throw lookalike;
  });
  await assert.rejects(createInstitution(input), (error) => error === lookalike);
});
