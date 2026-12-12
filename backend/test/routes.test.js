/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Exercises the compiled router and middleware without HTTP listeners or MongoDB.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Event = require('../dist/modules/events/events.model');
const History = require('../dist/modules/event-history/event-history.model');
const User = require('../dist/modules/users/users.model');
const signingSecret = 'router-test-only-secret-of-at-least-32-bytes';
const syntheticEventId = '000000000000000000000001';
const validEventInput = {
    title: 'Synthetic event',
    description: 'Synthetic event details',
    date: '2030-01-15T18:00:00.000Z',
    lat: 43.7855,
    lng: -79.2272
};
const router = require('../dist/app/routers')({ JWT_SECRET: signingSecret });

function prepare(context) {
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
        const request = { method, url, headers: options.headers || {}, body: options.body || {}, query: options.query || {} };
        const response = {
            locals: {},
            statusCode: 200,
            status(code) { this.statusCode = code; return this; },
            json(body) { finish({ status: this.statusCode, body: JSON.parse(JSON.stringify(body)) }); return this; }
        };
        router.handle(request, response, error => finish({ error, passedThrough: !error }));
    });
}

function bearer(admin = false) {
    const token = jwt.sign({ id: 'synthetic-user', admin }, signingSecret, { algorithm: 'HS256' });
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

test('registration and login stay public and reject missing credentials through validation', async context => {
    prepare(context);
    for (const url of ['/auth/register', '/auth/login']) {
        const result = await dispatch('POST', url);
        assert.equal(result.error.status, 400);
        assert.equal(result.error.message, 'Invalid request data');
    }
});

test('mounted auth login returns the existing public success contract', async context => {
    prepare(context);
    const user = new User({ email: 'student@example.invalid', hashed_password: 'synthetic-placeholder' });
    context.mock.method(user, 'authenticate', password => password === 'synthetic-password');
    context.mock.method(User, 'findOne', () => ({ select: async () => user }));
    const result = await dispatch('POST', '/auth/login', {
        body: { email: user.email, password: 'synthetic-password' }
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.message, 'User authenticated successfully');
    assert.equal(result.body.user.id, user._id.toString());
    assert.equal(jwt.verify(result.body.token, signingSecret).id, user._id.toString());
});

test('mounted auth registration returns the existing non-admin 201 contract', async context => {
    prepare(context);
    context.mock.method(User.prototype, 'save', async function () { return this; });
    const result = await dispatch('POST', '/auth/register', { body: {
        email: 'student@example.invalid', password: 'synthetic-password'
    } });
    assert.equal(result.status, 201);
    assert.equal(result.body.message, 'User registered successfully');
    assert.equal(result.body.user.admin, false);
    assert.equal(jwt.verify(result.body.token, signingSecret).admin, false);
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
    const invalidUpdate = await dispatch('PATCH', '/users/me', { body: { admin: true } });
    assert.equal(invalidUpdate.error.status, 401);
    assert.equal(invalidUpdate.error.message, 'Authentication required');
});

test('current admin-only routes reject an authenticated non-admin', async context => {
    prepare(context);
    for (const [method, url] of [['GET', '/users'], ['DELETE', '/events/synthetic'], ['GET', '/events/synthetic/history']]) {
        const result = await dispatch(method, url, { headers: bearer() });
        assert.equal(result.error.status, 403);
        assert.equal(result.error.message, 'Administrator access required');
    }
    const invalidList = await dispatch('GET', '/users', { headers: bearer(), query: { page: '1' } });
    assert.equal(invalidList.error.status, 403);
    assert.equal(invalidList.error.message, 'Administrator access required');
});

test('admin listing and history still reach their handlers after authentication', async context => {
    prepare(context);
    context.mock.method(User, 'find', async () => []);
    context.mock.method(History, 'find', async filter => { assert.deepEqual(filter, { eventId: syntheticEventId }); return []; });
    assert.deepEqual((await dispatch('GET', '/users', { headers: bearer(true) })).body.data, []);
    assert.deepEqual((await dispatch('GET', `/events/${syntheticEventId}/history`, { headers: bearer(true) })).body.history, []);
});

test('mounted self-profile read uses the token actor and keeps its response contract', async context => {
    prepare(context);
    const user = new User({ email: 'student@example.invalid' });
    context.mock.method(User, 'findById', async id => {
        assert.equal(id, 'synthetic-user');
        return user;
    });
    const result = await dispatch('GET', '/users/me', { headers: bearer() });
    assert.equal(result.status, 200);
    assert.equal(result.body.data.id, user._id.toString());
    assert.equal(result.body.success, true);
    assert.equal('message' in result.body, false);
});

test('mounted PATCH and PUT retain the same self-update allowlist and actor', async context => {
    prepare(context);
    const user = new User({ email: 'student@example.invalid', firstName: 'Changed' });
    const update = context.mock.method(User, 'findByIdAndUpdate', async (id, changes, options) => {
        assert.equal(id, 'synthetic-user');
        assert.deepEqual(changes, { $set: { firstName: 'Changed' } });
        assert.deepEqual(options, { new: true, runValidators: true });
        return user;
    });
    for (const method of ['PATCH', 'PUT']) {
        const result = await dispatch(method, '/users/me', {
            headers: bearer(), body: { firstName: 'Changed' }
        });
        assert.equal(result.status, 200);
        assert.equal(result.body.message, 'User updated successfully');
        assert.equal(result.body.data.firstName, 'Changed');
        assert.equal(result.body.data.admin, false);
    }
    assert.equal(update.mock.callCount(), 2);
});

test('mounted self deletion retains its status-only update and response', async context => {
    prepare(context);
    const user = new User({ email: 'student@example.invalid', status: 'deleted' });
    context.mock.method(User, 'findByIdAndUpdate', async (id, changes, options) => {
        assert.equal(id, 'synthetic-user');
        assert.equal(changes.$set.status, 'deleted');
        assert.ok(changes.$set.updated instanceof Date);
        assert.deepEqual(options, { new: true });
        return user;
    });
    const result = await dispatch('DELETE', '/users/me', { headers: bearer() });
    assert.equal(result.status, 200);
    assert.equal(result.body.message, 'User deleted successfully');
    assert.equal(result.body.data.status, 'deleted');
});

test('authenticated Event creation attaches the token actor and reaches the audit write', async context => {
    prepare(context);
    const event = new Event({ title: 'Synthetic event' });
    context.mock.method(Event, 'create', async data => { assert.equal(data.createdBy, 'synthetic-user'); return event; });
    const audit = context.mock.method(History, 'create', async data => { assert.equal(data.userId, 'synthetic-user'); });
    const result = await dispatch('POST', '/events', { headers: bearer(), body: validEventInput });
    assert.equal(result.status, 201);
    assert.equal(result.body.event._id, event._id.toString());
    assert.equal(audit.mock.callCount(), 1);
});

test('Event validation rejects invalid authenticated writes before persistence', async context => {
    prepare(context);
    for (const [method, url, body] of [
        ['POST', '/events', { title: 'Incomplete' }],
        ['PATCH', `/events/${syntheticEventId}`, { createdBy: 'ffffffffffffffffffffffff' }],
        ['PATCH', '/events/not-an-object-id', { title: 'Changed' }]
    ]) {
        const result = await dispatch(method, url, { headers: bearer(), body });
        assert.equal(result.error.status, 400);
        assert.equal(result.error.message, 'Invalid request data');
    }
});

test('mounted Event PATCH retains owner update and sequential history', async context => {
    prepare(context);
    const event = new Event({ title: 'Synthetic event', createdBy: new mongoose.Types.ObjectId() });
    const token = jwt.sign({ id: event.createdBy.toString(), admin: false }, signingSecret, { algorithm: 'HS256' });
    const operations = [];
    context.mock.method(Event, 'findById', async id => {
        assert.equal(id, event._id.toString());
        return event;
    });
    context.mock.method(event, 'save', async () => { operations.push('save'); return event; });
    context.mock.method(History, 'create', async data => {
        assert.equal(data.userId, event.createdBy.toString());
        assert.equal(data.action, 'Event updated');
        operations.push('history');
    });
    const result = await dispatch('PATCH', `/events/${event._id}`, {
        headers: { authorization: `Bearer ${token}` }, body: { title: 'Changed' }
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.event.title, 'Changed');
    assert.deepEqual(operations, ['save', 'history']);
});

test('mounted Event DELETE retains the admin gate and legacy removal/audit order', async context => {
    prepare(context);
    const event = new Event({ title: 'Synthetic event' });
    const operations = [];
    context.mock.method(Event, 'findByIdAndDelete', async id => {
        assert.equal(id, event._id.toString());
        operations.push('delete');
        return event;
    });
    context.mock.method(History, 'create', async data => {
        assert.equal(data.userId, 'synthetic-user');
        assert.equal(data.action, 'Event deleted');
        operations.push('history');
    });
    const result = await dispatch('DELETE', `/events/${event._id}`, { headers: bearer(true) });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { success: true, message: 'Event deleted successfully' });
    assert.deepEqual(operations, ['delete', 'history']);
});

test('unmatched routes and methods still fall through to the application 404 handler', async context => {
    prepare(context);
    assert.equal((await dispatch('GET', '/not-a-route')).passedThrough, true);
    assert.equal((await dispatch('PUT', '/events/synthetic')).passedThrough, true);
    assert.equal((await dispatch('GET', '/users/not-a-route')).passedThrough, true);
    assert.equal((await dispatch('POST', '/users/me')).passedThrough, true);
    assert.equal((await dispatch('POST', '/events/synthetic/history')).passedThrough, true);
});
