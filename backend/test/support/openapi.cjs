/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks the documented P5 JSON Schema subset using parsers already locked in ESLint's toolchain.
 */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createRequire } = require('node:module');
// Resolve from the package that declares these tools, rather than relying on npm hoisting.
const eslintRequire = createRequire(require.resolve('eslint'));
const configurationRequire = createRequire(eslintRequire.resolve('@eslint/eslintrc'));
const yaml = configurationRequire('js-yaml');
const Ajv = configurationRequire('ajv');
const document = yaml.load(readFileSync(resolve(__dirname, '../../../docs/openapi.yaml'), 'utf8'));
const validator = new Ajv({ allErrors: false, logger: false });
const cache = new Map();
function dereference(value) {
  if (!value.$ref) return value;
  assert.ok(value.$ref.startsWith('#/'), 'Only local OpenAPI references are supported');
  const found = value.$ref
    .slice(2)
    .split('/')
    .reduce((entry, key) => entry?.[key], document);
  assert.ok(found, `Unresolved OpenAPI reference: ${value.$ref}`);
  return found;
}
function operation(method, path) {
  const value = document.paths[path]?.[method.toLowerCase()];
  assert.ok(value, `Undocumented P5 operation: ${method} ${path}`);
  return value;
}
function assertResponse(method, path, reply) {
  const response = dereference(operation(method, path).responses[String(reply.status)] ?? {});
  assert.ok(
    Object.keys(response).length,
    `Undocumented P5 status: ${method} ${path} ${reply.status}`,
  );
  assert.equal(reply.headers['cache-control'], 'private, no-store');
  assert.match(reply.headers['x-request-id'], /^[a-f0-9-]{36}$/);
  if (reply.status === 204) {
    assert.ok(reply.body === undefined || reply.body === null || reply.body === '');
    assert.equal(response.content, undefined);
    return;
  }
  const schema = response.content?.['application/json']?.schema;
  assert.ok(schema, 'P5 JSON response schema is required');
  let validate = cache.get(schema);
  if (!validate) {
    // These component schemas use draft-07-compatible keywords. This is not a full OAS 3.1 validator.
    validate = validator.compile({ ...schema, components: document.components });
    cache.set(schema, validate);
  }
  assert.ok(
    validate(reply.body),
    `P5 response violates its documented schema: ${method} ${path} ${reply.status}`,
  );
}
module.exports = { document, dereference, operation, assertResponse };
