/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks the deployment HTTP boundary with a synthetic API and no database or mail.
 */
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const { createFrontendHandler } = require('./render-server.cjs');

test('same-origin demo serves SPA routes and retains API errors without exposing files', async () => {
  const calls = [];
  const app = createFrontendHandler(
    (req, res) => {
      calls.push(req.url);
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 'ROUTE_NOT_FOUND' }));
    },
    path.resolve(__dirname, '../dist'),
  );
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const route of ['/', '/auth', '/profile', '/feed']) {
      const response = await fetch(base + route, { headers: { Accept: 'text/html' } });
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /text\/html/);
      assert.match(response.headers.get('content-security-policy'), /default-src 'self'/);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.match(await response.text(), /<div id="root">/);
    }
    const api = await fetch(base + '/api/missing?example=1');
    assert.equal(api.status, 404);
    assert.deepEqual(await api.json(), { code: 'ROUTE_NOT_FOUND' });
    assert.deepEqual(calls, ['/api/missing?example=1']);
    const uppercaseApi = await fetch(base + '/API/missing');
    assert.equal(uppercaseApi.status, 404);
    assert.deepEqual(await uppercaseApi.json(), { code: 'ROUTE_NOT_FOUND' });
    for (const route of ['/.env', '/deploy/render-server.cjs', '/assets/missing.js']) {
      assert.equal((await fetch(base + route)).status, 404);
    }
    assert.equal((await fetch(base + '/profile', { method: 'POST' })).status, 404);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
