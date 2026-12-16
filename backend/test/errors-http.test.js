/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Exercises real Express/body-parser responses over in-memory HTTP streams without sockets or MongoDB.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const { Duplex } = require('node:stream');
const { IncomingMessage, ServerResponse } = require('node:http');
const mongoose = require('mongoose');
const { mockAuthorization, issueForAccount } = require('./support/access-context.cjs');
let activeAuthorization;
const Event = require('../dist/modules/events/events.model');
const History = require('../dist/modules/event-history/event-history.model');
const { ApplicationError } = require('../dist/shared/errors');
const createApplication = require('../dist/config/express');
const { applicationSettings } = require('./support/authentication-config.cjs');
const secret = 'synthetic-http-error-test-secret-32-bytes';
const sentinel = 'sensitive-synthetic-sentinel';
const accountId = '000000000000000000000002';

function captureLogs(context, admin = false) {
  activeAuthorization = mockAuthorization(context, { admin });
  const records = [];
  context.mock.method(console, 'info', (line) => {
    records.push(JSON.parse(line));
  });
  for (const method of ['log', 'warn', 'error']) {
    context.mock.method(console, method, () => {
      throw new Error('Unexpected extra logging channel');
    });
  }
  return records;
}

// Real IncomingMessage/ServerResponse objects exercise Express parsing and serialization.
// The Duplex only collects writes; it opens no network listener or connection.
function dispatch(app, { method = 'GET', url = '/api/health', body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const socket = new Duplex({
      read() {},
      write(chunk, encoding, done) {
        chunks.push(Buffer.from(chunk));
        done();
      },
    });
    const req = new IncomingMessage(socket);
    req.method = method;
    req.url = url;
    req.httpVersion = '1.1';
    req.httpVersionMajor = 1;
    req.httpVersionMinor = 1;
    req.headers = {
      host: 'synthetic.invalid',
      ...(body === undefined
        ? {}
        : {
            'content-type': 'application/json',
            'content-length': String(Buffer.byteLength(body)),
          }),
      ...headers,
    };
    req.once('end', () => {
      req.complete = true;
    });
    const res = new ServerResponse(req);
    res.assignSocket(socket);
    const timeout = setTimeout(() => {
      socket.destroy();
      reject(new Error('HTTP stream did not finish'));
    }, 2000);
    res.once('finish', () => {
      // Let all finish listeners run before simulating the server's socket cleanup.
      setImmediate(() => {
        clearTimeout(timeout);
        try {
          const output = Buffer.concat(chunks).toString();
          const data = JSON.parse(output.slice(output.indexOf('\r\n\r\n') + 4));
          resolve({ status: res.statusCode, headers: res.getHeaders(), body: data });
        } catch (error) {
          reject(error);
        } finally {
          socket.destroy();
        }
      });
    });
    app(req, res);
    if (body !== undefined) req.push(body);
    req.push(null);
  });
}

function assertError(result, status, message) {
  assert.equal(result.status, status);
  assert.equal(result.body.success, false);
  assert.equal(result.body.message, message);
  assert.equal(typeof result.body.code, 'string');
  assert.deepEqual(Object.keys(result.body).sort(), ['code', 'message', 'success']);
  assert.match(
    result.headers['x-request-id'],
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
}

test('unknown errors and forged library metadata cannot control public status or diagnostics', async (context) => {
  const logs = captureLogs(context);
  const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
  let failure;
  context.mock.method(Event, 'find', async () => {
    throw failure;
  });
  const failures = [
    Object.assign(new Error(sentinel), {
      status: 401,
      statusCode: 400,
      code: 11000,
      name: 'ValidationError',
    }),
    { status: 403, message: sentinel, name: 'CastError', errorCode: sentinel },
    Object.assign(new SyntaxError(sentinel), { type: 'entity.parse.failed', status: 400 }),
    new mongoose.mongo.MongoServerError({ message: sentinel, code: 121 }),
    sentinel,
    'route',
    'router',
    false,
    0,
    undefined,
    null,
  ];
  for (failure of failures) {
    const result = await dispatch(app, {
      url: '/api/public/events',
      headers: { cookie: sentinel, authorization: sentinel },
    });
    assertError(result, 500, 'Internal server error');
    assert.equal(logs.at(-1).errorCode, 'INTERNAL_ERROR');
  }
  assert.equal(logs.length, failures.length);
  assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('catalog messages/statuses override mutated application error properties', async (context) => {
  const logs = captureLogs(context);
  const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
  const failure = new ApplicationError('AUTHENTICATION_REQUIRED');
  failure.message = sentinel;
  failure.status = 202;
  context.mock.method(Event, 'find', async () => {
    throw failure;
  });
  assertError(await dispatch(app, { url: '/api/public/events' }), 401, 'Authentication required');
  assert.equal(logs[0].errorCode, 'AUTHENTICATION_REQUIRED');
  failure.errorCode = '__proto__';
  assertError(await dispatch(app, { url: '/api/public/events' }), 500, 'Internal server error');
  assert.equal(logs[1].errorCode, 'INTERNAL_ERROR');
  assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('actual Mongoose validation/cast errors map to safe 400 without field values', async (context) => {
  const logs = captureLogs(context);
  const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
  const validation = new mongoose.Error.ValidationError();
  validation.addError(
    'email',
    new mongoose.Error.ValidatorError({ path: 'email', value: sentinel, message: sentinel }),
  );
  let failure;
  context.mock.method(Event, 'find', async () => {
    throw failure;
  });
  for (failure of [validation, new mongoose.Error.CastError('ObjectId', sentinel, '_id')]) {
    assertError(await dispatch(app, { url: '/api/public/events' }), 400, 'Invalid request data');
    assert.equal(logs.at(-1).errorCode, 'VALIDATION_ERROR');
  }
  assert.equal(logs.length, 2);
  assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('removed Event DELETE returns safe route 404 for every role without database operations', async (context) => {
  const logs = captureLogs(context);
  const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
  const account = context.mock.method(activeAuthorization, 'load', () => {
    throw new Error('Unexpected lookup');
  });
  const remove = context.mock.method(Event.collection, 'findOneAndDelete', () => {
    throw new Error('Unexpected delete');
  });
  const audit = context.mock.method(History, 'create', () => {
    throw new Error('Unexpected history');
  });
  for (const admin of [undefined, false, true]) {
    const headers =
      admin === undefined
        ? {}
        : {
            authorization: `Bearer ${issueForAccount({ id: accountId, email: 'student@example.invalid', admin }, secret, { expiresIn: '20m' })}`,
          };
    assertError(
      await dispatch(app, { method: 'DELETE', url: `/api/events/${accountId}`, headers }),
      404,
      'Not Found',
    );
    assert.equal(logs.at(-1).errorCode, 'ROUTE_NOT_FOUND');
  }
  assert.equal(account.mock.callCount(), 0);
  assert.equal(remove.mock.callCount(), 0);
  assert.equal(audit.mock.callCount(), 0);
  assert.equal(logs.length, 3);
});

test('Event errors distinguish malformed ID, missing record and forbidden ownership safely', async (context) => {
  const logs = captureLogs(context, true);
  const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
  const token = issueForAccount(
    { id: accountId, email: 'student@example.invalid', admin: true },
    secret,
    { expiresIn: '20m' },
  );
  const headers = { authorization: `Bearer ${token}` };
  let event = null;
  const lookup = context.mock.method(Event, 'findById', async () => event);
  const audit = context.mock.method(History, 'create', () => {
    throw new Error('Unexpected history');
  });
  assertError(
    await dispatch(app, { url: '/api/public/events/not-an-id' }),
    400,
    'Invalid request data',
  );
  assert.equal(lookup.mock.callCount(), 0);
  assertError(
    await dispatch(app, { method: 'PATCH', url: `/api/events/${accountId}`, headers, body: '{}' }),
    404,
    'Event not found',
  );
  event = new Event({ title: sentinel, createdBy: new mongoose.Types.ObjectId() });
  const save = context.mock.method(event, 'save', () => {
    throw new Error('Unexpected save');
  });
  assertError(
    await dispatch(app, { method: 'PATCH', url: `/api/events/${accountId}`, headers, body: '{}' }),
    403,
    'Not authorized',
  );
  assert.deepEqual(
    logs.map((record) => record.errorCode),
    ['VALIDATION_ERROR', 'EVENT_NOT_FOUND', 'EVENT_FORBIDDEN'],
  );
  assert.equal(save.mock.callCount(), 0);
  assert.equal(audit.mock.callCount(), 0);
  assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('deleted Event status is rejected for create/update before feature persistence', async (context) => {
  const logs = captureLogs(context);
  const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
  const token = issueForAccount(
    { id: accountId, email: 'student@example.invalid', admin: false },
    secret,
    { expiresIn: '20m' },
  );
  const headers = { authorization: `Bearer ${token}` };
  const create = context.mock.method(Event, 'create', () => {
    throw new Error('Unexpected create');
  });
  const lookup = context.mock.method(Event, 'findById', () => {
    throw new Error('Unexpected lookup');
  });
  const audit = context.mock.method(History, 'create', () => {
    throw new Error('Unexpected audit');
  });
  for (const [method, url, input] of [
    [
      'POST',
      '/api/events',
      {
        title: 'Synthetic',
        description: 'Details',
        date: '2030-01-15T18:00:00Z',
        lat: 43,
        lng: -79,
        status: 'deleted',
      },
    ],
    ['PATCH', `/api/events/${accountId}`, { status: 'deleted' }],
  ]) {
    assertError(
      await dispatch(app, { method, url, headers, body: JSON.stringify(input) }),
      400,
      'Invalid request data',
    );
  }
  assert.equal(create.mock.callCount(), 0);
  assert.equal(lookup.mock.callCount(), 0);
  assert.equal(audit.mock.callCount(), 0);
  assert.deepEqual(
    logs.map((record) => record.errorCode),
    ['VALIDATION_ERROR', 'VALIDATION_ERROR'],
  );
});

test('authenticated Event reads require an active account and never fall back to public DTOs', async (context) => {
  captureLogs(context);
  const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
  const lookup = context.mock.method(Event, 'find', () => {
    throw new Error('Unexpected Event read');
  });
  const detail = context.mock.method(Event, 'findById', () => {
    throw new Error('Unexpected Event lookup');
  });
  for (const url of ['/api/events', `/api/events/${accountId}`]) {
    for (const headers of [{}, { authorization: 'Bearer invalid-token' }]) {
      const result = await dispatch(app, { url, headers });
      assert.equal(result.status, 401);
      assert.deepEqual(Object.keys(result.body).sort(), ['code', 'message', 'success']);
      assert.equal(result.headers['cache-control'], 'private, no-store');
    }
  }
  const headers = {
    authorization: `Bearer ${issueForAccount({ id: accountId, email: 'student@example.invalid', admin: false }, secret, { expiresIn: '20m' })}`,
  };
  for (const [status, expected] of [
    ['deleted', 401],
    ['suspended', 403],
    ['unknown', 403],
  ]) {
    activeAuthorization.state.status = status;
    for (const url of ['/api/events', `/api/events/${accountId}`]) {
      const result = await dispatch(app, { url, headers });
      assert.equal(result.status, expected);
      assert.equal(result.headers['cache-control'], 'private, no-store');
      assert.deepEqual(Object.keys(result.body).sort(), ['code', 'message', 'success']);
    }
  }
  assert.equal(lookup.mock.callCount(), 0);
  assert.equal(detail.mock.callCount(), 0);
});

test('public Event API has no write/history/User aliases and does not load account facts', async (context) => {
  captureLogs(context);
  const account = context.mock.method(activeAuthorization, 'load', () => {
    throw new Error('Unexpected account lookup');
  });
  const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
  for (const [method, url] of [
    ['POST', '/api/public/events'],
    ['PATCH', `/api/public/events/${accountId}`],
    ['DELETE', `/api/public/events/${accountId}`],
    ['GET', `/api/public/events/${accountId}/history`],
    ['GET', '/api/public/users'],
  ])
    assertError(await dispatch(app, { method, url }), 404, 'Not Found');
  assert.equal(account.mock.callCount(), 0);
});

test('personalized Event reads expose canEdit false for foreign admins and no author identity', async (context) => {
  captureLogs(context, true);
  const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
  const event = new Event({
    title: 'Synthetic event',
    description: 'Details',
    date: new Date('2030-01-15T18:00:00Z'),
    lat: 43,
    lng: -79,
    createdBy: new mongoose.Types.ObjectId(),
  });
  context.mock.method(Event, 'find', async () => [event]);
  context.mock.method(Event, 'findById', async () => event);
  const headers = {
    authorization: `Bearer ${issueForAccount({ id: accountId, email: 'student@example.invalid', admin: true }, secret, { expiresIn: '20m' })}`,
  };
  for (const url of ['/api/events', `/api/events/${event._id}`]) {
    const result = await dispatch(app, { url, headers });
    const dto = result.body.event || result.body.events[0];
    assert.deepEqual(dto, {
      id: event._id.toString(),
      title: event.title,
      description: event.description,
      date: event.date.toISOString(),
      lat: 43,
      lng: -79,
      status: 'published',
      canEdit: false,
    });
    assert.equal(result.headers['cache-control'], 'private, no-store');
  }
});

test('public catalog codes and bounded Retry-After never trust arbitrary error metadata', async (context) => {
  captureLogs(context);
  const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
  let failure;
  context.mock.method(Event, 'find', async () => {
    throw failure;
  });
  for (const [error, status, code, retry] of [
    [
      new ApplicationError('RATE_LIMIT_EXCEEDED', { retryAfterSeconds: 65 }),
      429,
      'RATE_LIMIT_EXCEEDED',
      '65',
    ],
    [
      new ApplicationError('AUTHENTICATION_UNAVAILABLE', { retryAfterSeconds: 30 }),
      503,
      'AUTHENTICATION_UNAVAILABLE',
      '30',
    ],
    [
      new ApplicationError('REFRESH_CONFLICT', { retryAfterSeconds: 5 }),
      409,
      'REFRESH_CONFLICT',
      undefined,
    ],
    [
      new ApplicationError('RATE_LIMIT_EXCEEDED', { retryAfterSeconds: Infinity }),
      429,
      'RATE_LIMIT_EXCEEDED',
      undefined,
    ],
    [
      Object.assign(new Error(sentinel), {
        status: 429,
        retryAfterSeconds: 65,
        errorCode: 'RATE_LIMIT_EXCEEDED',
      }),
      500,
      'INTERNAL_ERROR',
      undefined,
    ],
  ]) {
    failure = error;
    const response = await dispatch(app, { url: '/api/public/events' });
    assert.equal(response.status, status);
    assert.equal(response.body.code, code);
    assert.equal(response.headers['retry-after'], retry);
    assert.equal(response.headers['set-cookie'], undefined);
    assert.equal(JSON.stringify(response.body).includes(sentinel), false);
  }
});

test('central parser errors and sensitive paths keep redacted one-completion logs after cutover', async (context) => {
  const logs = captureLogs(context),
    app = createApplication(applicationSettings({ JWT_SECRET: secret }));
  for (const [input, expected] of [
    [{ method: 'POST', url: '/api/absent', body: `{"private":"${sentinel}"` }, 'INVALID_JSON'],
    [
      {
        method: 'POST',
        url: '/api/absent',
        body: JSON.stringify({ private: sentinel, padding: 'x'.repeat(103000) }),
      },
      'PAYLOAD_TOO_LARGE',
    ],
    [
      { method: 'POST', url: '/api/absent', body: '{}', headers: { 'content-encoding': sentinel } },
      'UNSUPPORTED_BODY_ENCODING',
    ],
    [
      {
        method: 'POST',
        url: '/api/absent',
        body: '{}',
        headers: { 'content-type': `application/json; charset=${sentinel}` },
      },
      'UNSUPPORTED_BODY_ENCODING',
    ],
    [
      {
        method: 'POST',
        url: '/api/absent',
        body: Array.from({ length: 1001 }, (_, i) => `field${i}=${sentinel}`).join('&'),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      },
      'PAYLOAD_TOO_LARGE',
    ],
    [
      {
        method: 'POST',
        url: '/api/auth/request-code',
        body: '{"email":42}',
        headers: { origin: 'http://localhost:5173', 'x-unicon-client': 'web' },
      },
      'VALIDATION_ERROR',
    ],
  ]) {
    const reply = await dispatch(app, input);
    assert.equal(reply.body.code, expected);
    assert.equal(logs.at(-1).errorCode, expected);
    assert.equal(reply.headers['set-cookie'], undefined);
  }
  assert.equal(logs.length, 6);
  assert.equal(JSON.stringify(logs).includes(sentinel), false);
});
test('server-generated request IDs and private failures never echo client identifiers, credentials or diagnostics', async (context) => {
  const logs = captureLogs(context),
    app = createApplication(applicationSettings({ JWT_SECRET: secret }));
  for (const input of [
    { url: '/api/users/me' },
    { url: '/api/users/me', headers: { authorization: 'Bearer invalid-token' } },
    { method: 'POST', url: '/api/auth/login', body: '{}' },
    {
      method: 'POST',
      url: '/api/auth/refresh',
      headers: {
        origin: 'http://localhost:5173',
        'x-unicon-client': 'web',
        cookie: `unicon-refresh-dev=${sentinel}`,
      },
    },
  ]) {
    const reply = await dispatch(app, {
      ...input,
      headers: { ...input.headers, 'x-request-id': sentinel },
    });
    assert.equal(reply.body.success, false);
    assert.notEqual(reply.headers['x-request-id'], sentinel);
    assert.equal(reply.headers['cache-control'], 'private, no-store');
    assert.equal(logs.at(-1).requestId, reply.headers['x-request-id']);
  }
  assert.equal(logs.length, 4);
  assert.equal(JSON.stringify(logs).includes(sentinel), false);
});
test('real duplicate persistence errors are classified without trusting forged error metadata or logging values', async (context) => {
  const logs = captureLogs(context),
    app = createApplication(applicationSettings({ JWT_SECRET: secret })),
    failure = new mongoose.mongo.MongoServerError({
      message: sentinel,
      code: 11000,
      keyValue: { email: sentinel },
    });
  context.mock.method(Event, 'find', async () => {
    throw failure;
  });
  assertError(await dispatch(app, { url: '/api/public/events' }), 409, 'Resource already exists');
  assert.equal(failure.status, undefined);
  assert.equal(JSON.stringify(logs).includes(sentinel), false);
});
