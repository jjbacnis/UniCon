/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Preserves thin-controller validated-local/current-actor and safe failure boundaries for read-only Users.
 */
const assert = require('node:assert/strict'),
  { test } = require('node:test');
const controller = require('../dist/modules/users/users.controller');
async function invoke(
  handler,
  req = {},
  locals = { validated: { body: undefined, params: {}, query: {} } },
) {
  let data, error;
  await handler(
    req,
    {
      locals,
      json: (value) => {
        data = value;
      },
    },
    (value) => {
      error = value;
    },
  );
  return { data, error };
}
test('read handlers use current actor, service-owned explicit DTO and original response envelopes', async () => {
  const dto = { id: 'synthetic' },
    c = controller({
      me: async (id) => {
        assert.equal(id, 'current');
        return dto;
      },
      usersList: async () => [dto],
    });
  assert.deepEqual((await invoke(c.me, { actor: { id: 'current' } })).data, {
    success: true,
    data: dto,
  });
  assert.deepEqual((await invoke(c.usersList, { actor: { id: 'current' } })).data, {
    success: true,
    message: 'Users List Retrieved Successfully',
    data: [dto],
  });
});
test('missing validation or actor cannot be substituted with raw body/token claims; read failures forward once', async () => {
  let calls = 0;
  const failure = new Error('synthetic');
  const c = controller({
    me: async () => {
      calls++;
      throw failure;
    },
    usersList: async () => {
      calls++;
      throw failure;
    },
  });
  for (const handler of [c.me, c.usersList]) {
    assert.ok((await invoke(handler, { auth: { id: 'untrusted' } })).error);
    assert.ok((await invoke(handler, { actor: { id: 'current' } }, {})).error);
    assert.equal((await invoke(handler, { actor: { id: 'current' } })).error, failure);
  }
  assert.equal(calls, 2);
});
