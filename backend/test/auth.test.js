/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Replaces legacy password/middleware cases with strict P5 verification and current-state publication tests.
 */
const assert = require('node:assert/strict'),
  { test } = require('node:test');
const { createSessionAuthenticate } = require('../dist/middleware/session-authenticate');
const { createAccessTokens } = require('../dist/modules/auth/access-token');
const requireAdmin = require('../dist/middleware/require-admin');
const { ApplicationError } = require('../dist/shared/errors');
const secret = 'synthetic-cutover-auth-secret-aaaaaaaaaaaaaaaaaaaaaaaa',
  now = new Date(),
  id = '111111111111111111111111',
  sid = '222222222222222222222222';
const tokens = createAccessTokens({
  secret,
  issuer: 'unicon:test',
  audience: 'unicon:web:test',
  lifetimeSeconds: 900,
});
function fixture() {
  let loads = 0,
    touches = 0;
  const current = {
    actor: { id, email: 'current@college.invalid', admin: false, status: 'active' },
    now,
    session: { id: sid, userId: id, scope: 'full', credentialVersion: 1 },
  };
  const auth = createSessionAuthenticate(tokens, {
    load: async () => {
      loads++;
      return current;
    },
    touch: async () => {
      touches++;
    },
  });
  return {
    auth,
    current,
    counts: () => ({ loads, touches }),
    token: tokens.issue({
      userId: id,
      sessionId: sid,
      purpose: 'full',
      credentialVersion: 1,
      now,
      deadline: new Date(+now + 86400000),
    }).accessToken,
  };
}
async function invoke(handler, req) {
  let calls = 0,
    error;
  await handler(req, {}, (value) => {
    calls++;
    error = value;
  });
  assert.equal(calls, 1);
  return error;
}
test('P5 middleware rejects missing/malformed/legacy/forged claims before lookup and clears stale contexts', async () => {
  const jwt = require('jsonwebtoken');
  for (const header of [
    undefined,
    'Basic invalid',
    'Bearer bad',
    'Bearer ' + jwt.sign({ id, email: 'old@college.invalid', admin: true }, secret),
    'Bearer ' +
      jwt.sign(
        {
          sub: id,
          sid,
          purpose: 'full',
          credentialVersion: 1,
          iss: 'unicon:test',
          aud: 'unicon:web:test',
          iat: Math.floor(+now / 1000),
          exp: Math.floor(+now / 1000) + 900,
        },
        'wrong-secret-aaaaaaaaaaaaaaaaaaaaaaaa',
      ),
  ]) {
    const f = fixture(),
      req = {
        headers: { ...(header ? { authorization: header } : {}) },
        actor: { admin: true },
        accessAuth: {},
        authSession: {},
      };
    assert.ok(await invoke(f.auth, req));
    assert.deepEqual(f.counts(), { loads: 0, touches: 0 });
    assert.equal(req.actor, undefined);
    assert.equal(req.accessAuth, undefined);
    assert.equal(req.authSession, undefined);
  }
});
test('verified Access claims and current actor are separate, roles are DB authoritative and loading happens once', async () => {
  const f = fixture(),
    req = { headers: { authorization: `Bearer ${f.token}` } };
  assert.equal(await invoke(f.auth, req), undefined);
  assert.equal(req.actor, f.current.actor);
  assert.equal(req.accessAuth.sub, id);
  assert.equal(req.accessAuth.admin, undefined);
  assert.deepEqual(f.counts(), { loads: 1, touches: 1 });
  assert.equal((await invoke(requireAdmin, req)).errorCode, 'ADMIN_REQUIRED');
  req.actor.admin = true;
  assert.equal(await invoke(requireAdmin, req), undefined);
  assert.deepEqual(f.counts(), { loads: 1, touches: 1 });
});
test('current state/storage denial publishes no authorization context or successful touch', async () => {
  for (const code of [
    'ACCOUNT_UNAVAILABLE',
    'ACCOUNT_INACTIVE',
    'SESSION_REVOKED',
    'SESSION_EXPIRED',
    'ACCESS_TOKEN_INVALID',
    'AUTHENTICATION_UNAVAILABLE',
  ]) {
    const f = fixture(),
      auth = createSessionAuthenticate(tokens, {
        load: async () => {
          throw new ApplicationError(code);
        },
        touch: async () => {
          assert.fail('Unexpected touch');
        },
      }),
      req = { headers: { authorization: `Bearer ${f.token}` } };
    assert.equal((await invoke(auth, req)).errorCode, code);
    assert.equal(req.actor, undefined);
  }
});
test('expired genuine token is classified after crypto/current facts and cannot touch activity', async () => {
  const f = fixture();
  f.current.now = new Date(+now + 901000);
  assert.equal(
    (await invoke(f.auth, { headers: { authorization: `Bearer ${f.token}` } })).errorCode,
    'ACCESS_TOKEN_EXPIRED',
  );
  assert.deepEqual(f.counts(), { loads: 1, touches: 0 });
});
