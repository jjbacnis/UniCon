/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks application composition headers and private browser-auth fixtures over real loopback HTTP.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const { once } = require('node:events');
const { useTestDatabase } = require('../support/database.cjs');
const { applicationSettings } = require('../support/authentication-config.cjs');
const { browserHarness } = require('../support/browser-harness.cjs');
const context = useTestDatabase();

test(
  'real HTTP enforces CORS, guarded browser mutations and cookie transport',
  { timeout: 15000 },
  async (testContext) => {
    const harness = browserHarness(applicationSettings());
    const production = browserHarness(
      applicationSettings({
        NODE_ENV: 'production',
        browser: {
          apiOrigin: 'https://api.unicon.example',
          siteDomain: 'unicon.example',
          origins: ['https://app.unicon.example'],
          trustedProxyCidrs: [],
        },
      }),
    );
    const servers = [context.app, harness.app, production.app].map((app) =>
      app.listen(0, '127.0.0.1'),
    );
    testContext.after(
      async () => {
        for (const server of servers) {
          server.closeAllConnections();
          if (server.listening)
            await new Promise((resolve, reject) =>
              server.close((error) => (error ? reject(error) : resolve())),
            );
        }
      },
      { timeout: 5000 },
    );
    await Promise.all(servers.map((server) => once(server, 'listening')));
    const [api, fixture, productionFixture] = servers.map(
      (server) => `http://127.0.0.1:${server.address().port}`,
    );
    const origin = 'http://localhost:5173';
    const request = (base, path, options = {}) =>
      fetch(`${base}${path}`, { ...options, signal: AbortSignal.timeout(3000) });

    const health = await request(api, '/api/health', { headers: { origin } });
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('access-control-allow-origin'), origin);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-powered-by'), null);
    await health.arrayBuffer();
    const preflight = await request(api, '/api/auth/request-code', {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'Content-Type, X-UniCon-Client',
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
    assert.equal(preflight.headers.get('cache-control'), 'private, no-store');
    assert.equal(preflight.headers.get('set-cookie'), null);

    for (const [headers, expected] of [
      [{}, 'AUTH_ORIGIN_FORBIDDEN'],
      [{ origin: 'null' }, 'AUTH_ORIGIN_FORBIDDEN'],
      [{ origin: 'https://evil.invalid', 'x-unicon-client': 'web' }, 'AUTH_ORIGIN_FORBIDDEN'],
      [{ origin }, 'AUTH_CLIENT_REQUIRED'],
    ]) {
      const denied = await request(fixture, '/cookie', { method: 'POST', headers });
      assert.equal(denied.status, 403);
      assert.equal((await denied.json()).code, expected);
      assert.equal(denied.headers.get('set-cookie'), null);
    }
    assert.equal(harness.mutations(), 0);
    const validHeaders = { origin, 'x-unicon-client': 'web' };
    const wrongType = await request(fixture, '/body', {
      method: 'POST',
      headers: { ...validHeaders, 'content-type': 'text/plain' },
      body: '{}',
    });
    assert.equal(wrongType.status, 415);
    await wrongType.arrayBuffer();
    const large = await request(api, '/api/auth/request-code', {
      method: 'POST',
      headers: { ...validHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ data: 'a'.repeat(8192) }),
    });
    assert.equal(large.status, 413);
    assert.equal((await large.json()).code, 'PAYLOAD_TOO_LARGE');
    assert.equal(large.headers.get('cache-control'), 'private, no-store');
    const cookie = await request(fixture, '/cookie', { method: 'POST', headers: validHeaders });
    assert.equal(cookie.status, 204);
    assert.match(cookie.headers.get('set-cookie'), /^unicon-refresh-dev=/);
    assert.match(cookie.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    const clear = await request(fixture, '/clear', { method: 'POST', headers: validHeaders });
    assert.equal(clear.status, 204);
    assert.match(clear.headers.get('set-cookie'), /Expires=Thu, 01 Jan 1970/);
    assert.equal(harness.mutations(), 2);
    // HTTP only observes Set-Cookie bytes; actual HTTPS browser persistence is deployment/P7 acceptance.
    const secure = await request(productionFixture, '/cookie', {
      method: 'POST',
      headers: {
        origin: 'https://app.unicon.example',
        'x-unicon-client': 'web',
      },
    });
    assert.equal(secure.status, 204);
    assert.match(secure.headers.get('set-cookie'), /^__Host-unicon-refresh=/);
    assert.match(secure.headers.get('set-cookie'), /; Secure/);
    assert.doesNotMatch(secure.headers.get('set-cookie'), /; Domain=/);
    const secureClear = await request(productionFixture, '/clear', {
      method: 'POST',
      headers: {
        origin: 'https://app.unicon.example',
        'x-unicon-client': 'web',
      },
    });
    assert.equal(secureClear.status, 204);
    assert.match(secureClear.headers.get('set-cookie'), /^__Host-unicon-refresh=;/);
    assert.match(secureClear.headers.get('set-cookie'), /; Secure/);
    assert.doesNotMatch(secureClear.headers.get('set-cookie'), /; Domain=/);
  },
);
