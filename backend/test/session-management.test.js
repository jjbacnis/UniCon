/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests exact Session DTOs and cryptographic entry boundaries without persistence or network.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Types } = require('mongoose');
const { toSessionDTO } = require('../dist/modules/sessions/sessions.dto');
const { createSessionManagement } = require('../dist/modules/sessions/sessions.management.service');
test('SessionDTO exposes precisely the OpenAPI allowlist and ISO UTC dates', () => {
  const now = new Date('2035-01-01T00:00:00Z');
  const row = {
    _id: new Types.ObjectId(),
    name: '<$name>',
    browser: 'Unknown browser',
    os: 'Unknown OS',
    createdAt: now,
    lastActiveAt: now,
    currentTokenDigest: Buffer.alloc(32),
    email: 'private@college.invalid',
  };
  assert.deepEqual(toSessionDTO(row), {
    id: row._id.toHexString(),
    name: '<$name>',
    browser: 'Unknown browser',
    os: 'Unknown OS',
    createdAt: now.toISOString(),
    lastActiveAt: now.toISOString(),
  });
});
test('management service verifies raw Access before any database lookup and rejects unsafe configuration', async () => {
  const options = {
    connection: {},
    environment: 'test',
    tokens: {
      verify: () => {
        throw Error('crypto rejected');
      },
    },
    transactions: {},
    maxActiveSessions: 20,
  };
  await assert.rejects(
    createSessionManagement(options).list({ sub: 'fabricated' }),
    /crypto rejected/,
  );
  assert.throws(() =>
    createSessionManagement({ ...options, environment: 'production', testClock: () => new Date() }),
  );
  assert.throws(() => createSessionManagement({ ...options, maxActiveSessions: 0 }));
});

const express = require('express');
const { dispatch } = require('./support/http.cjs');
const { assertResponse } = require('./support/openapi.cjs');
const { requestContext } = require('../dist/middleware/request-context');
const { errorHandler } = require('../dist/middleware/error-handler');
const {
  createSessionManagementRouter,
} = require('../dist/modules/sessions/sessions.management.http');
const {
  renameSessionRequestSchema,
} = require('../dist/modules/sessions/sessions.management.validation');
function harness(service) {
  const app = express();
  app.use(requestContext);
  app.use('/api/sessions', createSessionManagementRouter({ service }));
  app.use(errorHandler);
  return app;
}
test('naming envelope reuses trimmed bounded nullable constraints and rejects extra sources', () => {
  const request = {
    params: { id: new Types.ObjectId().toHexString() },
    query: {},
    body: { name: ' Device ' },
  };
  assert.equal(renameSessionRequestSchema.parse(request).body.name, 'Device');
  for (const name of [null, 'x'.repeat(50), '$scope', '<script>'])
    assert.equal(
      renameSessionRequestSchema.safeParse({ ...request, body: { name } }).success,
      true,
    );
  for (const body of [
    {},
    { name: '' },
    { name: '   ' },
    { name: 'x'.repeat(51) },
    { name: 'bad\nname' },
    { name: 'valid', admin: true },
    { name: { $ne: null } },
  ])
    assert.equal(renameSessionRequestSchema.safeParse({ ...request, body }).success, false);
  assert.equal(
    renameSessionRequestSchema.safeParse({ ...request, query: { scope: 'all' } }).success,
    false,
  );
});
test('GET/PATCH use success/data envelopes and ignore browser context and arbitrary refresh cookies', async () => {
  const id = new Types.ObjectId().toHexString();
  let calls = 0;
  const app = harness({
    list: async (raw) => {
      calls++;
      assert.equal(raw, 'fixture');
      return { sessions: [] };
    },
    rename: async (input) => {
      calls++;
      assert.deepEqual(input, { accessToken: 'fixture', targetId: id, name: '$scope' });
      return { id, name: input.name };
    },
  });
  for (const origin of [undefined, 'null', 'https://untrusted.invalid']) {
    const headers = {
      authorization: 'Bearer fixture',
      cookie: 'unicon-refresh-dev=not-trusted',
      ...(origin ? { origin } : {}),
    };
    const list = await dispatch(app, { url: '/api/sessions', headers });
    const rename = await dispatch(app, {
      method: 'PATCH',
      url: `/api/sessions/${id}`,
      headers,
      body: '{"name":"$scope"}',
    });
    assert.deepEqual(list.body, { success: true, data: { sessions: [] } });
    assert.deepEqual(rename.body, { success: true, data: { id, name: '$scope' } });
    for (const response of [list, rename]) {
      assert.equal(response.status, 200);
      assert.equal(response.headers['cache-control'], 'private, no-store');
      assert.equal(response.headers['set-cookie'], undefined);
    }
  }
  assert.equal(calls, 6);
});
test('strict HTTP validation rejects bodies/query/media/duplicate headers before service execution', async () => {
  let calls = 0;
  const id = new Types.ObjectId().toHexString();
  const app = harness({
    list: async () => {
      calls++;
    },
    rename: async () => {
      calls++;
    },
  });
  const requests = [
    { url: '/api/sessions', body: '{}' },
    { url: '/api/sessions?extra=1' },
    ...['text/plain', 'application/x-www-form-urlencoded', 'application/octet-stream'].map(
      (type) => ({
        method: 'PATCH',
        url: `/api/sessions/${id}`,
        headers: { 'content-type': type },
        body: '{"name":"Device"}',
      }),
    ),
    { method: 'PATCH', url: `/api/sessions/${id}`, body: '{"name":""}' },
    { method: 'PATCH', url: `/api/sessions/${id}?extra=1`, body: '{"name":null}' },
    { method: 'PATCH', url: `/api/sessions/${id}`, body: '{invalid' },
    {
      method: 'PATCH',
      url: `/api/sessions/${id}`,
      body: JSON.stringify({ name: 'x'.repeat(9000) }),
    },
    { method: 'PATCH', url: '/api/sessions/invalid', body: '{"name":null}' },
  ];
  for (const request of requests) {
    const response = await dispatch(app, {
      ...request,
      headers: { authorization: 'Bearer fixture', ...request.headers },
    });
    assert.ok(response.status >= 400);
    assertResponse(
      request.method ?? 'GET',
      request.method === 'PATCH' ? '/api/sessions/{id}' : '/api/sessions',
      response,
    );
    assert.equal(response.headers['set-cookie'], undefined);
    assert.equal(response.headers['cache-control'], 'private, no-store');
  }
  const duplicate = await dispatch(app, {
    url: '/api/sessions',
    headers: { authorization: 'Bearer fixture' },
    rawHeaders: ['Authorization', 'Bearer fixture', 'Authorization', 'Bearer fixture'],
  });
  assert.equal(duplicate.body.code, 'ACCESS_TOKEN_MALFORMED');
  const duplicateType = await dispatch(app, {
    method: 'PATCH',
    url: `/api/sessions/${id}`,
    body: '{"name":null}',
    headers: { authorization: 'Bearer fixture' },
    rawHeaders: [
      'Content-Type',
      'application/json',
      'Content-Type',
      'application/json',
      'Authorization',
      'Bearer fixture',
    ],
  });
  assert.equal(duplicateType.status, 415);
  assert.equal(calls, 0);
});
