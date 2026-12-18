/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Compares the published P5 surface, safe errors and response contracts with mounted application behavior.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const { document, dereference, assertResponse } = require('./support/openapi.cjs');
const { ApplicationError } = require('../dist/shared/errors');
const { createAuthentication } = require('../dist/app/authentication');
const { createPostsService } = require('../dist/modules/posts/posts.service');
const { createPostsRouter } = require('../dist/modules/posts/posts.http');
const { createFeedRouter } = require('../dist/modules/feed/feed.http');
const { requireFullSession } = require('../dist/middleware/session-scope');
const createUsersRouter = require('../dist/modules/users/users.routes');
const createApplication = require('../dist/config/express');
const { applicationSettings } = require('./support/authentication-config.cjs');
const { dispatch } = require('./support/http.cjs');
const settings = applicationSettings();
function mountedOperations(router, prefix) {
  return router.stack.flatMap((layer) => {
    if (layer.route)
      return Object.keys(layer.route.methods).map(
        (method) =>
          `${method.toUpperCase()} ${prefix}${layer.route.path === '/' ? '' : layer.route.path.replace(/:([a-z]+)/g, '{$1}')}`,
      );
    return layer.handle.stack ? mountedOperations(layer.handle, prefix) : [];
  });
}
test('OpenAPI operations exactly match the composed P5 routers and every local reference resolves', () => {
  const auth = createAuthentication(settings);
  const posts = createPostsService(auth.resourceServices);
  const full = [auth.authenticate, requireFullSession];
  const mounted = [
    ...mountedOperations(auth.authRouter, '/api/auth'),
    ...mountedOperations(auth.sessionRouter, '/api/sessions'),
    ...mountedOperations(auth.onboardingRouter, '/api/users'),
    ...mountedOperations(auth.profileRouter, '/api/users'),
    ...mountedOperations(createUsersRouter(auth.authenticate), '/api/users'),
    ...mountedOperations(createPostsRouter({ full, service: posts }), '/api'),
    ...mountedOperations(createFeedRouter({ full, posts }), '/api'),
  ];
  const published = Object.entries(document.paths).flatMap(([path, methods]) =>
    Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`),
  );
  assert.equal(new Set(mounted).size, mounted.length);
  assert.deepEqual(mounted.sort(), published.sort());
  const ids = Object.values(document.paths).flatMap((methods) =>
    Object.values(methods).map((value) => value.operationId),
  );
  assert.equal(new Set(ids).size, ids.length);
  function check(value) {
    if (!value || typeof value !== 'object') return;
    if (value.$ref) dereference(value);
    for (const child of Object.values(value)) check(child);
  }
  check(document);
  for (const methods of Object.values(document.paths))
    for (const value of Object.values(methods)) {
      assert.equal(value['x-implementation-status'], 'implemented-mounted');
      assert.doesNotMatch(value.summary, /not mounted|unmounted|planned/i);
    }
  assert.deepEqual(document.paths['/api/auth/logout'].post.security, [{}, { refreshCookie: [] }]);
  assert.deepEqual(document.paths['/api/auth/refresh'].post.security, [{ refreshCookie: [] }]);
  for (const [method, path] of [
    ['POST', '/api/auth/login'],
    ['POST', '/api/auth/register'],
    ['PUT', '/api/users/me'],
    ['DELETE', '/api/users/me'],
    ['POST', '/api/institutions'],
  ])
    assert.ok(!mounted.includes(`${method} ${path}`));
});
test('documented public catalog has runtime status/message parity and typed error responses', () => {
  const catalog = document['x-error-catalog'];
  assert.deepEqual(
    Object.keys(catalog).sort(),
    [...document.components.schemas.Error.properties.code.enum].sort(),
  );
  for (const [code, details] of Object.entries(catalog)) {
    const actual = new ApplicationError(code);
    assert.equal(actual.errorCode, code);
    assert.equal(actual.status, details.status);
    assert.equal(actual.message, details.message);
  }
  for (const [name, response] of Object.entries(document.components.responses)) {
    const schema = response.content?.['application/json']?.schema;
    const codes = schema?.allOf?.[1]?.properties?.code?.enum;
    if (codes) for (const code of codes) assert.equal(catalog[code].status, Number(name.slice(5)));
  }
});
test('actual P5 transport rejection and cookie-optional logout responses satisfy OpenAPI without database access', async (context) => {
  context.mock.method(console, 'info', () => {});
  const app = createApplication(settings);
  for (const [path, methods] of Object.entries(document.paths))
    for (const method of Object.keys(methods)) {
      const url = path.replace('{id}', '000000000000000000000001');
      const browser = { origin: 'http://localhost:5173', 'x-unicon-client': 'web' };
      const body =
        method === 'patch'
          ? path === '/api/users/me'
            ? '{"bio":"Synthetic"}'
            : '{"name":"Synthetic"}'
          : /request-code|resend-code|verify-code|complete-onboarding/.test(path)
            ? '{}'
            : undefined;
      const reply = await dispatch(app, {
        method: method.toUpperCase(),
        url,
        headers: browser,
        body,
      });
      assertResponse(method, path, reply);
      assert.equal(
        reply.status,
        path === '/api/auth/logout'
          ? 204
          : /request-code|resend-code|verify-code/.test(path)
            ? 400
            : 401,
      );
    }
});
