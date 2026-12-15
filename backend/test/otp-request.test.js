/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests independent IP admission and one-shot delegation without databases, network or delivery.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createOtpRequestService } = require('../dist/modules/auth/otp-request.service');
const {
  createAuthenticationRateLimitPolicies,
} = require('../dist/shared/rate-limit/rate-limit.policies');
const { authenticationPoliciesSchema } = require('../dist/config/authentication-policies');
const { ApplicationError } = require('../dist/shared/errors');
const policies = createAuthenticationRateLimitPolicies(authenticationPoliciesSchema.parse({}));
const challengeId = Buffer.alloc(32, 1).toString('base64url');
const dto = {
  challengeId,
  expiresAt: '2035-01-01T00:10:00.000Z',
  resendAvailableAt: '2035-01-01T00:01:00.000Z',
};
const code = (expected) => (error) => error.errorCode === expected;
function make({ reserve, request, resend } = {}) {
  return createOtpRequestService({
    policies,
    rateLimits: { reserve: reserve ?? (async () => ({ allowed: true, reservedAt: new Date() })) },
    otpEmail: { request: request ?? (async () => dto), resend: resend ?? (async () => dto) },
  });
}
test('application admission precedes exactly one existing request/resend call with normalized identity/IP', async () => {
  const seen = [];
  const service = make({
    reserve: async (requests) => {
      seen.push(requests);
      return { allowed: true, reservedAt: new Date() };
    },
    request: async (email) => {
      seen.push(email);
      return dto;
    },
    resend: async (id) => {
      seen.push(id);
      return dto;
    },
  });
  assert.deepEqual(
    await service.requestCode({ email: '  NAME@COLLEGE.INVALID  ' }, '::ffff:192.0.2.1'),
    dto,
  );
  assert.deepEqual(seen[0], [
    { policy: policies.requestCodeIp, subject: { kind: 'ip', value: '192.0.2.1' } },
  ]);
  assert.equal(seen[1], 'name@college.invalid');
  assert.deepEqual(await service.resendCode({ challengeId }, '2001:0DB8:0:0::1'), dto);
  assert.deepEqual(seen[2], [
    { policy: policies.resendCodeIp, subject: { kind: 'ip', value: '2001:db8::1' } },
  ]);
  assert.equal(seen[3], challengeId);
});
test('invalid input/IP never reaches admission or OTP lookup', async () => {
  let calls = 0;
  const unexpected = async () => {
    calls++;
    throw Error('Unexpected I/O');
  };
  const service = make({ reserve: unexpected, request: unexpected, resend: unexpected });
  for (const input of [
    undefined,
    {},
    { email: 'bad' },
    { email: 'valid@college.invalid', admin: true },
  ])
    await assert.rejects(service.requestCode(input, '192.0.2.1'), code('VALIDATION_ERROR'));
  for (const input of [undefined, {}, { challengeId: 'bad' }, { challengeId, code: '123456' }])
    await assert.rejects(service.resendCode(input, '192.0.2.1'), code('VALIDATION_ERROR'));
  for (const ip of [undefined, 'unknown', '192.0.2.1, 198.51.100.1', 'fe80::1%lo0']) {
    await assert.rejects(
      service.requestCode({ email: 'valid@college.invalid' }, ip),
      code('AUTHENTICATION_UNAVAILABLE'),
    );
    await assert.rejects(
      service.resendCode({ challengeId }, ip),
      code('AUTHENTICATION_UNAVAILABLE'),
    );
  }
  assert.equal(calls, 0);
});
test('outer denial/unavailable/ambiguous outcomes stop delegation and retain typed Retry-After', async () => {
  let delegated = 0;
  for (const outcome of ['denied', 'storage', 'ambiguous']) {
    const service = make({
      reserve: async () => {
        if (outcome === 'denied') return { allowed: false, retryAfterSeconds: 20 };
        throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
      },
      request: async () => {
        delegated++;
      },
      resend: async () => {
        delegated++;
      },
    });
    for (const invoke of [
      () => service.requestCode({ email: 'valid@college.invalid' }, '192.0.2.1'),
      () => service.resendCode({ challengeId }, '192.0.2.1'),
    ])
      await assert.rejects(
        invoke(),
        (error) =>
          error.errorCode ===
            (outcome === 'denied' ? 'RATE_LIMIT_EXCEEDED' : 'AUTHENTICATION_UNAVAILABLE') &&
          (outcome !== 'denied' || error.retryAfterSeconds === 20),
      );
  }
  assert.equal(delegated, 0);
});
test('downstream errors are not retried or compensated after confirmed IP admission', async () => {
  for (const errorCode of [
    'UNSUPPORTED_EMAIL_DOMAIN',
    'OTP_INVALID',
    'OTP_EXPIRED',
    'OTP_CHALLENGE_LOCKED',
    'RATE_LIMIT_EXCEEDED',
    'EMAIL_DELIVERY_UNAVAILABLE',
    'AUTHENTICATION_UNAVAILABLE',
  ]) {
    let reservations = 0,
      delegates = 0;
    const expected = new ApplicationError(errorCode, { retryAfterSeconds: 60 });
    const fail = async () => {
      delegates++;
      throw expected;
    };
    const service = make({
      reserve: async () => {
        reservations++;
        return { allowed: true, reservedAt: new Date() };
      },
      request: fail,
      resend: fail,
    });
    await assert.rejects(
      service.requestCode({ email: 'valid@college.invalid' }, '192.0.2.1'),
      (error) => error === expected,
    );
    await assert.rejects(
      service.resendCode({ challengeId }, '192.0.2.1'),
      (error) => error === expected,
    );
    assert.equal(reservations, 2);
    assert.equal(delegates, 2);
  }
});

const express = require('express');
const { dispatch } = require('./support/http.cjs');
const { authenticationEnvironment } = require('./support/authentication-config.cjs');
const { parseAuthenticationSettings } = require('../dist/config/authentication');
const { createOtpRequestRouter } = require('../dist/modules/auth/otp-request.http');
const { createBrowserCors } = require('../dist/middleware/browser-security');
const { requestContext } = require('../dist/middleware/request-context');
const { errorHandler } = require('../dist/middleware/error-handler');
const settings = parseAuthenticationSettings(
  authenticationEnvironment(),
  'test',
  'synthetic-otp-request-jwt-key-aaaaaaaaaaaaaaaaaaaaaaaaaaaa',
);
const browser = { origin: settings.browser.origins[0], 'x-unicon-client': 'web' };
function harness(service, trustProxy = false) {
  const app = express();
  app.set('trust proxy', trustProxy);
  app.use(requestContext);
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });
  app.use(createBrowserCors(settings.browser));
  app.use('/api/auth', createOtpRequestRouter({ service, browser: settings.browser }));
  app.use(errorHandler);
  return app;
}
test('request/resend HTTP success exposes exact existing challenge DTO and no cookies or internal data', async () => {
  const seen = [];
  const record = async (input, ip) => {
    seen.push({ input, ip });
    return { ...dto, deliveryId: 'private', email: 'private@college.invalid' };
  };
  const app = harness({ requestCode: record, resendCode: record });
  for (const [path, input] of [
    ['request-code', { email: ' NAME@COLLEGE.INVALID ' }],
    ['resend-code', { challengeId }],
  ]) {
    const response = await dispatch(app, {
      method: 'POST',
      url: `/api/auth/${path}`,
      headers: browser,
      body: JSON.stringify(input),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { success: true, data: dto });
    assert.equal(response.headers['cache-control'], 'private, no-store');
    assert.equal(response.headers['set-cookie'], undefined);
    assert.match(response.headers['x-request-id'], /^[a-f0-9-]{36}$/);
    assert.equal(seen.at(-1).ip, '127.0.0.1');
  }
  assert.deepEqual(seen[0].input, { email: 'name@college.invalid' });
});
test('browser/media/body/envelope rejection precedes service calls and preserves error precedence', async () => {
  let calls = 0;
  const record = async () => {
    calls++;
    return dto;
  };
  const app = harness({ requestCode: record, resendCode: record });
  const invalid = [
    [{}, 'AUTH_ORIGIN_FORBIDDEN'],
    [{ origin: 'null', 'x-unicon-client': 'web' }, 'AUTH_ORIGIN_FORBIDDEN'],
    [{ origin: 'http://localhost:5173/', 'x-unicon-client': 'web' }, 'AUTH_ORIGIN_FORBIDDEN'],
    [{ origin: 'https://untrusted.invalid', 'x-unicon-client': 'web' }, 'AUTH_ORIGIN_FORBIDDEN'],
    [{ origin: browser.origin }, 'AUTH_CLIENT_REQUIRED'],
    [{ ...browser, 'x-unicon-client': 'native' }, 'AUTH_CLIENT_REQUIRED'],
    [{ ...browser, 'content-type': 'text/plain' }, 'UNSUPPORTED_MEDIA_TYPE'],
  ];
  for (const path of ['request-code', 'resend-code']) {
    const input = path === 'request-code' ? { email: 'valid@college.invalid' } : { challengeId };
    for (const [headers, expected] of invalid) {
      const response = await dispatch(app, {
        method: 'POST',
        url: `/api/auth/${path}`,
        headers,
        body: JSON.stringify(input),
      });
      assert.equal(response.body.code, expected);
      assert.equal(response.headers['set-cookie'], undefined);
      assert.equal(response.headers['cache-control'], 'private, no-store');
    }
    for (const [body, query, expected] of [
      [JSON.stringify({ ...input, admin: true }), '', 'VALIDATION_ERROR'],
      [JSON.stringify(input), '?extra=1', 'VALIDATION_ERROR'],
      ['{}', '', 'VALIDATION_ERROR'],
      ['{invalid', '', 'INVALID_JSON'],
      [JSON.stringify({ data: 'x'.repeat(9000) }), '', 'PAYLOAD_TOO_LARGE'],
    ]) {
      const response = await dispatch(app, {
        method: 'POST',
        url: `/api/auth/${path}${query}`,
        headers: browser,
        body,
      });
      assert.equal(response.body.code, expected);
    }
    for (const name of ['Origin', 'X-UniCon-Client']) {
      const response = await dispatch(app, {
        method: 'POST',
        url: `/api/auth/${path}`,
        body: JSON.stringify(input),
        headers: browser,
        rawHeaders: [
          'Origin',
          browser.origin,
          'X-UniCon-Client',
          'web',
          'Content-Type',
          'application/json',
          name,
          name === 'Origin' ? browser.origin : 'web',
        ],
      });
      assert.equal(
        response.body.code,
        name === 'Origin' ? 'AUTH_ORIGIN_FORBIDDEN' : 'AUTH_CLIENT_REQUIRED',
      );
    }
  }
  assert.equal(calls, 0);
});
test('allowlisted preflight precedes browser guard/parsing without business effects; bad preflight denies', async () => {
  let calls = 0;
  const record = async () => {
    calls++;
    return dto;
  };
  const app = harness({ requestCode: record, resendCode: record });
  for (const path of ['request-code', 'resend-code']) {
    const response = await dispatch(app, {
      method: 'OPTIONS',
      url: `/api/auth/${path}`,
      headers: {
        origin: browser.origin,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'Content-Type, X-UniCon-Client',
      },
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers['set-cookie'], undefined);
    assert.equal(response.headers['access-control-allow-origin'], browser.origin);
  }
  const denied = await dispatch(app, {
    method: 'OPTIONS',
    url: '/api/auth/request-code',
    headers: { origin: 'https://untrusted.invalid', 'access-control-request-method': 'POST' },
  });
  assert.equal(denied.body.code, 'AUTH_ORIGIN_FORBIDDEN');
  assert.equal(calls, 0);
});
test('only Express trusted req.ip is forwarded; spoofed direct forwarding headers cannot select a limiter subject', async () => {
  const ips = [];
  const record = async (_input, ip) => {
    ips.push(ip);
    return dto;
  };
  const request = {
    method: 'POST',
    url: '/api/auth/request-code',
    headers: { ...browser, 'x-forwarded-for': '198.51.100.2', forwarded: 'for=203.0.113.5' },
    body: '{"email":"valid@college.invalid"}',
  };
  await dispatch(harness({ requestCode: record, resendCode: record }), request);
  assert.equal(ips.at(-1), '127.0.0.1');
  await dispatch(harness({ requestCode: record, resendCode: record }, ['127.0.0.1/32']), request);
  assert.equal(ips.at(-1), '198.51.100.2');
  await dispatch(harness({ requestCode: record, resendCode: record }, ['127.0.0.1/32']), {
    ...request,
    remoteAddress: '192.0.2.3',
  });
  assert.equal(ips.at(-1), '192.0.2.3');
});
test('centralized errors retain typed Retry-After without fabricating provider/storage delays', async () => {
  for (const [errorCode, seconds, status] of [
    ['RATE_LIMIT_EXCEEDED', 20, 429],
    ['OTP_CHALLENGE_LOCKED', 300, 429],
    ['EMAIL_DELIVERY_UNAVAILABLE', undefined, 503],
    ['AUTHENTICATION_UNAVAILABLE', undefined, 503],
  ]) {
    const fail = async () => {
      throw new ApplicationError(errorCode, { retryAfterSeconds: seconds });
    };
    const response = await dispatch(harness({ requestCode: fail, resendCode: fail }), {
      method: 'POST',
      url: '/api/auth/request-code',
      headers: browser,
      body: '{"email":"valid@college.invalid"}',
    });
    assert.equal(response.status, status);
    assert.equal(response.body.code, errorCode);
    assert.equal(
      response.headers['retry-after'],
      seconds === undefined ? undefined : String(seconds),
    );
    assert.equal(response.headers['set-cookie'], undefined);
    assert.match(response.headers['access-control-expose-headers'], /Retry-After/);
  }
});
