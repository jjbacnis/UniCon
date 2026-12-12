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
const usersService = require('../dist/modules/users/users.service');
const signingSecret = 'router-test-only-secret-of-at-least-32-bytes';
const syntheticEventId = '000000000000000000000001';
const accountId = '000000000000000000000002';
const validEventInput = {
    title: 'Synthetic event',
    description: 'Synthetic event details',
    date: '2030-01-15T18:00:00.000Z',
    lat: 43.7855,
    lng: -79.2272
};
const router = require('../dist/app/routers')({ JWT_SECRET: signingSecret });

function prepare(context, admin = false) {
    context.mock.method(console, 'log', () => {});
    context.mock.method(usersService, 'getAccountFacts', async id => ({
        id, email: 'current@example.invalid', admin, status: 'active'
    }));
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
            set() { return this; },
            status(code) { this.statusCode = code; return this; },
            json(body) { finish({ status: this.statusCode, body: JSON.parse(JSON.stringify(body)) }); return this; }
        };
        router.handle(request, response, error => finish({ error, passedThrough: !error }));
    });
}

function bearer(admin = false) {
    const token = jwt.sign({ id: accountId, email: 'student@example.invalid', admin }, signingSecret,
        { algorithm: 'HS256', expiresIn: '20m' });
    return { authorization: `Bearer ${token}` };
}

test('health and public Event reads remain anonymous', async context => {
    prepare(context);
    const event = new Event({ title: 'Synthetic event', description: 'Details',
        date: new Date('2030-01-15T18:00:00Z'), lat: 43, lng: -79 });
    context.mock.method(Event, 'find', async () => [event]);
    context.mock.method(Event, 'findById', async () => event);
    assert.deepEqual((await dispatch('GET', '/health')).body, { success: true, status: 'ok' });
    assert.equal((await dispatch('GET', '/public/events')).body.events.length, 1);
    assert.equal((await dispatch('GET', `/public/events/${event._id}`)).body.event.title, 'Synthetic event');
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
    assert.equal('admin' in result.body.user, false);
    assert.equal(jwt.verify(result.body.token, signingSecret).admin, false);
});

test('all currently protected User/Event routes reject guests before database operations', async context => {
    prepare(context);
    for (const [method, url] of [
        ['GET', '/users'], ['GET', '/users/me'], ['PATCH', '/users/me'],
        ['PUT', '/users/me'], ['DELETE', '/users/me'], ['POST', '/events'],
        ['PATCH', '/events/synthetic'], ['GET', '/events/synthetic/history']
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
    for (const [method, url] of [['GET', '/users'], ['GET', '/events/synthetic/history']]) {
        const result = await dispatch(method, url, { headers: bearer() });
        assert.equal(result.error.status, 403);
        assert.equal(result.error.message, 'Administrator access required');
    }
    const invalidList = await dispatch('GET', '/users', { headers: bearer(), query: { page: '1' } });
    assert.equal(invalidList.error.status, 403);
    assert.equal(invalidList.error.message, 'Administrator access required');
});

test('admin listing and history still reach their handlers after authentication', async context => {
    prepare(context, true);
    context.mock.method(User, 'find', async () => []);
    context.mock.method(History, 'find', async filter => { assert.deepEqual(filter, { eventId: syntheticEventId }); return []; });
    assert.deepEqual((await dispatch('GET', '/users', { headers: bearer(true) })).body.data, []);
    assert.deepEqual((await dispatch('GET', `/events/${syntheticEventId}/history`, { headers: bearer(true) })).body.history, []);
});

test('mounted self-profile read uses the token actor and keeps its response contract', async context => {
    prepare(context);
    const user = new User({ email: 'student@example.invalid' });
    context.mock.method(User, 'findById', async id => {
        assert.equal(id, accountId);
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
        assert.equal(id, accountId);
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
        assert.equal('admin' in result.body.data, false);
    }
    assert.equal(update.mock.callCount(), 2);
});

test('mounted self deletion retains its status-only update and response', async context => {
    prepare(context);
    let currentStatus = 'active';
    context.mock.method(usersService, 'getAccountFacts', async id => ({
        id, email: 'student@example.invalid', admin: false, status: currentStatus
    }));
    const user = new User({ email: 'student@example.invalid', status: 'deleted' });
    context.mock.method(User, 'findByIdAndUpdate', async (id, changes, options) => {
        assert.equal(id, accountId);
        assert.equal(changes.$set.status, 'deleted');
        assert.ok(changes.$set.updated instanceof Date);
        assert.deepEqual(options, { new: true });
        currentStatus = 'deleted';
        return user;
    });
    const headers = bearer();
    const result = await dispatch('DELETE', '/users/me', { headers });
    assert.equal(result.status, 200);
    assert.equal(result.body.message, 'User deleted successfully');
    assert.equal('status' in result.body.data, false);
    assert.equal((await dispatch('GET', '/users/me', { headers })).error.errorCode, 'ACCOUNT_UNAVAILABLE');
});

test('authenticated Event creation attaches the token actor and reaches the audit write', async context => {
    prepare(context);
    const event = new Event({ ...validEventInput });
    context.mock.method(Event, 'create', async data => { assert.equal(data.createdBy, accountId); return event; });
    const audit = context.mock.method(History, 'create', async data => { assert.equal(data.userId, accountId); });
    const result = await dispatch('POST', '/events', { headers: bearer(), body: validEventInput });
    assert.equal(result.status, 201);
    assert.equal(result.body.event.id, event._id.toString());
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

test('mounted owner PATCH cancels the Event without removing it and appends history', async context => {
    prepare(context);
    const event = new Event({ ...validEventInput, createdBy: new mongoose.Types.ObjectId() });
    const token = jwt.sign({ id: event.createdBy.toString(), email: 'student@example.invalid', admin: false },
        signingSecret, { algorithm: 'HS256', expiresIn: '20m' });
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
        headers: { authorization: `Bearer ${token}` }, body: { title: 'Changed', status: 'cancelled' }
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.event.title, 'Changed');
    assert.equal(result.body.event.status, 'cancelled');
    assert.equal(result.body.event.id, event._id.toString());
    assert.equal(result.body.event.canEdit, true);
    assert.deepEqual(operations, ['save', 'history']);
});

test('Event DELETE is absent for guests, owners and administrators without persistence calls', async context => {
    prepare(context, true);
    const remove = context.mock.method(Event, 'findByIdAndDelete', () => { throw new Error('Unexpected removal'); });
    const audit = context.mock.method(History, 'create', () => { throw new Error('Unexpected audit'); });
    const lookup = context.mock.method(usersService, 'getAccountFacts', () => { throw new Error('Unexpected account lookup'); });
    for (const headers of [{}, bearer(false), bearer(true)]) {
        assert.equal((await dispatch('DELETE', `/events/${syntheticEventId}`, { headers })).passedThrough, true);
    }
    assert.equal(remove.mock.callCount(), 0);
    assert.equal(audit.mock.callCount(), 0);
    assert.equal(lookup.mock.callCount(), 0);
});

test('unmatched routes and methods still fall through to the application 404 handler', async context => {
    prepare(context);
    assert.equal((await dispatch('GET', '/not-a-route')).passedThrough, true);
    assert.equal((await dispatch('PUT', '/events/synthetic')).passedThrough, true);
    assert.equal((await dispatch('GET', '/users/not-a-route')).passedThrough, true);
    assert.equal((await dispatch('POST', '/users/me')).passedThrough, true);
    assert.equal((await dispatch('POST', '/events/synthetic/history')).passedThrough, true);
});

test('mounted admin routes immediately reflect both grants and revocations after JWT issuance', async context => {
    prepare(context);
    let currentAdmin = false;
    const lookup = context.mock.method(usersService, 'getAccountFacts', async id => ({
        id, email: 'changed@example.invalid', admin: currentAdmin, status: 'active'
    }));
    const list = context.mock.method(User, 'find', async () => []);
    const oldNonAdminToken = bearer(false);
    const oldAdminToken = bearer(true);
    for (const headers of [oldNonAdminToken, oldAdminToken]) {
        assert.equal((await dispatch('GET', '/users', { headers })).error.errorCode, 'ADMIN_REQUIRED');
    }
    assert.equal(list.mock.callCount(), 0);
    currentAdmin = true;
    assert.equal((await dispatch('GET', '/users', { headers: oldNonAdminToken })).status, 200);
    currentAdmin = false;
    assert.equal((await dispatch('GET', '/users', { headers: oldAdminToken })).error.errorCode, 'ADMIN_REQUIRED');
    assert.equal(list.mock.callCount(), 1);
    assert.equal(lookup.mock.callCount(), 4);
});

test('protected self-profile uses stable account ID after email changes', async context => {
    prepare(context);
    let currentEmail = 'student@example.invalid';
    context.mock.method(usersService, 'getAccountFacts', async id => ({
        id, email: currentEmail, admin: false, status: 'active'
    }));
    context.mock.method(User, 'findById', async id => {
        assert.equal(id, accountId);
        return new User({ _id: accountId, email: currentEmail });
    });
    const headers = bearer();
    assert.equal((await dispatch('GET', '/users/me', { headers })).body.data.email, currentEmail);
    currentEmail = 'changed@example.invalid';
    const result = await dispatch('GET', '/users/me', { headers });
    assert.equal(result.status, 200);
    assert.equal(result.body.data.email, 'changed@example.invalid');
    assert.equal(result.body.data.id, accountId);
});

test('inactive accounts cannot reach any protected User/Event operation', async context => {
    prepare(context);
    for (const status of ['suspended', 'deleted', 'unexpected']) {
        context.mock.method(usersService, 'getAccountFacts', async id => ({
            id, email: 'student@example.invalid', admin: true, status
        }));
        for (const [method, url] of [
            ['GET', '/users'], ['GET', '/users/me'], ['PATCH', '/users/me'],
            ['PUT', '/users/me'], ['DELETE', '/users/me'], ['POST', '/events'],
            ['PATCH', `/events/${syntheticEventId}`],
            ['GET', `/events/${syntheticEventId}/history`]
        ]) {
            const result = await dispatch(method, url, { headers: bearer(true) });
            assert.equal(result.error.errorCode, status === 'deleted' ? 'ACCOUNT_UNAVAILABLE' : 'ACCOUNT_INACTIVE');
        }
    }
});

test('mounted Event updates reject foreign admins and allow owners with either role', async context => {
    prepare(context);
    let currentAdmin = true;
    context.mock.method(usersService, 'getAccountFacts', async id => ({
        id, email: 'student@example.invalid', admin: currentAdmin, status: 'active'
    }));
    const event = new Event({ ...validEventInput, createdBy: new mongoose.Types.ObjectId() });
    context.mock.method(Event, 'findById', async () => event);
    const save = context.mock.method(event, 'save', async () => event);
    const audit = context.mock.method(History, 'create', async () => {});
    assert.equal((await dispatch('PATCH', `/events/${event._id}`, {
        headers: bearer(false), body: { title: 'Admin update' }
    })).error.errorCode, 'EVENT_FORBIDDEN');
    currentAdmin = false;
    assert.equal((await dispatch('PATCH', `/events/${event._id}`, {
        headers: bearer(true), body: { title: 'Denied' }
    })).error.errorCode, 'EVENT_FORBIDDEN');
    event.createdBy = new mongoose.Types.ObjectId(accountId);
    assert.equal((await dispatch('PATCH', `/events/${event._id}`, {
        headers: bearer(false), body: { title: 'Owner update' }
    })).status, 200);
    currentAdmin = true;
    assert.equal((await dispatch('PATCH', `/events/${event._id}`, {
        headers: bearer(true), body: { title: 'Owner admin update' }
    })).status, 200);
    assert.equal(save.mock.callCount(), 2);
    assert.equal(audit.mock.callCount(), 2);
});
