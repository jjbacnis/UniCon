/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests P6 input boundaries, private defaults and self DTO isolation alongside mounted profile contracts.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const { Types } = require('mongoose');
const contracts = require('../dist/modules/users/users.profile.validation');
const { toSelfProfileDTO } = require('../dist/modules/users/users.profile.dto');
const { toSelfUserDTO } = require('../dist/modules/users/users.dto');
const { ApplicationError } = require('../dist/shared/errors');
const { document, dereference } = require('./support/openapi.cjs');
const { createRequire } = require('node:module');
const eslintRequire = createRequire(require.resolve('eslint'));
const tooling = createRequire(eslintRequire.resolve('@eslint/eslintrc'));
const Ajv = tooling('ajv');
const validator = new Ajv({ logger: false });
const user = {
  _id: new Types.ObjectId('000000000000000000000001'),
  email: 'student@example.invalid',
  institutionId: new Types.ObjectId('000000000000000000000002'),
  emailVerifiedAt: new Date('2030-01-01T00:00:00Z'),
  onboardingCompletedAt: null,
  status: 'active',
  admin: false,
};
const institution = {
  _id: user.institutionId,
  name: 'Synthetic College',
  shortName: 'Synthetic',
  slug: 'synthetic-college',
};
const envelope = (body) => ({ body, params: {}, query: {} });
const patch = contracts.patchSelfProfileBodySchema;

test('completion separates first profile requirements from already-completed Session elevation', () => {
  assert.deepEqual(contracts.firstCompletionBodySchema.parse({ firstName: '  李-Мария  ' }), {
    firstName: '李-Мария',
  });
  assert.equal(contracts.firstCompletionBodySchema.safeParse({}).success, false);
  assert.deepEqual(contracts.completeOnboardingBodySchema.parse({}), {});
  for (const value of [
    null,
    undefined,
    [],
    { firstName: null },
    { firstName: '' },
    { firstName: '   ' },
    { firstName: 'A\nB' },
    { firstName: 'A\u202eB' },
    { firstName: 'a'.repeat(81) },
    { lastName: '' },
    { birthday: '2000-01-01' },
  ])
    assert.equal(contracts.completeOnboardingBodySchema.safeParse(value).success, false);
  assert.equal(
    contracts.firstCompletionBodySchema.safeParse({ firstName: 'a'.repeat(80) }).success,
    true,
  );
});

test('P6 envelopes reject extra sources and every identity/security/image assignment', () => {
  for (const schema of [
    contracts.completeOnboardingRequestSchema,
    contracts.patchSelfProfileRequestSchema,
  ]) {
    assert.equal(schema.safeParse(envelope({ firstName: 'Synthetic' })).success, true);
    for (const source of [
      { query: { page: '1' } },
      { params: { id: user._id.toString() } },
      { extra: true },
    ])
      assert.equal(
        schema.safeParse({ ...envelope({ firstName: 'Synthetic' }), ...source }).success,
        false,
      );
    for (const field of [
      'email',
      'institutionId',
      'institution',
      'status',
      'admin',
      'password',
      'onboardingCompletedAt',
      'emailVerifiedAt',
      'sessionMutationVersion',
      'credentialVersion',
      'avatarUrl',
      'photoUrl',
      '_id',
      'createdAt',
      'updatedAt',
      'refreshToken',
    ])
      assert.equal(
        schema.safeParse(envelope({ firstName: 'Synthetic', [field]: 'forbidden' })).success,
        false,
      );
  }
});

test('PATCH preserves omission and null, rejects empty containers and replaces only supplied leaves', () => {
  const value = {
    lastName: null,
    education: { program: null },
    privacy: { fields: { bio: 'onlyMe' } },
  };
  assert.deepEqual(patch.parse(value), value);
  assert.equal(Object.hasOwn(patch.parse({ bio: '  About\nme  ' }), 'firstName'), false);
  assert.equal(patch.parse({ bio: '  About\nme  ' }).bio, 'About\nme');
  for (const value of [
    {},
    { firstName: undefined },
    { firstName: null },
    { firstName: '' },
    { education: {} },
    { lifestyle: {} },
    { privacy: {} },
    { privacy: { fields: {} } },
    { education: null },
    { lifestyle: null },
    { privacy: null },
    { privacy: { profile: null } },
    { lifestyle: { languages: [] } },
    { education: { campus: 'Synthetic' } },
    { privacy: { fields: { email: 'everyone' } } },
  ])
    assert.equal(patch.safeParse(value).success, false);
  assert.deepEqual(patch.parse({ lifestyle: { languages: null } }), {
    lifestyle: { languages: null },
  });
});

test('profile values are bounded, calendar-valid, non-coerced and safe Unicode text', () => {
  for (const value of [
    { birthday: '2001-02-29' },
    { birthday: '1899-12-31' },
    { birthday: '2200-01-01' },
    { birthday: '2000-01-01T00:00:00Z' },
    { education: { expectedGraduation: '2030-13' } },
    { education: { expectedGraduation: '2030-01-01' } },
    { education: { semester: '2' } },
    { education: { semester: 0 } },
    { education: { semester: 31 } },
    { education: { semester: 1.5 } },
    { education: { program: 'a'.repeat(121) } },
    { bio: 'a'.repeat(501) },
    { bio: 'a\tb' },
    { lifestyle: { city: 'a'.repeat(101) } },
    { lifestyle: { housing: 'x\u0000' } },
    { lifestyle: { languages: ['English', ' english '] } },
    { lifestyle: { languages: Array.from({ length: 11 }, (_, i) => `Language ${i}`) } },
    { lifestyle: { languages: ['a'.repeat(51)] } },
    { privacy: { profile: 'public' } },
  ])
    assert.equal(patch.safeParse(value).success, false, JSON.stringify(value));
  assert.equal(
    patch.safeParse({
      birthday: '2000-02-29',
      education: { semester: 30, expectedGraduation: '2030-12' },
      lifestyle: { languages: ['English', '日本語'] },
      bio: 'a'.repeat(500),
    }).success,
    true,
  );
});

test('birthday compares with authoritative UTC date without an invented age requirement', () => {
  const now = new Date('2030-05-15T00:00:00Z');
  for (const value of [undefined, null, '1900-01-01', '2030-05-15'])
    assert.doesNotThrow(() => contracts.assertProfileBirthdayAt(value, now));
  assert.throws(() => contracts.assertProfileBirthdayAt('2030-05-16', now), {
    errorCode: 'VALIDATION_ERROR',
  });
  assert.throws(() => contracts.assertProfileBirthdayAt('2001-02-29', now), {
    errorCode: 'VALIDATION_ERROR',
  });
  assert.throws(() => contracts.assertProfileBirthdayAt(null, new Date(NaN)), {
    errorCode: 'AUTHENTICATION_UNAVAILABLE',
  });
});

test('P6 DTO defaults only absent optional extensions, preserves P5 output and grants no public access', () => {
  const previous = toSelfUserDTO(user, institution);
  const dto = toSelfProfileDTO(user, institution);
  assert.deepEqual(toSelfUserDTO(user, institution), previous);
  assert.equal(previous.privacy, undefined);
  assert.equal(dto.birthday, null);
  assert.deepEqual(dto.education, { program: null, semester: null, expectedGraduation: null });
  assert.deepEqual(dto.privacy, contracts.profilePrivacyDefaults);
  assert.ok(Object.values(dto.privacy.fields).every((value) => value === 'onlyMe'));
  dto.privacy.fields.bio = 'everyone';
  assert.equal(toSelfProfileDTO(user, institution).privacy.fields.bio, 'onlyMe');
  assert.equal(contracts.profilePrivacyDefaults.fields.bio, 'onlyMe');
  for (const bad of [
    { admin: 'true' },
    { privacy: null },
    { privacy: {} },
    { education: { program: 'Synthetic' } },
    { bio: ' not canonical ' },
    { firstName: '   ' },
    {
      lifestyle: {
        homeCountry: null,
        city: null,
        housing: null,
        languages: ['English', 'english'],
      },
    },
    { onboardingCompletedAt: new Date('2030-01-02T00:00:00Z') },
  ])
    assert.throws(() => toSelfProfileDTO({ ...user, ...bad }, institution), {
      errorCode: 'AUTHENTICATION_UNAVAILABLE',
    });
});

test('P6 self DTO has an explicit recursive allowlist and matches its mounted OpenAPI schema', () => {
  const sentinel = 'must-not-leak';
  const dto = toSelfProfileDTO(
    {
      ...user,
      firstName: 'Synthetic',
      password: sentinel,
      sessionMutationVersion: 12,
      currentTokenDigest: sentinel,
      toJSON() {
        throw new Error('Full serialization forbidden');
      },
    },
    { ...institution, emailDomains: [sentinel] },
  );
  assert.equal(JSON.stringify(dto).includes(sentinel), false);
  const schema = document.components.schemas.SelfProfileResponse;
  const validate = validator.compile({ ...schema, components: document.components });
  assert.equal(validate({ success: true, data: dto }), true, JSON.stringify(validate.errors));
  assert.equal(validate({ success: true, data: { ...dto, admin: true } }), false);
  const completion = document.paths['/api/users/me/complete-onboarding'].post;
  assert.equal(completion['x-implementation-status'], 'implemented-mounted');
  const completionResponse = completion.responses['200'].content['application/json'].schema;
  assert.equal(
    dereference(completionResponse.allOf[0]),
    document.components.schemas.AccessResponse,
  );
  const validateAccess = validator.compile({
    ...completionResponse,
    components: document.components,
  });
  const access = {
    success: true,
    data: { accessToken: 'synthetic', expiresIn: 900, scope: 'full' },
  };
  assert.equal(validateAccess(access), true);
  assert.equal(validateAccess({ ...access, data: { ...access.data, scope: 'onboarding' } }), false);
});

test('P6 documented input contracts agree with parsed schema output and reject protected fields', () => {
  for (const [name, schema, values] of [
    [
      'CompleteOnboardingBody',
      contracts.completeOnboardingBodySchema,
      [{}, { firstName: 'Synthetic' }, { lastName: null }],
    ],
    [
      'PatchSelfProfileBody',
      patch,
      [
        { birthday: '2000-02-29' },
        { education: { program: null } },
        { privacy: { fields: { lastName: 'friends' } } },
        { lifestyle: { languages: ['English'] } },
      ],
    ],
  ]) {
    const validate = validator.compile({
      ...document.components.schemas[name],
      components: document.components,
    });
    for (const value of values)
      assert.equal(validate(schema.parse(value)), true, JSON.stringify(validate.errors));
    assert.equal(validate({ admin: true }), false);
  }
  for (const value of [document.paths['/api/users/me'].patch]) {
    assert.equal(value['x-implementation-status'], 'implemented-mounted');
    for (const [status, response] of Object.entries(value.responses)) {
      if (status === '200') continue;
      const schema = dereference(response).content['application/json'].schema;
      const codes = schema.allOf[1].properties.code.enum;
      assert.ok(codes.length > 0);
      for (const code of codes) assert.equal(new ApplicationError(code).status, Number(status));
    }
  }
});
