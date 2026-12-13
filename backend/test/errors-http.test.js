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
const History = require('../dist/modules/event-history/event-history.model');
const User = require('../dist/modules/users/users.model');
const usersService = require('../dist/modules/users/users.service');
const loadAccountFacts = usersService.getAccountFacts;
const { ApplicationError } = require('../dist/shared/errors');
const createApplication = require('../dist/config/express');
const { applicationSettings } = require('./support/authentication-config.cjs');
const secret = 'synthetic-http-error-test-secret-32-bytes';
const sentinel = 'sensitive-synthetic-sentinel';
const accountId = '000000000000000000000002';

function captureLogs(context, admin = false) {
    context.mock.method(usersService, 'getAccountFacts', async id => ({
        id, email: 'current@example.invalid', admin, status: 'active'
    }));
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
    assert.equal(result.body.success, false);
    assert.equal(result.body.message, message);
    assert.equal(typeof result.body.code, 'string');
    assert.deepEqual(Object.keys(result.body).sort(), ['code', 'message', 'success']);
    assert.match(result.headers['x-request-id'], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
}

test('server IDs replace client headers and controlled errors expose safe machine-readable codes', async context => {
    const logs = captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    context.mock.method(User, 'findById', async () => null);
    const token = jwt.sign({ id: accountId, email: 'student@example.invalid', admin: false }, secret, { expiresIn: '20m' });
    const cases = [
        [{ method: 'POST', url: '/api/auth/login', body: '{}' }, 400, 'Invalid request data', 'VALIDATION_ERROR'],
        [{ url: '/api/users/me' }, 401, 'Authentication required', 'AUTHENTICATION_REQUIRED'],
        [{ url: '/api/users/me', headers: { authorization: 'Bearer invalid-token' } }, 401, 'Malformed access token', 'ACCESS_TOKEN_MALFORMED'],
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
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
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
        const result = await dispatch(app, { url: '/api/public/events', headers: { cookie: sentinel, authorization: sentinel } });
        assertError(result, 500, 'Internal server error');
        assert.equal(logs.at(-1).errorCode, 'INTERNAL_ERROR');
    }
    assert.equal(logs.length, failures.length);
    assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('catalog messages/statuses override mutated application error properties', async context => {
    const logs = captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const failure = new ApplicationError('AUTHENTICATION_REQUIRED');
    failure.message = sentinel;
    failure.status = 202;
    context.mock.method(Event, 'find', async () => { throw failure; });
    assertError(await dispatch(app, { url: '/api/public/events' }), 401, 'Authentication required');
    assert.equal(logs[0].errorCode, 'AUTHENTICATION_REQUIRED');
    failure.errorCode = '__proto__';
    assertError(await dispatch(app, { url: '/api/public/events' }), 500, 'Internal server error');
    assert.equal(logs[1].errorCode, 'INTERNAL_ERROR');
    assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('actual Mongoose validation/cast errors map to safe 400 without field values', async context => {
    const logs = captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const validation = new mongoose.Error.ValidationError();
    validation.addError('email', new mongoose.Error.ValidatorError({ path: 'email', value: sentinel, message: sentinel }));
    let failure;
    context.mock.method(Event, 'find', async () => { throw failure; });
    for (failure of [validation, new mongoose.Error.CastError('ObjectId', sentinel, '_id')]) {
        assertError(await dispatch(app, { url: '/api/public/events' }), 400, 'Invalid request data');
        assert.equal(logs.at(-1).errorCode, 'VALIDATION_ERROR');
    }
    assert.equal(logs.length, 2);
    assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('registration duplicate errors are classified centrally without mutating/logging the driver error', async context => {
    const logs = captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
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
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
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
        assert.equal(result.body.code, code);
        assert.equal(logs.at(-1).outcome, 'completed');
    }
    assert.equal(logs.length, cases.length);
    assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('missing Event returns a catalog 404 while wrong credential types are rejected as 400', async context => {
    const logs = captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    context.mock.method(Event, 'findById', async () => null);
    assertError(await dispatch(app, { url: '/api/public/events/000000000000000000000001' }), 404, 'Event not found');
    assertError(await dispatch(app, { method: 'POST', url: '/api/auth/login', body: '{"email":42,"password":"synthetic-password"}' }), 400, 'Invalid request data');
    assert.equal(logs.length, 2);
    assert.deepEqual(logs.map(record => record.errorCode), ['EVENT_NOT_FOUND', 'VALIDATION_ERROR']);
});

test('successful login and Event reads log neither account credentials nor content', async context => {
    const logs = captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const user = new User({ email: 'student@example.invalid', hashed_password: sentinel });
    context.mock.method(user, 'authenticate', () => true);
    context.mock.method(User, 'findOne', () => ({ select: async () => user }));
    context.mock.method(Event, 'findById', async () => new Event({ title: sentinel, description: 'Details', date: new Date('2030-01-15T18:00:00Z'), lat: 43, lng: -79 }));
    const login = await dispatch(app, { method: 'POST', url: '/api/auth/login', body: JSON.stringify({ email: user.email, password: sentinel }) });
    assert.equal(login.status, 200);
    assert.equal(login.body.user.email, user.email);
    assert.equal((await dispatch(app, { url: '/api/public/events/000000000000000000000001' })).body.event.title, sentinel);
    assert.equal(logs.length, 2);
    const output = JSON.stringify(logs);
    for (const value of [sentinel, user.email, login.body.token]) assert.equal(output.includes(value), false);
    for (const record of logs) {
        assert.deepEqual(Object.keys(record).sort(), ['durationMs', 'event', 'method', 'outcome', 'requestId', 'statusCode']);
        assert.equal(record.outcome, 'completed');
    }
});

test('invalid auth bodies/queries fail before persistence and produce only safe validation logs', async context => {
    const logs = captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const lookup = context.mock.method(User, 'findOne', () => { throw new Error('Unexpected database lookup'); });
    const save = context.mock.method(User.prototype, 'save', () => { throw new Error('Unexpected database save'); });
    const valid = { email: 'student@example.invalid', password: sentinel };
    const bodies = [undefined, null, [], {}, { ...valid, email: 42 }, { ...valid, email: { $ne: '' } },
        { ...valid, email: sentinel }, { ...valid, password: 123456 }, { ...valid, password: null },
        { ...valid, password: '' }, { ...valid, admin: true }, { ...valid, status: 'active' },
        { ...valid, hashed_password: sentinel }, { ...valid, [sentinel]: sentinel }, { ...valid, firstName: null }];
    let requests = 0;
    for (const url of ['/api/auth/login', '/api/auth/register']) {
        for (const body of bodies) {
            const result = await dispatch(app, { method: 'POST', url, body: body === undefined ? undefined : JSON.stringify(body) });
            assert.equal(result.status, 400);
            assert.deepEqual(Object.keys(result.body).sort(), ['code', 'message', 'success']);
            assert.ok(['VALIDATION_ERROR', 'INVALID_JSON'].includes(logs.at(-1).errorCode));
            requests += 1;
        }
        assertError(await dispatch(app, { method: 'POST', url: `${url}?token=${sentinel}`, body: JSON.stringify(valid) }), 400, 'Invalid request data');
        requests += 1;
    }
    assertError(await dispatch(app, { method: 'POST', url: '/api/auth/register', body: JSON.stringify({ ...valid, password: 'short' }) }), 400, 'Invalid request data');
    requests += 1;
    assert.equal(lookup.mock.callCount(), 0);
    assert.equal(save.mock.callCount(), 0);
    assert.equal(logs.length, requests);
    assert.ok(logs.every(record => record.outcome === 'completed'));
    assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('current frontend login payload normalizes email and keeps password bytes intact', async context => {
    const logs = captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const password = '  synthetic-password  ';
    const user = new User({ email: 'student@example.invalid', hashed_password: 'synthetic-placeholder' });
    context.mock.method(user, 'authenticate', actual => {
        assert.deepEqual(Buffer.from(actual), Buffer.from(password));
        return true;
    });
    context.mock.method(User, 'findOne', filter => {
        assert.deepEqual(filter, { email: user.email, status: 'active' });
        return { select: async () => user };
    });
    const result = await dispatch(app, { method: 'POST', url: '/api/auth/login', body: JSON.stringify({
        firstName: '', lastName: '', email: ' STUDENT@EXAMPLE.INVALID ', password
    }) });
    assert.equal(result.status, 200);
    assert.equal(result.body.user.email, user.email);
    assert.equal(jwt.verify(result.body.token, secret).id, user._id.toString());
    assert.equal(logs.length, 1);
    assert.equal(logs[0].errorCode, undefined);
});

test('registration accepts both frontend names and optional names without changing password hashing', async context => {
    const logs = captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const password = '  synthetic-password  ';
    const save = context.mock.method(User.prototype, 'save', async function () {
        assert.equal(this.email, 'student@example.invalid');
        assert.equal(this.admin, false);
        assert.equal(this.authenticate(password), true);
        assert.equal(this.authenticate(password.trim()), false);
        return this;
    });
    for (const names of [{ firstName: 'Synthetic', lastName: 'Student' }, {}]) {
        const result = await dispatch(app, { method: 'POST', url: '/api/auth/register', body: JSON.stringify({
            ...names, email: ' STUDENT@EXAMPLE.INVALID ', password
        }) });
        assert.equal(result.status, 201);
        assert.equal('admin' in result.body.user, false);
        assert.equal('hashed_password' in result.body.user, false);
        assert.equal(jwt.verify(result.body.token, secret).admin, false);
    }
    assert.equal(save.mock.callCount(), 2);
    assert.equal(logs.length, 2);
    assert.ok(logs.every(record => record.errorCode === undefined));
});

test('invalid User request sources fail after access checks and before persistence', async context => {
    const logs = captureLogs(context, true);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const token = jwt.sign({ id: accountId, email: 'student@example.invalid', admin: false }, secret, { algorithm: 'HS256', expiresIn: '20m' });
    const adminToken = jwt.sign({ id: accountId, email: 'student@example.invalid', admin: true }, secret, { algorithm: 'HS256', expiresIn: '20m' });
    const lookup = context.mock.method(User, 'findById', () => { throw new Error('Unexpected user lookup'); });
    const update = context.mock.method(User, 'findByIdAndUpdate', () => { throw new Error('Unexpected user update'); });
    const list = context.mock.method(User, 'find', () => { throw new Error('Unexpected user list'); });
    const authorization = { authorization: `Bearer ${token}` };
    const cases = [
        { method: 'PATCH', url: '/api/users/me', headers: authorization },
        { method: 'PATCH', url: '/api/users/me', headers: authorization, body: JSON.stringify({ admin: true }) },
        { method: 'PUT', url: '/api/users/me', headers: authorization, body: JSON.stringify({ password: 'short' }) },
        { method: 'PATCH', url: '/api/users/me', headers: authorization, body: JSON.stringify({ email: 42 }) },
        { method: 'PATCH', url: `/api/users/me?redirect=${sentinel}`, headers: authorization, body: JSON.stringify({ firstName: 'Synthetic' }) },
        { method: 'GET', url: '/api/users/me', headers: authorization, body: JSON.stringify({ firstName: sentinel }) },
        { method: 'DELETE', url: '/api/users/me', headers: authorization, body: '[]' },
        { method: 'GET', url: `/api/users?page=${sentinel}`, headers: { authorization: `Bearer ${adminToken}` } }
    ];
    for (const input of cases) {
        assertError(await dispatch(app, input), 400, 'Invalid request data');
        assert.equal(logs.at(-1).errorCode, 'VALIDATION_ERROR');
    }
    assert.equal(lookup.mock.callCount(), 0);
    assert.equal(update.mock.callCount(), 0);
    assert.equal(list.mock.callCount(), 0);
    assert.equal(logs.length, cases.length);
    assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('profile update normalizes email and preserves password bytes through the mounted API', async context => {
    const logs = captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const token = jwt.sign({ id: accountId, email: 'student@example.invalid', admin: false }, secret, { algorithm: 'HS256', expiresIn: '20m' });
    const password = '  new-synthetic-password  ';
    const user = new User({ email: 'student@example.invalid', hashed_password: 'synthetic-placeholder' });
    context.mock.method(User, 'findById', async id => {
        assert.equal(id, accountId);
        return user;
    });
    context.mock.method(User.prototype, 'save', async function () {
        assert.equal(this.authenticate(password), true);
        assert.equal(this.authenticate(password.trim()), false);
        return this;
    });
    context.mock.method(User, 'findByIdAndUpdate', async (id, update, options) => {
        assert.equal(id, accountId);
        assert.deepEqual(update, { $set: { email: 'changed@example.invalid' } });
        assert.deepEqual(options, { new: true, runValidators: true });
        user.email = update.$set.email;
        return user;
    });
    const result = await dispatch(app, {
        method: 'PATCH',
        url: '/api/users/me',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ email: ' CHANGED@EXAMPLE.INVALID ', password })
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.message, 'User updated successfully');
    assert.equal(result.body.data.email, 'changed@example.invalid');
    assert.equal(logs.length, 1);
    assert.equal(logs[0].errorCode, undefined);
});

test('current-account HTTP failures keep safe envelopes/logs and prevent feature writes', async context => {
    const logs = captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const token = jwt.sign({ id: accountId, email: 'student@example.invalid', admin: true }, secret,
        { algorithm: 'HS256', expiresIn: '20m' });
    const headers = { authorization: `Bearer ${token}` };
    const create = context.mock.method(Event, 'create', () => { throw new Error('Unexpected event write'); });
    for (const [facts, status, message, code] of [
        [null, 401, 'Authentication required', 'ACCOUNT_UNAVAILABLE'],
        [{ id: accountId, status: 'deleted', admin: true }, 401, 'Authentication required', 'ACCOUNT_UNAVAILABLE'],
        [{ id: accountId, status: 'suspended', admin: true }, 403, 'Account access denied', 'ACCOUNT_INACTIVE'],
        [{ id: accountId, status: sentinel, admin: true }, 403, 'Account access denied', 'ACCOUNT_INACTIVE']
    ]) {
        context.mock.method(usersService, 'getAccountFacts', async () => facts);
        const result = await dispatch(app, { method: 'POST', url: '/api/events', headers, body: '{}' });
        assertError(result, status, message);
        assert.equal(logs.at(-1).errorCode, code);
        assert.equal(result.body.code, code);
    }
    for (const failure of [new Error(sentinel), new mongoose.mongo.MongoServerError({ message: sentinel, code: 91 })]) {
        context.mock.method(usersService, 'getAccountFacts', async () => { throw failure; });
        assertError(await dispatch(app, { method: 'POST', url: '/api/events', headers, body: '{}' }),
            500, 'Internal server error');
        assert.equal(logs.at(-1).errorCode, 'INTERNAL_ERROR');
    }
    assert.equal(create.mock.callCount(), 0);
    assert.equal(logs.length, 6);
    assert.equal(JSON.stringify(logs).includes(sentinel), false);
    assert.equal(JSON.stringify(logs).includes(token), false);
});

test('mounted authentication uses real projected account lookup once and no hydrated defaults', async context => {
    captureLogs(context);
    context.mock.method(usersService, 'getAccountFacts', loadAccountFacts);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const token = jwt.sign({ id: accountId, email: 'old@example.invalid', admin: false }, secret,
        { algorithm: 'HS256', expiresIn: '20m' });
    const headers = { authorization: `Bearer ${token}` };
    let storedAccount = { _id: new mongoose.Types.ObjectId(accountId), email: 'new@example.invalid', admin: true, status: 'active' };
    const lookup = context.mock.method(User.collection, 'findOne', async (filter, options) => {
        assert.equal(filter._id.toString(), accountId);
        assert.deepEqual(options.projection, { _id: 1, email: 1, status: 1, admin: 1 });
        return storedAccount;
    });
    const list = context.mock.method(User, 'find', async () => []);
    assert.equal((await dispatch(app, { url: '/api/users', headers })).status, 200);
    storedAccount.admin = false;
    assertError(await dispatch(app, { url: '/api/users', headers }), 403, 'Administrator access required');
    storedAccount.status = undefined;
    assertError(await dispatch(app, { url: '/api/users', headers }), 403, 'Account access denied');
    storedAccount = null;
    assertError(await dispatch(app, { url: '/api/users', headers }), 401, 'Authentication required');
    assert.equal(lookup.mock.callCount(), 4);
    assert.equal(list.mock.callCount(), 1);
});

test('removed Event DELETE returns safe route 404 for every role without database operations', async context => {
    const logs = captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const account = context.mock.method(usersService, 'getAccountFacts', () => { throw new Error('Unexpected lookup'); });
    const remove = context.mock.method(Event.collection, 'findOneAndDelete', () => { throw new Error('Unexpected delete'); });
    const audit = context.mock.method(History, 'create', () => { throw new Error('Unexpected history'); });
    for (const admin of [undefined, false, true]) {
        const headers = admin === undefined ? {} : {
            authorization: `Bearer ${jwt.sign({ id: accountId, email: 'student@example.invalid', admin }, secret, { expiresIn: '20m' })}`
        };
        assertError(await dispatch(app, { method: 'DELETE', url: `/api/events/${accountId}`, headers }), 404, 'Not Found');
        assert.equal(logs.at(-1).errorCode, 'ROUTE_NOT_FOUND');
    }
    assert.equal(account.mock.callCount(), 0);
    assert.equal(remove.mock.callCount(), 0);
    assert.equal(audit.mock.callCount(), 0);
    assert.equal(logs.length, 3);
});

test('Event errors distinguish malformed ID, missing record and forbidden ownership safely', async context => {
    const logs = captureLogs(context, true);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const token = jwt.sign({ id: accountId, email: 'student@example.invalid', admin: true }, secret, { expiresIn: '20m' });
    const headers = { authorization: `Bearer ${token}` };
    let event = null;
    const lookup = context.mock.method(Event, 'findById', async () => event);
    const audit = context.mock.method(History, 'create', () => { throw new Error('Unexpected history'); });
    assertError(await dispatch(app, { url: '/api/public/events/not-an-id' }), 400, 'Invalid request data');
    assert.equal(lookup.mock.callCount(), 0);
    assertError(await dispatch(app, { method: 'PATCH', url: `/api/events/${accountId}`, headers, body: '{}' }),
        404, 'Event not found');
    event = new Event({ title: sentinel, createdBy: new mongoose.Types.ObjectId() });
    const save = context.mock.method(event, 'save', () => { throw new Error('Unexpected save'); });
    assertError(await dispatch(app, { method: 'PATCH', url: `/api/events/${accountId}`, headers, body: '{}' }),
        403, 'Not authorized');
    assert.deepEqual(logs.map(record => record.errorCode), ['VALIDATION_ERROR', 'EVENT_NOT_FOUND', 'EVENT_FORBIDDEN']);
    assert.equal(save.mock.callCount(), 0);
    assert.equal(audit.mock.callCount(), 0);
    assert.equal(JSON.stringify(logs).includes(sentinel), false);
});

test('deleted Event status is rejected for create/update before feature persistence', async context => {
    const logs = captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const token = jwt.sign({ id: accountId, email: 'student@example.invalid', admin: false }, secret, { expiresIn: '20m' });
    const headers = { authorization: `Bearer ${token}` };
    const create = context.mock.method(Event, 'create', () => { throw new Error('Unexpected create'); });
    const lookup = context.mock.method(Event, 'findById', () => { throw new Error('Unexpected lookup'); });
    const audit = context.mock.method(History, 'create', () => { throw new Error('Unexpected audit'); });
    for (const [method, url, input] of [
        ['POST', '/api/events', { title: 'Synthetic', description: 'Details', date: '2030-01-15T18:00:00Z', lat: 43, lng: -79, status: 'deleted' }],
        ['PATCH', `/api/events/${accountId}`, { status: 'deleted' }]
    ]) {
        assertError(await dispatch(app, { method, url, headers, body: JSON.stringify(input) }), 400, 'Invalid request data');
    }
    assert.equal(create.mock.callCount(), 0);
    assert.equal(lookup.mock.callCount(), 0);
    assert.equal(audit.mock.callCount(), 0);
    assert.deepEqual(logs.map(record => record.errorCode), ['VALIDATION_ERROR', 'VALIDATION_ERROR']);
});

const dtoEndpointCases = [
    ['GET', '/api/public/events', 'public-list'],
    ['GET', '/api/public/events/000000000000000000000003', 'public-detail'],
    ['GET', '/api/events', 'event-list'],
    ['GET', '/api/events/000000000000000000000003', 'event-detail'],
    ['POST', '/api/events', 'event-create'],
    ['PATCH', '/api/events/000000000000000000000003', 'event-update'],
    ['GET', '/api/events/000000000000000000000003/history', 'history'],
    ['POST', '/api/auth/login', 'login'],
    ['POST', '/api/auth/register', 'register'],
    ['GET', '/api/users', 'users'],
    ['GET', '/api/users/me', 'me'],
    ['PATCH', '/api/users/me', 'patch-me'],
    ['PUT', '/api/users/me', 'put-me'],
    ['DELETE', '/api/users/me', 'delete-me']
];

for (const [method, url, kind] of dtoEndpointCases) {
    test(`DTO contract: ${method} ${url} has exactly the approved JSON fields`, async context => {
        captureLogs(context, true);
        const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
        // Every fixture is synthetic. Collection guards make accidental real persistence fail locally.
        for (const model of [User, Event, History]) {
            for (const operation of ['find', 'findOne', 'insertOne', 'updateOne', 'findOneAndUpdate', 'findOneAndDelete']) {
                context.mock.method(model.collection, operation, () => { throw new Error('Unexpected database call'); });
            }
        }
        const date = new Date('2030-01-15T18:00:00Z');
        const user = new User({ _id: accountId, firstName: 'Synthetic', lastName: 'Student',
            email: 'student@example.invalid', hashed_password: sentinel, admin: true, qrToken: sentinel });
        const event = new Event({ _id: '000000000000000000000003', title: 'Synthetic event',
            description: 'Synthetic details', location: 'Synthetic campus',
            date, lat: 43, lng: -79, createdBy: accountId });
        const history = new History({ _id: '000000000000000000000004', eventId: event._id,
            userId: user._id, action: 'Event updated', createdAt: date, updatedAt: date });
        for (const document of [user, event, history]) {
            document.set('futurePrivateField', { nested: sentinel }, { strict: false });
            context.mock.method(document, 'toJSON', () => { throw new Error('Document serialization forbidden'); });
        }
        context.mock.method(User, 'findOne', () => ({ select: async () => user }));
        context.mock.method(user, 'authenticate', () => true);
        context.mock.method(User.prototype, 'save', async function () { this._id = user._id; return this; });
        context.mock.method(User, 'findById', async () => user);
        context.mock.method(User, 'findByIdAndUpdate', async () => user);
        context.mock.method(User, 'find', async () => [user]);
        context.mock.method(Event, 'find', async () => [event]);
        context.mock.method(Event, 'findById', async () => event);
        context.mock.method(Event, 'create', async () => event);
        context.mock.method(event, 'save', async () => event);
        context.mock.method(History, 'create', async () => history);
        context.mock.method(History, 'find', async () => [history]);
        const token = jwt.sign({ id: accountId, email: user.email, admin: true }, secret, { expiresIn: '20m' });
        const isPublic = kind.startsWith('public-');
        const headers = isPublic ? { authorization: 'Bearer deliberately-invalid-token' }
            : { authorization: `Bearer ${token}` };
        let body;
        if (['login', 'register'].includes(kind)) body = JSON.stringify({ email: user.email,
            password: 'synthetic-password', firstName: user.firstName, lastName: user.lastName });
        else if (kind === 'event-create') body = JSON.stringify({ title: event.title,
            description: event.description, location: event.location, date: date.toISOString(), lat: 43, lng: -79 });
        else if (['event-update', 'patch-me', 'put-me'].includes(kind)) body = '{}';
        const result = await dispatch(app, { method, url, headers, body });
        assert.equal(result.status, ['register', 'event-create'].includes(kind) ? 201 : 200);
        const self = { id: accountId, email: user.email, firstName: 'Synthetic', lastName: 'Student', fullName: 'Synthetic Student' };
        const publicDTO = { id: event._id.toString(), title: event.title, description: event.description,
            location: event.location, date: date.toISOString(), lat: 43, lng: -79, status: 'published' };
        const authenticatedDTO = { ...publicDTO, canEdit: true };
        let expected;
        switch (kind) {
            case 'public-list': expected = { success: true, events: [publicDTO] }; break;
            case 'public-detail': expected = { success: true, event: publicDTO }; break;
            case 'event-list': expected = { success: true, events: [authenticatedDTO] }; break;
            case 'event-detail': case 'event-create': case 'event-update':
                expected = { success: true, event: authenticatedDTO }; break;
            case 'history': expected = { success: true, history: [{ id: history._id.toString(),
                eventId: event._id.toString(), userId: accountId, action: history.action, createdAt: date.toISOString() }] }; break;
            case 'login': case 'register':
                assert.equal(jwt.verify(result.body.token, secret).id, accountId);
                expected = { success: true, message: kind === 'login'
                    ? 'User authenticated successfully' : 'User registered successfully', token: result.body.token, user: self }; break;
            case 'users': expected = { success: true, message: 'Users List Retrieved Successfully',
                data: [{ ...self, status: 'active', admin: true }] }; break;
            case 'me': expected = { success: true, data: self }; break;
            case 'patch-me': case 'put-me': expected = { success: true, message: 'User updated successfully', data: self }; break;
            case 'delete-me': expected = { success: true, message: 'User deleted successfully', data: self }; break;
        }
        assert.deepEqual(result.body, expected);
        assert.equal(JSON.stringify(result.body).includes(sentinel), false);
        if (isPublic) assert.equal(result.headers['cache-control'], undefined);
        else assert.equal(result.headers['cache-control'], 'private, no-store');
    });
}

test('authenticated Event reads require an active account and never fall back to public DTOs', async context => {
    captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const lookup = context.mock.method(Event, 'find', () => { throw new Error('Unexpected Event read'); });
    const detail = context.mock.method(Event, 'findById', () => { throw new Error('Unexpected Event lookup'); });
    for (const url of ['/api/events', `/api/events/${accountId}`]) {
        for (const headers of [{}, { authorization: 'Bearer invalid-token' }]) {
            const result = await dispatch(app, { url, headers });
            assert.equal(result.status, 401);
            assert.deepEqual(Object.keys(result.body).sort(), ['code', 'message', 'success']);
            assert.equal(result.headers['cache-control'], 'private, no-store');
        }
    }
    const headers = { authorization: `Bearer ${jwt.sign({ id: accountId, email: 'student@example.invalid', admin: false }, secret, { expiresIn: '20m' })}` };
    for (const [status, expected] of [['deleted', 401], ['suspended', 403], ['unknown', 403]]) {
        context.mock.method(usersService, 'getAccountFacts', async id => ({ id, email: 'student@example.invalid', status, admin: false }));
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

test('public Event API has no write/history/User aliases and does not load account facts', async context => {
    captureLogs(context);
    const account = context.mock.method(usersService, 'getAccountFacts', () => { throw new Error('Unexpected account lookup'); });
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    for (const [method, url] of [
        ['POST', '/api/public/events'], ['PATCH', `/api/public/events/${accountId}`],
        ['DELETE', `/api/public/events/${accountId}`], ['GET', `/api/public/events/${accountId}/history`],
        ['GET', '/api/public/users']
    ]) assertError(await dispatch(app, { method, url }), 404, 'Not Found');
    assert.equal(account.mock.callCount(), 0);
});

test('personalized Event reads expose canEdit false for foreign admins and no author identity', async context => {
    captureLogs(context, true);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const event = new Event({ title: 'Synthetic event', description: 'Details',
        date: new Date('2030-01-15T18:00:00Z'), lat: 43, lng: -79, createdBy: new mongoose.Types.ObjectId() });
    context.mock.method(Event, 'find', async () => [event]);
    context.mock.method(Event, 'findById', async () => event);
    const headers = { authorization: `Bearer ${jwt.sign({ id: accountId, email: 'student@example.invalid', admin: true }, secret, { expiresIn: '20m' })}` };
    for (const url of ['/api/events', `/api/events/${event._id}`]) {
        const result = await dispatch(app, { url, headers });
        const dto = result.body.event || result.body.events[0];
        assert.deepEqual(dto, { id: event._id.toString(), title: event.title, description: event.description,
            date: event.date.toISOString(), lat: 43, lng: -79, status: 'published', canEdit: false });
        assert.equal(result.headers['cache-control'], 'private, no-store');
    }
});

test('private cache policy also covers denied admin/history, validation and credential responses', async context => {
    captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    context.mock.method(User, 'findOne', () => ({ select: async () => null }));
    const headers = { authorization: `Bearer ${jwt.sign({ id: accountId, email: 'student@example.invalid', admin: false }, secret, { expiresIn: '20m' })}` };
    for (const [method, url, body, status] of [
        ['GET', '/api/users', undefined, 403],
        ['GET', `/api/events/${accountId}/history`, undefined, 403],
        ['POST', '/api/events', '{}', 400],
        ['POST', '/api/auth/register', '{}', 400],
        ['POST', '/api/auth/login', JSON.stringify({ email: 'student@example.invalid', password: 'synthetic-password' }), 401]
    ]) {
        const result = await dispatch(app, { method, url, body, headers });
        assert.equal(result.status, status);
        assert.equal(result.headers['cache-control'], 'private, no-store');
        assert.deepEqual(Object.keys(result.body).sort(), ['code', 'message', 'success']);
    }
});

test('public catalog codes and bounded Retry-After never trust arbitrary error metadata', async context => {
    captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    let failure;
    context.mock.method(Event, 'find', async () => { throw failure; });
    for (const [error, status, code, retry] of [
        [new ApplicationError('RATE_LIMIT_EXCEEDED', { retryAfterSeconds: 65 }), 429, 'RATE_LIMIT_EXCEEDED', '65'],
        [new ApplicationError('AUTHENTICATION_UNAVAILABLE', { retryAfterSeconds: 30 }), 503, 'AUTHENTICATION_UNAVAILABLE', '30'],
        [new ApplicationError('REFRESH_CONFLICT', { retryAfterSeconds: 5 }), 409, 'REFRESH_CONFLICT', undefined],
        [new ApplicationError('RATE_LIMIT_EXCEEDED', { retryAfterSeconds: Infinity }), 429, 'RATE_LIMIT_EXCEEDED', undefined],
        [Object.assign(new Error(sentinel), { status: 429, retryAfterSeconds: 65, errorCode: 'RATE_LIMIT_EXCEEDED' }),
            500, 'INTERNAL_ERROR', undefined]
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

test('expired code classification requires genuine signature and structurally valid legacy claims', async context => {
    const logs = captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    const now = Math.floor(Date.now() / 1000);
    const payload = { id: accountId, email: 'synthetic@example.invalid', admin: false, iat: now - 120, exp: now - 60 };
    let lookups = 0;
    context.mock.method(usersService, 'getAccountFacts', async () => { lookups += 1; throw new Error('Unexpected lookup'); });
    for (const [token, code] of [
        [jwt.sign(payload, secret), 'ACCESS_TOKEN_EXPIRED'],
        [jwt.sign(payload, 'synthetic-wrong-key'), 'ACCESS_TOKEN_INVALID'],
        [jwt.sign(payload, secret, { algorithm: 'HS384' }), 'ACCESS_TOKEN_INVALID'],
        [jwt.sign({ ...payload, id: 'invalid-id' }, secret), 'ACCESS_TOKEN_MALFORMED'],
        ['not-a-token', 'ACCESS_TOKEN_MALFORMED']
    ]) {
        const response = await dispatch(app, { url: '/api/users/me', headers: { authorization: `Bearer ${token}` } });
        assert.equal(response.status, 401);
        assert.equal(response.body.code, code);
        assert.equal(logs.at(-1).errorCode, code);
        assert.equal(response.headers['cache-control'], 'private, no-store');
        assert.equal(JSON.stringify(logs).includes(token), false);
    }
    assert.equal(lookups, 0);
});

test('06A.1 defines contracts without exposing future P5 handlers or Institution HTTP provisioning', async context => {
    captureLogs(context);
    const app = createApplication(applicationSettings({ JWT_SECRET: secret }));
    for (const [method, url] of [
        ['POST', '/api/auth/request-code'], ['POST', '/api/auth/resend-code'],
        ['POST', '/api/auth/verify-code'], ['POST', '/api/auth/refresh'], ['POST', '/api/auth/logout'],
        ['GET', '/api/sessions'], ['POST', '/api/institutions'], ['POST', '/api/users/me/complete-onboarding']
    ]) {
        const response = await dispatch(app, { method, url });
        assert.equal(response.status, 404);
        assert.equal(response.body.code, 'ROUTE_NOT_FOUND');
    }
});
