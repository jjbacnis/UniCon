/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Covers strict read-only User request envelopes and absence of legacy mutable identity/password schemas.
 */
const assert = require('node:assert/strict'),
  { test } = require('node:test');
const validation = require('../dist/modules/users/users.validation');
test('User reads require physically absent body and empty params/query', () => {
  assert.equal(
    validation.bodylessUserRequestSchema.safeParse({ body: undefined, params: {}, query: {} })
      .success,
    true,
  );
  for (const source of [
    { body: {} },
    { body: { admin: true } },
    { params: { id: 'other' } },
    { query: { page: '1' } },
  ])
    assert.equal(
      validation.bodylessUserRequestSchema.safeParse({
        body: undefined,
        params: {},
        query: {},
        ...source,
      }).success,
      false,
    );
});
test('legacy profile/password/email mutation validation is absent until separately reviewed P6', () => {
  assert.equal(validation.updateProfileRequestSchema, undefined);
});
