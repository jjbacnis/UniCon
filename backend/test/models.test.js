/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Guards compiled model behavior using synthetic documents and mocked persistence.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../dist/modules/users/users.model');
const Event = require('../dist/modules/events/events.model');
const EventHistory = require('../dist/modules/event-history/event-history.model');

function makeEvent(overrides = {}) {
    return new Event({
        title: 'Campus meetup',
        description: 'A synthetic test event',
        date: new Date('2030-01-15T18:00:00Z'),
        createdBy: new mongoose.Types.ObjectId(),
        lat: 43,
        lng: -79,
        ...overrides
    });
}

test('User password virtual and methods retain bcrypt cost and JSON hash exclusion', () => {
    const user = new User({ email: 'student@example.invalid' });
    user.password = 'synthetic-password';
    assert.notEqual(user.hashed_password, 'synthetic-password');
    assert.equal(bcrypt.getRounds(user.hashed_password), 12);
    assert.equal(user.authenticate('synthetic-password'), true);
    assert.equal(user.authenticate('incorrect-password'), false);
    const separatelyHashed = user.hashPassword('another-synthetic-password');
    assert.equal(bcrypt.getRounds(separatelyHashed), 12);
    assert.equal(bcrypt.compareSync('another-synthetic-password', separatelyHashed), true);

    user.__v = 3;
    const json = JSON.parse(JSON.stringify(user));
    assert.equal(json.id, user._id.toString());
    assert.equal('_id' in json, false);
    assert.equal('__v' in json, false);
    assert.equal('hashed_password' in json, false);
    assert.equal('password' in json, false);
    assert.equal(typeof user.hashed_password, 'string');
});

test('User virtuals, normalization and defaults preserve the existing profile contract', () => {
    const user = new User({ email: ' STUDENT@EXAMPLE.INVALID ' });
    user.fullName = 'Alex Jamie Morgan';
    assert.equal(user.firstName, 'Alex');
    assert.equal(user.lastName, 'Jamie');
    assert.equal(user.fullName, 'Alex Jamie');
    user.fullName = 'Alex';
    assert.equal(user.lastName, '');
    assert.equal(user.toJSON().fullName, 'Alex');
    assert.equal(user.email, 'student@example.invalid');
    assert.equal(user.status, 'active');
    assert.equal(user.admin, false);
    assert.match(user.qrToken, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.ok(user.created instanceof Date);
    assert.ok(user.updated instanceof Date);
});

test('User rejects short or non-string passwords through the existing virtual setter', () => {
    const user = new User({ email: 'student@example.invalid' });
    for (const value of ['short', '', 123456, null]) {
        assert.throws(() => { user.password = value; }, /Password must be at least 6 characters/);
    }
});

test('User retains required email/hash, email format and status validators', async () => {
    await assert.rejects(new User().validate(), error => Boolean(error.errors.email && error.errors.hashed_password));
    await assert.rejects(new User({
        email: 'invalid-email', hashed_password: 'test-placeholder', status: 'unknown'
    }).validate(), error => Boolean(error.errors.email && error.errors.status));
    await new User({ email: 'student@example.invalid', hashed_password: 'test-placeholder' }).validate();
});

test('User save hook updates its custom updated field before mocked insertion', async context => {
    const user = new User({
        email: 'student@example.invalid', hashed_password: 'test-placeholder', updated: new Date(0)
    });
    const insert = context.mock.method(User.collection, 'insertOne', async document => {
        assert.ok(document.updated.getTime() > 0);
        return { acknowledged: true, insertedId: document._id };
    });
    await user.save();
    assert.equal(insert.mock.callCount(), 1);
    assert.ok(user.updated.getTime() > 0);
});

test('Event defaults and serialization preserve identifiers and remove only the version key', () => {
    const event = makeEvent({ title: '  Campus meetup  ', description: '  Details  ', location: '  Campus  ' });
    assert.equal(event.title, 'Campus meetup');
    assert.equal(event.description, 'Details');
    assert.equal(event.location, 'Campus');
    assert.equal(event.status, 'published');
    assert.ok(event.createdBy instanceof mongoose.Types.ObjectId);
    event.__v = 3;
    const json = JSON.parse(JSON.stringify(event));
    assert.equal(json._id, event._id.toString());
    assert.equal(json.id, event._id.toString());
    assert.equal(json.createdBy, event.createdBy.toString());
    assert.equal('__v' in json, false);
});

test('Event retains required fields, length bounds and the current status enum', async () => {
    await assert.rejects(makeEvent({
        title: undefined, description: undefined, date: undefined, createdBy: undefined
    }).validate(), error => ['title', 'description', 'date', 'createdBy'].every(field => error.errors[field]));
    await assert.rejects(makeEvent({
        title: 'a'.repeat(151), description: 'a'.repeat(2001), location: 'a'.repeat(251), status: 'upcoming'
    }).validate(), error => ['title', 'description', 'location', 'status'].every(field => error.errors[field]));
    for (const status of ['published', 'cancelled']) {
        await makeEvent({ status }).validate();
    }
    await assert.rejects(makeEvent({ status: 'deleted' }).validate(), error => Boolean(error.errors.status));
});

test('EventHistory validates direct Event/actor references and required action text', async () => {
    await assert.rejects(new EventHistory().validate(), error => ['eventId', 'userId', 'action'].every(field => error.errors[field]));
    await assert.rejects(new EventHistory({
        eventId: 'invalid-event', userId: 'invalid-user', action: 'Event created'
    }).validate(), error => error.errors.eventId.name === 'CastError' && error.errors.userId.name === 'CastError');
    const history = new EventHistory({
        eventId: new mongoose.Types.ObjectId(), userId: new mongoose.Types.ObjectId(), action: 'Event created'
    });
    await history.validate();
    assert.ok(history.eventId instanceof mongoose.Types.ObjectId);
    assert.ok(history.userId instanceof mongoose.Types.ObjectId);
});

test('Event and EventHistory receive timestamps before mocked insertions', async context => {
    const event = makeEvent();
    const history = new EventHistory({
        eventId: event._id, userId: event.createdBy, action: 'Event created'
    });
    for (const [model, document] of [[Event, event], [EventHistory, history]]) {
        const insert = context.mock.method(model.collection, 'insertOne', async record => {
            assert.ok(record.createdAt instanceof Date);
            assert.ok(record.updatedAt instanceof Date);
            return { acknowledged: true, insertedId: record._id };
        });
        await document.save();
        assert.equal(insert.mock.callCount(), 1);
        assert.ok(document.createdAt instanceof Date);
        assert.ok(document.updatedAt instanceof Date);
    }
});

test('compiled sign-in controller consumes the compiled User model', async context => {
    context.mock.method(console, 'log', () => {});
    const service = require('../dist/modules/auth/auth.service')({ JWT_SECRET: 'model-controller-test-only-secret-32-bytes' });
    const auth = require('../dist/modules/auth/auth.controller')(service);
    const user = new User({ email: 'student@example.invalid' });
    user.password = 'synthetic-password';
    context.mock.method(User, 'findOne', filter => {
        assert.deepEqual(filter, { email: user.email, status: 'active' });
        return {
            select: async projection => {
                assert.equal(projection, '+hashed_password');
                return user;
            }
        };
    });
    let response;
    await auth.signin({ body: { email: user.email, password: 'synthetic-password' } }, {
        locals: { validated: { body: { email: user.email, password: 'synthetic-password' }, params: {}, query: {} } },
        json: body => { response = JSON.parse(JSON.stringify(body)); }
    }, error => { throw error; });
    assert.equal(response.success, true);
    assert.equal(response.user.id, user._id.toString());
    assert.equal('hashed_password' in response.user, false);
    const payload = require('jsonwebtoken').verify(response.token, 'model-controller-test-only-secret-32-bytes');
    assert.equal(payload.id, user._id.toString());
    assert.equal(payload.email, user.email);
});
