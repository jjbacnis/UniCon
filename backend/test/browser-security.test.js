/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies HTTP browser boundaries, proxy trust, transport headers and refresh cookie lifetimes.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const createApplication = require('../dist/config/express');
const { createRefreshCookie } = require('../dist/modules/auth/auth.cookies');
const { applicationSettings } = require('./support/authentication-config.cjs');
const { browserHarness } = require('./support/browser-harness.cjs');
const { dispatch } = require('./support/http.cjs');
const origin = 'http://localhost:5173';
const validHeaders = { origin, 'x-unicon-client': 'web' };

function quiet(context) {
  context.mock.method(console, 'info', () => {});
}
function productionSettings() {
  return applicationSettings({
    NODE_ENV: 'production',
    browser: {
      apiOrigin: 'https://api.unicon.example',
      siteDomain: 'unicon.example',
      origins: ['https://app.unicon.example'],
      trustedProxyCidrs: [],
    },
  });
}

test('CORS admits explicit origins, exposes client headers and does not authorize ordinary routes', async (context) => {
  quiet(context);
  const app = createApplication(applicationSettings());
  const allowed = await dispatch(app, { url: '/api/health', headers: { origin } });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers['access-control-allow-origin'], origin);
  assert.equal(allowed.headers['access-control-allow-credentials'], 'true');
  assert.equal(allowed.headers['access-control-expose-headers'], 'Retry-After,X-Request-ID');
  for (const headers of [{}, { origin: 'null' }, { origin: 'https://evil.invalid' }]) {
    const result = await dispatch(app, { url: '/api/health', headers });
    assert.equal(result.status, 200);
    assert.equal(result.headers['access-control-allow-origin'], undefined);
    assert.equal(result.headers.vary, 'Origin');
  }
});

test('preflight is handled before auth/parsing and does not execute mutations', async () => {
  const harness = browserHarness(applicationSettings());
  const preflight = {
    origin,
    'access-control-request-method': 'POST',
    'access-control-request-headers': 'Content-Type, Authorization, X-UniCon-Client',
  };
  const result = await dispatch(harness.app, {
    method: 'OPTIONS',
    url: '/body',
    headers: preflight,
  });
  assert.equal(result.status, 204);
  assert.equal(result.body, undefined);
  assert.equal(result.headers['set-cookie'], undefined);
  assert.equal(result.headers['access-control-allow-origin'], origin);
  assert.equal(
    result.headers['access-control-allow-headers'],
    'Content-Type,Authorization,X-UniCon-Client,X-UniCon-Context',
  );
  for (const changes of [
    { origin: 'null' },
    { origin: 'https://evil.invalid' },
    { 'access-control-request-method': 'TRACE' },
    { 'access-control-request-headers': 'X-Unknown' },
  ]) {
    const denied = await dispatch(harness.app, {
      method: 'OPTIONS',
      url: '/body',
      headers: { ...preflight, ...changes },
    });
    assert.ok([400, 403].includes(denied.status));
    assert.equal(denied.headers['access-control-allow-origin'], undefined);
  }
  assert.equal(harness.mutations(), 0);
});

for (const [name, value] of Object.entries({
  missing: undefined,
  null: 'null',
  malformed: 'not-an-origin',
  list: `${origin}, https://evil.invalid`,
  path: `${origin}/`,
  whitespace: ` ${origin}`,
  untrusted: 'https://evil.invalid',
})) {
  test(`browser auth rejects ${name} Origin without mutation or cookie`, async () => {
    const harness = browserHarness(applicationSettings());
    const headers = { 'x-unicon-client': 'web', ...(value === undefined ? {} : { origin: value }) };
    const result = await dispatch(harness.app, { method: 'POST', url: '/cookie', headers });
    assert.equal(result.status, 403);
    assert.equal(result.body.code, 'AUTH_ORIGIN_FORBIDDEN');
    assert.equal(result.headers['cache-control'], 'private, no-store');
    assert.equal(result.headers['set-cookie'], undefined);
    assert.equal(harness.mutations(), 0);
  });
}

test('duplicate raw origins and client headers fail closed', async () => {
  const harness = browserHarness(applicationSettings());
  for (const [field, code] of [
    ['Origin', 'AUTH_ORIGIN_FORBIDDEN'],
    ['X-UniCon-Client', 'AUTH_CLIENT_REQUIRED'],
  ]) {
    const result = await dispatch(harness.app, {
      method: 'POST',
      url: '/cookie',
      headers: validHeaders,
      rawHeaders: [
        'Origin',
        origin,
        'X-UniCon-Client',
        'web',
        field,
        field === 'Origin' ? origin : 'web',
      ],
    });
    assert.equal(result.status, 403);
    assert.equal(result.body.code, code);
    assert.equal(
      result.headers['access-control-allow-origin'],
      field === 'Origin' ? undefined : origin,
    );
  }
  assert.equal(harness.mutations(), 0);
});

test('production sibling subdomain is not implicitly trusted', async () => {
  const harness = browserHarness(productionSettings());
  const result = await dispatch(harness.app, {
    method: 'POST',
    url: '/cookie',
    headers: {
      origin: 'https://other.unicon.example',
      'x-unicon-client': 'web',
    },
  });
  assert.equal(result.status, 403);
  assert.equal(harness.mutations(), 0);
});

test('client marker is required in development too, including bodyless cookie operations', async () => {
  const harness = browserHarness(applicationSettings());
  for (const value of [undefined, 'mobile', 'Web', 'web, web', '']) {
    const result = await dispatch(harness.app, {
      method: 'POST',
      url: '/clear',
      headers: {
        origin,
        ...(value === undefined ? {} : { 'x-unicon-client': value }),
      },
    });
    assert.equal(result.status, 403);
    assert.equal(result.body.code, 'AUTH_CLIENT_REQUIRED');
    assert.equal(result.headers['set-cookie'], undefined);
  }
});

test('JSON media type and parsing limits reject before mutation with safe errors', async () => {
  const harness = browserHarness(applicationSettings());
  for (const type of [
    'text/plain',
    'application/x-www-form-urlencoded',
    'application/problem+json',
    '',
  ]) {
    const result = await dispatch(harness.app, {
      method: 'POST',
      url: '/body',
      body: '{}',
      headers: { ...validHeaders, 'content-type': type },
    });
    assert.equal(result.status, 415);
    assert.equal(result.body.code, 'UNSUPPORTED_MEDIA_TYPE');
  }
  const missing = await dispatch(harness.app, {
    method: 'POST',
    url: '/body',
    headers: validHeaders,
  });
  assert.equal(missing.status, 415);
  for (const [body, code] of [
    ['{"broken"', 'INVALID_JSON'],
    [JSON.stringify({ text: 'a'.repeat(8192) }), 'PAYLOAD_TOO_LARGE'],
  ]) {
    const result = await dispatch(harness.app, {
      method: 'POST',
      url: '/body',
      body,
      headers: validHeaders,
    });
    assert.equal(result.body.code, code);
    assert.equal(result.headers['cache-control'], 'private, no-store');
  }
  assert.equal(harness.mutations(), 0);
  const valid = await dispatch(harness.app, {
    method: 'POST',
    url: '/body',
    body: '{}',
    headers: {
      ...validHeaders,
      'content-type': 'application/json; charset=utf-8',
    },
  });
  assert.equal(valid.status, 204);
  assert.equal(harness.mutations(), 1);
});

test('live auth has an 8 KiB limit; ordinary resources keep the explicit 100 KiB limit', async (context) => {
  quiet(context);
  const app = createApplication(applicationSettings());
  const body = JSON.stringify({ text: 'a'.repeat(9000) });
  const auth = await dispatch(app, {
    method: 'POST',
    url: '/api/auth/request-code',
    body,
    headers: validHeaders,
  });
  assert.equal(auth.status, 413);
  assert.equal(auth.body.code, 'PAYLOAD_TOO_LARGE');
  assert.equal(auth.headers['cache-control'], 'private, no-store');
  const resource = await dispatch(app, { method: 'POST', url: '/api/absent', body });
  assert.equal(resource.status, 404);
  const oversized = await dispatch(app, {
    method: 'POST',
    url: '/api/absent',
    body: JSON.stringify({ text: 'a'.repeat(102400) }),
  });
  assert.equal(oversized.status, 413);
});

test('Helmet supplies API headers without localhost HSTS or HTTPS upgrade', async (context) => {
  quiet(context);
  for (const settings of [applicationSettings(), productionSettings()]) {
    const result = await dispatch(createApplication(settings), { url: '/api/health' });
    assert.equal(result.headers['x-powered-by'], undefined);
    assert.equal(result.headers['x-content-type-options'], 'nosniff');
    assert.equal(result.headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(result.headers['cross-origin-resource-policy'], 'same-site');
    if (settings.NODE_ENV === 'production') {
      assert.match(result.headers['strict-transport-security'], /max-age=31536000/);
      assert.match(result.headers['content-security-policy'], /upgrade-insecure-requests/);
    } else {
      assert.equal(result.headers['strict-transport-security'], undefined);
      assert.doesNotMatch(result.headers['content-security-policy'], /upgrade-insecure-requests/);
    }
  }
});

test('proxy trust is explicit, ignores spoofing and walks only trusted hops', async (context) => {
  quiet(context);
  for (const [trustedProxyCidrs, remoteAddress, forwarded, expected] of [
    [[], '127.0.0.1', '203.0.113.3', '127.0.0.1'],
    [['127.0.0.1/32'], '192.0.2.8', '203.0.113.3', '192.0.2.8'],
    [['127.0.0.1/32'], '127.0.0.1', '203.0.113.3', '203.0.113.3'],
    [['127.0.0.1/32'], '127.0.0.1', '198.51.100.4, 192.0.2.8', '192.0.2.8'],
  ]) {
    const settings = applicationSettings({
      browser: { ...applicationSettings().browser, trustedProxyCidrs },
    });
    const app = createApplication(settings);
    // Inspect IP before the existing production router, without adding a route or network listener.
    let actual;
    const wrapper = (req, res) => {
      Object.setPrototypeOf(req, app.request);
      actual = req.ip;
      app(req, res);
    };
    await dispatch(wrapper, {
      url: '/api/health',
      remoteAddress,
      headers: { 'x-forwarded-for': forwarded },
    });
    assert.equal(actual, expected);
    assert.notEqual(app.get('trust proxy'), true);
  }
});

test('cookie profiles set and clear the same host-only identity; HTTPS development stays Secure', async () => {
  for (const settings of [
    applicationSettings(),
    productionSettings(),
    applicationSettings({
      browser: {
        ...applicationSettings().browser,
        apiOrigin: 'https://localhost:3000',
      },
    }),
  ]) {
    const harness = browserHarness(settings);
    const headers = { origin: settings.browser.origins[0], 'x-unicon-client': 'web' };
    const before = Date.now();
    const result = await dispatch(harness.app, { method: 'POST', url: '/cookie', headers });
    assert.equal(result.status, 204);
    const cookie = [].concat(result.headers['set-cookie'])[0];
    assert.equal(
      cookie.split('=')[0],
      settings.NODE_ENV === 'production' ? '__Host-unicon-refresh' : 'unicon-refresh-dev',
    );
    assert.ok(cookie.includes('=synthetic-cookie-only;'));
    assert.match(cookie, /; Max-Age=59|; Max-Age=60/);
    assert.match(cookie, /; Path=\//);
    assert.match(cookie, /; HttpOnly/);
    assert.match(cookie, /; SameSite=Strict/);
    assert.doesNotMatch(cookie, /; Domain=/);
    assert.equal(cookie.includes('; Secure'), settings.browser.apiOrigin.startsWith('https:'));
    const expiry = Date.parse(cookie.match(/Expires=([^;]+)/)[1]);
    assert.ok(expiry <= Date.now() + 60000 && expiry >= before + 58000);
    const cleared = await dispatch(harness.app, { method: 'POST', url: '/clear', headers });
    assert.equal(cleared.status, 204);
    assert.equal([].concat(cleared.headers['set-cookie'])[0].split('=')[0], cookie.split('=')[0]);
    assert.match([].concat(cleared.headers['set-cookie'])[0], /Expires=Thu, 01 Jan 1970/);
    for (const attribute of ['Path=/', 'HttpOnly', 'SameSite=Strict'])
      assert.ok([].concat(cleared.headers['set-cookie'])[0].includes(attribute));
    assert.equal(
      [].concat(cleared.headers['set-cookie'])[0].includes('; Secure'),
      cookie.includes('; Secure'),
    );
    assert.doesNotMatch([].concat(cleared.headers['set-cookie'])[0], /; Domain=|Max-Age=/);
  }
});

test('cookie transport rejects invalid deadlines and preserves the supplied onboarding cap', () => {
  const cookie = createRefreshCookie({ NODE_ENV: 'test', apiOrigin: 'http://localhost:3000' });
  let emitted;
  const res = {
    cookie: (name, value, options) => {
      emitted = { name, value, options };
    },
  };
  for (const expiresAt of [new Date(NaN), new Date(0), new Date(Date.now() - 1000)]) {
    assert.throws(
      () => cookie.set(res, 'synthetic-only', expiresAt),
      (error) => error.errorCode === 'INTERNAL_ERROR',
    );
  }
  for (const credential of ['', 'a'.repeat(257)]) {
    assert.throws(
      () => cookie.set(res, credential, new Date(Date.now() + 5000)),
      (error) => error.errorCode === 'INTERNAL_ERROR',
    );
  }
  cookie.set(res, 'synthetic-only', new Date(Date.now() + 30 * 24 * 60 * 60 * 1000));
  assert.ok(emitted.options.maxAge <= 30 * 24 * 60 * 60 * 1000);
  const deadline = new Date(Date.now() + 24 * 60 * 60 * 1000);
  cookie.set(res, 'synthetic-only', deadline);
  assert.ok(emitted.options.maxAge <= 24 * 60 * 60 * 1000);
  cookie.set(res, 'synthetic-only', new Date(Date.now() + 5000));
  assert.ok(emitted.options.maxAge <= 5000);
  assert.equal(emitted.options.domain, undefined);
});
