/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Exercises the compiled router and middleware without HTTP listeners or MongoDB.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const Event = require('../dist/app/models/events');
const History = require('../dist/app/models/eventHistory');
const User = require('../dist/app/models/users');
let router;

test.before(context => {
    context.mock.method(require('dotenv'), 'config', () => ({}));
    router = require('../dist/app/routers');
});

function prepare(context) {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'router-test-only';
    context.after(() => {
        if (previousSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = previousSecret;
    });
    context.mock.method(console, 'log', () => {});
    for (const model of [Event, History, User]) {
        for (const method of ['find', 'findOne', 'insertOne', 'updateOne', 'findOneAndDelete']) {
            context.mock.method(model.collection, method, () => { throw new Error('Unexpected database operation'); });
        }
    }
}

// Real router dispatch/middleware, with a small response adapter instead of a socket.
function dispatch(method, url, options = {}) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Router did not complete')), 2000);
        const finish = value => { clearTimeout(timer); resolve(value); };
        const request = { method, url, headers: options.headers || {}, body: options.body || {} };
        const response = {
            statusCode: 200,
            status(code) { this.statusCode = code; return this; },
            json(body) { finish({ status: this.statusCode, body: JSON.parse(JSON.stringify(body)) }); return this; }
        };
        router.handle(request, response, error => finish({ error, passedThrough: !error }));
    });
}

function bearer(admin = false) {
    const token = jwt.sign({ id: 'synthetic-user', admin }, 'router-test-only', { algorithm: 'HS256' });
    return { authorization: `Bearer ${token}` };
}

test('health and public Event reads remain anonymous', async context => {
    prepare(context);
    const event = new Event({ title: 'Synthetic event' });
    context.mock.method(Event, 'find', async () => [event]);
    context.mock.method(Event, 'findById', async () => event);
    assert.deepEqual((await dispatch('GET', '/health')).body, { success: true, status: 'ok' });
    assert.equal((await dispatch('GET', '/events')).body.events.length, 1);
    assert.equal((await dispatch('GET', `/events/${event._id}`)).body.event.title, 'Synthetic event');
});

test('registration and login stay public and reach their credential checks', async context => {
    prepare(context);
    for (const url of ['/auth/register', '/auth/login']) {
        const result = await dispatch('POST', url);
        assert.equal(result.error.status, 400);
        assert.equal(result.error.message, 'Email and password are required');
    }
});

test('all currently protected User/Event routes reject guests before database operations', async context => {
    prepare(context);
    for (const [method, url] of [
        ['GET', '/users'], ['GET', '/users/me'], ['PATCH', '/users/me'],
        ['PUT', '/users/me'], ['DELETE', '/users/me'], ['POST', '/events'],
        ['PATCH', '/events/synthetic'], ['DELETE', '/events/synthetic'], ['GET', '/events/synthetic/history']
    ]) {
        const result = await dispatch(method, url);
        assert.equal(result.error.status, 401, `${method} ${url}`);
        assert.equal(result.error.message, 'Authentication required');
    }
});

test('current admin-only routes reject an authenticated non-admin', async context => {
    prepare(context);
    for (const [method, url] of [['GET', '/users'], ['DELETE', '/events/synthetic'], ['GET', '/events/synthetic/history']]) {
        const result = await dispatch(method, url, { headers: bearer() });
        assert.equal(result.error.status, 403);
        assert.equal(result.error.message, 'Administrator access required');
    }
});

test('admin listing and history still reach their handlers after authentication', async context => {
    prepare(context);
    context.mock.method(User, 'find', async () => []);
    context.mock.method(History, 'find', async filter => { assert.deepEqual(filter, { eventId: 'synthetic' }); return []; });
    assert.deepEqual((await dispatch('GET', '/users', { headers: bearer(true) })).body.data, []);
    assert.deepEqual((await dispatch('GET', '/events/synthetic/history', { headers: bearer(true) })).body.history, []);
});

test('authenticated Event creation attaches the token actor and reaches the audit write', async context => {
    prepare(context);
    const event = new Event({ title: 'Synthetic event' });
    context.mock.method(Event, 'create', async data => { assert.equal(data.createdBy, 'synthetic-user'); return event; });
    const audit = context.mock.method(History, 'create', async data => { assert.equal(data.userId, 'synthetic-user'); });
    const result = await dispatch('POST', '/events', { headers: bearer(), body: { title: 'Synthetic event' } });
    assert.equal(result.status, 201);
    assert.equal(result.body.event._id, event._id.toString());
    assert.equal(audit.mock.callCount(), 1);
});

test('unmatched routes and methods still fall through to the application 404 handler', async context => {
    prepare(context);
    assert.equal((await dispatch('GET', '/not-a-route')).passedThrough, true);
    assert.equal((await dispatch('PUT', '/events/synthetic')).passedThrough, true);
});
