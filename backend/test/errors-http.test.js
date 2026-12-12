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
const jwt = require('jsonwebtoken');
const Event = require('../dist/modules/events/events.model');
const User = require('../dist/modules/users/users.model');
const { ApplicationError } = require('../dist/shared/errors');
const createApplication = require('../dist/config/express');
const secret = 'synthetic-http-error-test-secret-32-bytes';
const sentinel = 'sensitive-synthetic-sentinel';

function captureLogs(context) {
    const records = [];
    context.mock.method(console, 'info', line => { records.push(JSON.parse(line)); });
    for (const method of ['log', 'warn', 'error']) {
        context.mock.method(console, method, () => { throw new Error('Unexpected extra logging channel'); });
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
            write(chunk, encoding, done) { chunks.push(Buffer.from(chunk)); done(); }
        });
        const req = new IncomingMessage(socket);
        req.method = method;
        req.url = url;
        req.httpVersion = '1.1';
        req.httpVersionMajor = 1;
        req.httpVersionMinor = 1;
        req.headers = {
            host: 'synthetic.invalid',
            ...(body === undefined ? {} : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) }),
            ...headers
        };
        req.once('end', () => { req.complete = true; });
        const res = new ServerResponse(req);
        res.assignSocket(socket);
        const timeout = setTimeout(() => { socket.destroy(); reject(new Error('HTTP stream did not finish')); }, 2000);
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
    assert.deepEqual(result.body, { success: false, message });
    assert.match(result.headers['x-request-id'], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
}

test('server IDs replace client headers and controlled errors preserve the existing envelope', async context => {
    const logs = captureLogs(context);
    const app = createApplication({ JWT_SECRET: secret });
    context.mock.method(User, 'findById', async () => null);
    const token = jwt.sign({ id: 'synthetic-user', admin: false }, secret);
    const cases = [
        [{ method: 'POST', url: '/api/auth/login', body: '{}' }, 400, 'Email and password are required', 'CREDENTIALS_REQUIRED'],
        [{ url: '/api/users/me' }, 401, 'Authentication required', 'AUTHENTICATION_REQUIRED'],
        [{ url: '/api/users/me', headers: { authorization: 'Bearer invalid-token' } }, 401, 'Invalid or expired token', 'INVALID_TOKEN'],
        [{ url: '/api/users', headers: { authorization: `Bearer ${token}` } }, 403, 'Administrator access required', 'ADMIN_REQUIRED'],
        [{ url: '/api/users/me', headers: { authorization: `Bearer ${token}` } }, 404, 'User not found', 'USER_NOT_FOUND'],
        [{ url: `/unknown/${sentinel}?email=${sentinel}` }, 404, 'Not Found', 'ROUTE_NOT_FOUND']
    ];
    const ids = new Set();
    for (const [input, status, message, code] of cases) {
        const result = await dispatch(app, { ...input, headers: { ...input.headers, 'x-request-id': sentinel } });
        assertError(result, status, message);
        assert.notEqual(result.headers['x-request-id'], sentinel);
        ids.add(result.headers['x-request-id']);
        const record = logs.at(-1);
        assert.equal(record.requestId, result.headers['x-request-id']);
        assert.equal(record.errorCode, code);
        assert.equal(record.outcome, 'completed');
    }
    assert.equal(ids.size, cases.length);
    assert.equal(logs.length, cases.length);
    assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('unknown errors and forged library metadata cannot control public status or diagnostics', async context => {
    const logs = captureLogs(context);
    const app = createApplication({ JWT_SECRET: secret });
    let failure;
    context.mock.method(Event, 'find', async () => { throw failure; });
    const failures = [
        Object.assign(new Error(sentinel), { status: 401, statusCode: 400, code: 11000, name: 'ValidationError' }),
        { status: 403, message: sentinel, name: 'CastError', errorCode: sentinel },
        Object.assign(new SyntaxError(sentinel), { type: 'entity.parse.failed', status: 400 }),
        new mongoose.mongo.MongoServerError({ message: sentinel, code: 121 }),
        sentinel,
        'route',
        'router',
        false,
        0,
        undefined,
        null
    ];
    for (failure of failures) {
        const result = await dispatch(app, { url: `/api/events?token=${sentinel}`, headers: { cookie: sentinel, authorization: sentinel } });
        assertError(result, 500, 'Internal server error');
        assert.equal(logs.at(-1).errorCode, 'INTERNAL_ERROR');
    }
    assert.equal(logs.length, failures.length);
    assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('catalog messages/statuses override mutated application error properties', async context => {
    const logs = captureLogs(context);
    const app = createApplication({ JWT_SECRET: secret });
    const failure = new ApplicationError('AUTHENTICATION_REQUIRED');
    failure.message = sentinel;
    failure.status = 202;
    context.mock.method(Event, 'find', async () => { throw failure; });
    assertError(await dispatch(app, { url: '/api/events' }), 401, 'Authentication required');
    assert.equal(logs[0].errorCode, 'AUTHENTICATION_REQUIRED');
    failure.errorCode = '__proto__';
    assertError(await dispatch(app, { url: '/api/events' }), 500, 'Internal server error');
    assert.equal(logs[1].errorCode, 'INTERNAL_ERROR');
    assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('actual Mongoose validation/cast errors map to safe 400 without field values', async context => {
    const logs = captureLogs(context);
    const app = createApplication({ JWT_SECRET: secret });
    const validation = new mongoose.Error.ValidationError();
    validation.addError('email', new mongoose.Error.ValidatorError({ path: 'email', value: sentinel, message: sentinel }));
    let failure;
    context.mock.method(Event, 'find', async () => { throw failure; });
    for (failure of [validation, new mongoose.Error.CastError('ObjectId', sentinel, '_id')]) {
        assertError(await dispatch(app, { url: '/api/events' }), 400, 'Invalid request data');
        assert.equal(logs.at(-1).errorCode, 'INVALID_INPUT');
    }
    assert.equal(logs.length, 2);
    assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('registration duplicate errors are classified centrally without mutating/logging the driver error', async context => {
    const logs = captureLogs(context);
    const app = createApplication({ JWT_SECRET: secret });
    const failure = new mongoose.mongo.MongoServerError({ message: sentinel, code: 11000, keyValue: { email: sentinel } });
    context.mock.method(User.prototype, 'save', async () => { throw failure; });
    assertError(await dispatch(app, {
        method: 'POST', url: '/api/auth/register', body: JSON.stringify({ email: 'student@example.invalid', password: sentinel })
    }), 409, 'Resource already exists');
    assert.equal(failure.status, undefined);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].errorCode, 'DUPLICATE_RESOURCE');
    assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('real body-parser failures use safe messages and one completion log', async context => {
    const logs = captureLogs(context);
    const app = createApplication({ JWT_SECRET: secret });
    const cases = [
        [{ body: `{"password":"${sentinel}"` }, 400, 'Invalid JSON body', 'INVALID_JSON'],
        [{ body: JSON.stringify({ password: sentinel, text: 'a'.repeat(103000) }) }, 413, 'Request body too large', 'PAYLOAD_TOO_LARGE'],
        [{ body: '{}', headers: { 'content-encoding': sentinel } }, 415, 'Unsupported request body encoding', 'UNSUPPORTED_BODY_ENCODING'],
        [{ body: '{}', headers: { 'content-type': `application/json; charset=${sentinel}` } }, 415, 'Unsupported request body encoding', 'UNSUPPORTED_BODY_ENCODING'],
        [{ body: Array.from({ length: 1001 }, (_, i) => `field${i}=${sentinel}`).join('&'), headers: { 'content-type': 'application/x-www-form-urlencoded' } }, 413, 'Request body too large', 'PAYLOAD_TOO_LARGE']
    ];
    for (const [input, status, message, code] of cases) {
        const result = await dispatch(app, { method: 'POST', url: '/api/auth/login', ...input });
        assertError(result, status, message);
        assert.equal(logs.at(-1).errorCode, code);
        assert.equal(logs.at(-1).outcome, 'completed');
    }
    assert.equal(logs.length, cases.length);
    assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('missing Event and wrong credential types remain safe 500 without new validation or lifecycle behavior', async context => {
    const logs = captureLogs(context);
    const app = createApplication({ JWT_SECRET: secret });
    context.mock.method(Event, 'findById', async () => null);
    assertError(await dispatch(app, { url: '/api/events/000000000000000000000001' }), 500, 'Internal server error');
    assertError(await dispatch(app, { method: 'POST', url: '/api/auth/login', body: '{"email":42,"password":"synthetic-password"}' }), 500, 'Internal server error');
    assert.equal(logs.length, 2);
    assert.ok(logs.every(record => record.errorCode === 'INTERNAL_ERROR'));
});

test('successful login and Event reads log neither account credentials nor content', async context => {
    const logs = captureLogs(context);
    const app = createApplication({ JWT_SECRET: secret });
    const user = new User({ email: 'student@example.invalid', hashed_password: sentinel });
    context.mock.method(user, 'authenticate', () => true);
    context.mock.method(User, 'findOne', () => ({ select: async () => user }));
    context.mock.method(Event, 'findById', async () => new Event({ title: sentinel }));
    const login = await dispatch(app, { method: 'POST', url: '/api/auth/login', body: JSON.stringify({ email: user.email, password: sentinel }) });
    assert.equal(login.status, 200);
    assert.equal(login.body.user.email, user.email);
    assert.equal((await dispatch(app, { url: '/api/events/000000000000000000000001' })).body.event.title, sentinel);
    assert.equal(logs.length, 2);
    const output = JSON.stringify(logs);
    for (const value of [sentinel, user.email, login.body.token]) assert.equal(output.includes(value), false);
    for (const record of logs) {
        assert.deepEqual(Object.keys(record).sort(), ['durationMs', 'event', 'method', 'outcome', 'requestId', 'statusCode']);
        assert.equal(record.outcome, 'completed');
    }
});
