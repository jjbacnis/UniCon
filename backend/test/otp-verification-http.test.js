/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests response-gated alerts, bounded detached work and exact unmounted browser verification transport.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { EventEmitter } = require('node:events');
const express = require('express');
const { createVerificationDispatch } = require('../dist/modules/auth/otp-verification.dispatch');
const { createOtpVerificationRouter } = require('../dist/modules/auth/otp-verification.http');
const {
  createCredentialCommit,
  createSecurityEventIntent,
} = require('../dist/modules/sessions/credential-commit');
const { parseAuthenticationSettings } = require('../dist/config/authentication');
const { authenticationEnvironment } = require('./support/authentication-config.cjs');
const { dispatch } = require('./support/http.cjs');
const { assertResponse } = require('./support/openapi.cjs');
const { createBrowserCors } = require('../dist/middleware/browser-security');
const { errorHandler } = require('../dist/middleware/error-handler');
const { requestContext } = require('../dist/middleware/request-context');
const { ApplicationError } = require('../dist/shared/errors');
const settings = parseAuthenticationSettings(
  authenticationEnvironment(),
  'test',
  'synthetic-http-jwt-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
);
const browser = { origin: settings.browser.origins[0], 'x-unicon-client': 'web' };
const sid = '111111111111111111111111',
  eid = '222222222222222222222222';
const input = { challengeId: Buffer.alloc(32, 8).toString('base64url'), code: '012345' };
const flush = () => new Promise((resolve) => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function response() {
  return Object.assign(new EventEmitter(), {
    destroyed: false,
    closed: false,
    writableFinished: false,
  });
}
function publish(intent, id = eid) {
  return createCredentialCommit({
    connection: { db: { collection: () => ({ findOne: async () => ({ _id: sid }) }) } },
    environment: 'test',
    keys: settings.refreshKeys,
    audience: 'test:http',
    transactions: { withTransaction: async (work) => work({}) },
  }).run(
    async (_, prepare) => ({
      value: 'synthetic-confirmed-event',
      pending: prepare(sid, 1, 0),
      securityEventId: id,
    }),
    intent,
  );
}
function result(values = {}) {
  return {
    kind: 'verified',
    accessToken: 'synthetic-access-only',
    expiresIn: 900,
    scope: 'full',
    idleExpiresAt: new Date(Date.now() + 60000),
    session: { id: sid, refreshToken: 'synthetic-refresh-only' },
    ...values,
  };
}
function harness(service, sendSecurityEvent = async () => ({ status: 'accepted' }), options = {}) {
  const app = express();
  app.set('trust proxy', options.trustProxy ?? false);
  app.use(requestContext);
  app.use(createBrowserCors(settings.browser));
  app.use(
    '/api/auth',
    createOtpVerificationRouter({
      service,
      email: { sendSecurityEvent },
      browser: options.browser ?? settings.browser,
      environment: options.environment ?? 'test',
    }),
  );
  app.use(errorHandler);
  return app;
}
const post = async (app, options = {}) => {
  const reply = await dispatch(app, {
    method: 'POST',
    url: '/api/auth/verify-code',
    headers: browser,
    body: JSON.stringify(input),
    ...options,
  });
  assertResponse('POST', '/api/auth/verify-code', reply);
  return reply;
};

test('dispatch requires both conditions in either order, deduplicates finish/close and removes only owned listeners', async () => {
  for (const order of ['verificationFirst', 'responseFirst', 'alreadyClosed']) {
    const res = response(),
      intent = createSecurityEventIntent(),
      seen = [];
    const unrelated = () => {};
    res.on('close', unrelated);
    if (order === 'alreadyClosed') res.closed = true;
    const life = createVerificationDispatch({
      sendSecurityEvent: async (id) => {
        seen.push(id);
        return { status: 'accepted' };
      },
    }).watch(res, intent);
    if (order === 'responseFirst') {
      res.emit('close');
      assert.equal(res.listenerCount('finish'), 0);
      assert.equal(res.listenerCount('close'), 1);
    }
    await publish(intent);
    if (order === 'verificationFirst') {
      life.verificationSettled();
      await flush();
      assert.equal(seen.length, 0);
      res.emit('finish');
    } else life.verificationSettled();
    await flush();
    assert.deepEqual(seen, [eid]);
    res.emit('finish');
    res.emit('close');
    life.verificationSettled();
    await flush();
    assert.deepEqual(seen, [eid]);
    assert.equal(res.listenerCount('finish'), 0);
    assert.equal(res.listenerCount('close'), 1);
  }
});
test('verification completion with no intent removes listeners and never starts delivery', async () => {
  const res = response();
  let calls = 0;
  const life = createVerificationDispatch({
    sendSecurityEvent: async () => {
      calls++;
    },
  }).watch(res, createSecurityEventIntent());
  life.verificationSettled();
  assert.equal(res.listenerCount('finish'), 0);
  assert.equal(res.listenerCount('close'), 0);
  res.emit('close');
  await flush();
  assert.equal(calls, 0);
});
test('cap is process-shared across composition instances; no queue or fake release for hanging operations', async () => {
  const pending = Array.from({ length: 4 }, deferred),
    seen = [];
  for (let i = 0; i < 5; i++) {
    const res = response(),
      intent = createSecurityEventIntent();
    await publish(intent);
    const life = createVerificationDispatch({
      sendSecurityEvent: () => {
        seen.push(i);
        return pending[i].promise;
      },
    }).watch(res, intent);
    life.verificationSettled();
    res.emit('finish');
    res.emit('close');
  }
  await flush();
  assert.deepEqual(seen, [0, 1, 2, 3]);
  pending[0].resolve({ status: 'accepted' });
  await flush();
  assert.deepEqual(seen, [0, 1, 2, 3]);
  const res = response(),
    intent = createSecurityEventIntent();
  await publish(intent);
  const life = createVerificationDispatch({
    sendSecurityEvent: async () => {
      seen.push('new');
      return { status: 'failed' };
    },
  }).watch(res, intent);
  res.emit('close');
  life.verificationSettled();
  await flush();
  assert.deepEqual(seen, [0, 1, 2, 3, 'new']);
  for (const job of pending) job.resolve({ status: 'accepted' });
  await flush();
});
test('throwing and rejecting delivery cannot escape response events and release actual slots', async () => {
  let calls = 0;
  for (const fail of [
    () => {
      throw Error('private-provider');
    },
    async () => {
      throw Error('private-provider');
    },
  ]) {
    for (let i = 0; i < 5; i++) {
      const res = response(),
        intent = createSecurityEventIntent();
      await publish(intent);
      const life = createVerificationDispatch({
        sendSecurityEvent: () => {
          calls++;
          return fail();
        },
      }).watch(res, intent);
      life.verificationSettled();
      assert.doesNotThrow(() => res.emit('finish'));
      await flush();
    }
  }
  assert.equal(calls, 10);
});
test('HTTP returns exact validated Access DTO/cookie without waiting for alert settlement', async () => {
  const pending = deferred();
  let called = 0,
    seen;
  const app = harness(
    {
      verify: async (body, ip, metadata, intent) => {
        seen = { body, ip, metadata };
        await publish(intent);
        return result({ privateFact: 'must-not-escape' });
      },
    },
    async (id) => {
      assert.equal(id, eid);
      called++;
      return pending.promise;
    },
  );
  const reply = await post(app);
  assert.equal(reply.status, 200);
  assert.deepEqual(reply.body, {
    success: true,
    data: { accessToken: 'synthetic-access-only', expiresIn: 900, scope: 'full' },
  });
  assert.equal(reply.headers['cache-control'], 'private, no-store');
  assert.match(String(reply.headers['set-cookie']), /^unicon-refresh-dev=synthetic-refresh-only;/);
  assert.match(String(reply.headers['set-cookie']), /HttpOnly/);
  assert.match(String(reply.headers['set-cookie']), /SameSite=Strict/);
  assert.equal(String(reply.headers['set-cookie']).includes('Domain='), false);
  assert.deepEqual(seen, { body: input, ip: '127.0.0.1', metadata: {} });
  assert.equal(called, 1);
  pending.resolve({ status: 'accepted' });
  await flush();
});
test('exact DTO is validated before cookie; rejection/issuance failures never mutate existing cookie', async () => {
  for (const mode of ['wrongDto', 'rejection', 'unresolved', 'issuance']) {
    let sent = 0;
    const app = harness(
      {
        verify: async (_body, _ip, _meta, intent) => {
          if (mode === 'issuance') await publish(intent);
          if (mode === 'rejection')
            return { kind: 'rejected', code: 'OTP_CHALLENGE_LOCKED', retryAfterSeconds: 300 };
          if (mode === 'unresolved' || mode === 'issuance')
            throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
          return result({ expiresIn: 901 });
        },
      },
      async () => {
        sent++;
        return { status: 'failed' };
      },
    );
    const reply = await post(app, {
      headers: { ...browser, cookie: 'unicon-refresh-dev=existing' },
    });
    assert.equal(reply.status, mode === 'rejection' ? 429 : 503);
    assert.equal(reply.headers['set-cookie'], undefined);
    assert.equal(sent, mode === 'issuance' ? 1 : 0);
    assert.equal(reply.headers['retry-after'], mode === 'rejection' ? '300' : undefined);
  }
});
test('browser/media/parser/envelope checks precede verification and preflight never invokes it', async () => {
  let calls = 0;
  const app = harness({
    verify: async () => {
      calls++;
      return result();
    },
  });
  for (const [headers, expected] of [
    [{}, 'AUTH_ORIGIN_FORBIDDEN'],
    [{ origin: 'null', 'x-unicon-client': 'web' }, 'AUTH_ORIGIN_FORBIDDEN'],
    [{ origin: 'https://evil.invalid', 'x-unicon-client': 'web' }, 'AUTH_ORIGIN_FORBIDDEN'],
    [{ origin: browser.origin }, 'AUTH_CLIENT_REQUIRED'],
    [{ ...browser, 'x-unicon-client': 'bad' }, 'AUTH_CLIENT_REQUIRED'],
    [{ ...browser, 'content-type': 'text/plain' }, 'UNSUPPORTED_MEDIA_TYPE'],
  ]) {
    const reply = await post(app, { headers });
    assert.equal(reply.body.code, expected);
    assert.equal(reply.headers['set-cookie'], undefined);
  }
  for (const [body, url, expected] of [
    [JSON.stringify({ ...input, admin: true }), '/api/auth/verify-code', 'VALIDATION_ERROR'],
    [JSON.stringify(input), '/api/auth/verify-code?extra=1', 'VALIDATION_ERROR'],
    ['{bad', '/api/auth/verify-code', 'INVALID_JSON'],
    [JSON.stringify({ code: 'a'.repeat(9000) }), '/api/auth/verify-code', 'PAYLOAD_TOO_LARGE'],
  ])
    assert.equal((await post(app, { body, url })).body.code, expected);
  const reply = await dispatch(app, {
    method: 'OPTIONS',
    url: '/api/auth/verify-code',
    headers: {
      origin: browser.origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'Content-Type, X-UniCon-Client',
    },
  });
  assert.equal(reply.status, 204);
  assert.equal(calls, 0);
});
test('verification receives only trusted Express IP; direct spoofed forwarding headers are ignored', async () => {
  const seen = [];
  const service = {
    verify: async (_body, ip) => {
      seen.push(ip);
      return result();
    },
  };
  const headers = { ...browser, 'x-forwarded-for': '198.51.100.5' };
  await post(harness(service), { headers });
  assert.equal(seen.at(-1), '127.0.0.1');
  await post(harness(service, undefined, { trustProxy: ['127.0.0.1/32'] }), { headers });
  assert.equal(seen.at(-1), '198.51.100.5');
});

test('closed HTTP response before commit still dispatches after verification settles and never writes credentials', async () => {
  const { Duplex } = require('node:stream'),
    { IncomingMessage, ServerResponse } = require('node:http');
  for (const failure of [false, true]) {
    const started = deferred(),
      commit = deferred(),
      committed = deferred(),
      issuance = deferred();
    let sends = 0;
    const app = harness(
      {
        verify: async (_body, _ip, _meta, intent) => {
          started.resolve();
          await commit.promise;
          await publish(intent);
          committed.resolve();
          await issuance.promise;
          if (failure) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
          return result();
        },
      },
      async () => {
        sends++;
        return { status: 'accepted' };
      },
    );
    const socket = new Duplex({
      read() {},
      write(_chunk, _encoding, done) {
        done();
      },
    });
    Object.defineProperty(socket, 'remoteAddress', { value: '127.0.0.1' });
    const req = new IncomingMessage(socket),
      body = JSON.stringify(input);
    Object.assign(req, {
      method: 'POST',
      url: '/api/auth/verify-code',
      httpVersion: '1.1',
      httpVersionMajor: 1,
      httpVersionMinor: 1,
      headers: {
        ...browser,
        'content-type': 'application/json',
        'content-length': String(Buffer.byteLength(body)),
      },
    });
    req.rawHeaders = Object.entries(req.headers).flat();
    req.once('end', () => {
      req.complete = true;
    });
    const res = new ServerResponse(req);
    res.assignSocket(socket);
    app(req, res);
    req.push(body);
    req.push(null);
    await started.promise;
    const closed = new Promise((resolve) => res.once('close', resolve));
    res.destroy();
    await closed;
    assert.equal(sends, 0);
    commit.resolve();
    await committed.promise;
    await flush();
    assert.equal(sends, 0);
    issuance.resolve();
    await flush();
    await flush();
    assert.equal(sends, 1);
    assert.equal(res.getHeader('Set-Cookie'), undefined);
    assert.equal(res.writableEnded, false);
    socket.destroy();
  }
});

test('production onboarding cookie uses the effective fixed deadline, with no Domain or JSON refresh credential', async (context) => {
  const now = Date.parse('2035-01-01T23:59:59Z');
  context.mock.method(Date, 'now', () => now);
  const production = parseAuthenticationSettings(
    authenticationEnvironment({ NODE_ENV: 'production' }),
    'production',
    'synthetic-production-jwt-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  );
  const app = harness(
    { verify: async () => result({ scope: 'onboarding', idleExpiresAt: new Date(now + 1000) }) },
    undefined,
    { environment: 'production', browser: production.browser },
  );
  const reply = await post(app, {
    headers: { origin: production.browser.origins[0], 'x-unicon-client': 'web' },
  });
  assert.equal(reply.status, 200);
  const cookie = String(reply.headers['set-cookie']);
  assert.match(cookie, /^__Host-unicon-refresh=/);
  assert.match(cookie, /Max-Age=1;/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\//);
  assert.equal(cookie.includes('Domain='), false);
  assert.ok(cookie.includes('Expires=Tue, 02 Jan 2035 00:00:00 GMT'));
  assert.deepEqual(Object.keys(reply.body.data).sort(), ['accessToken', 'expiresIn', 'scope']);
});

test('destroyed flag alone does not replace the actual response close/finish condition', async () => {
  const res = response(),
    intent = createSecurityEventIntent();
  res.destroyed = true;
  let sends = 0;
  const life = createVerificationDispatch({
    sendSecurityEvent: async () => {
      sends++;
      return { status: 'accepted' };
    },
  }).watch(res, intent);
  await publish(intent);
  life.verificationSettled();
  await flush();
  assert.equal(sends, 0);
  res.emit('close');
  await flush();
  assert.equal(sends, 1);
});
