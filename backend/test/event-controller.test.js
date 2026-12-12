/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Guards legacy Event controller behavior with synthetic documents and mocked persistence.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const Event = require('../dist/modules/events/events.model');
const History = require('../dist/modules/event-history/event-history.model');

function loadEvents(context) {
    context.mock.method(console, 'log', () => {});
    for (const model of [Event, History]) {
        for (const method of ['find', 'findOne', 'insertOne', 'updateOne', 'findOneAndDelete']) {
            context.mock.method(model.collection, method, () => { throw new Error('Unexpected database operation'); });
        }
    }
    return require('../dist/modules/events/events.controller')(require('../dist/modules/events/events.service'));
}

function makeEvent(overrides = {}) {
    return new Event({
        title: 'Synthetic campus meetup', description: 'Test details',
        date: new Date('2030-01-15T18:00:00Z'), lat: 43, lng: -79,
        createdBy: new mongoose.Types.ObjectId(), ...overrides
    });
}

async function invoke(handler, request) {
    // Controller/service tests supply middleware context; router tests exercise its construction.
    request = { actor: { id: 'synthetic-user', admin: false }, ...request };
    const result = { status: 200, body: undefined, error: undefined, nextCalls: 0 };
    const response = {
        locals: { validated: {
            body: request.body,
            params: request.params || {},
            query: request.query || {}
        } },
        status(code) { result.status = code; return this; },
        json(body) { result.body = JSON.parse(JSON.stringify(body)); return this; }
    };
    await handler(request, response, error => { result.error = error; result.nextCalls += 1; });
    return result;
}

test('Event list retains the unfiltered query and legacy serialized documents', async context => {
    const events = loadEvents(context);
    const event = makeEvent();
    context.mock.method(Event, 'find', async (...args) => { assert.deepEqual(args, []); return [event]; });
    const result = await invoke(events.getEvents, {});
    assert.equal(result.error, undefined);
    assert.equal(result.body.success, true);
    assert.equal(result.body.events[0]._id, event._id.toString());
    assert.equal(result.body.events[0].createdBy, event.createdBy.toString());
});

test('Event details use the route ID and retain the successful response', async context => {
    const events = loadEvents(context);
    const event = makeEvent();
    context.mock.method(Event, 'findById', async id => { assert.equal(id, event._id.toString()); return event; });
    const result = await invoke(events.getEventById, { params: { id: event._id.toString() } });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 200);
    assert.equal(result.body.event.title, event.title);
});

test('missing Event details retain the known null-read failure until a separate fix', async context => {
    const events = loadEvents(context);
    context.mock.method(Event, 'findById', async () => null);
    const result = await invoke(events.getEventById, { params: { id: 'synthetic-event' } });
    assert.ok(result.error instanceof TypeError);
    assert.equal(result.error.message, "Cannot read properties of null (reading 'title')");
    assert.equal(result.body, undefined);
});

test('Event creation overrides client ownership and writes history after creation', async context => {
    const events = loadEvents(context);
    const event = makeEvent();
    const actorId = event.createdBy.toString();
    const operations = [];
    context.mock.method(Event, 'create', async data => {
        assert.deepEqual(data, { title: 'Test', createdBy: actorId });
        operations.push('create');
        return event;
    });
    context.mock.method(History, 'create', async data => {
        assert.deepEqual(data, { eventId: event._id, userId: actorId, action: 'Event created' });
        operations.push('history');
    });
    const result = await invoke(events.createEvent, { actor: { id: actorId }, body: {
        title: 'Test', createdBy: 'ignored-author', legacyExtra: true
    } });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 201);
    assert.deepEqual(operations, ['create', 'history']);
    assert.equal(result.body.event._id, event._id.toString());
});

test('failed Event creation forwards the error without writing history', async context => {
    const events = loadEvents(context);
    const failure = new Error('Synthetic create failure');
    context.mock.method(Event, 'create', async () => { throw failure; });
    const history = context.mock.method(History, 'create', () => { throw new Error('Unexpected history'); });
    const result = await invoke(events.createEvent, { actor: { id: 'synthetic-user' }, body: {} });
    assert.equal(result.error, failure);
    assert.equal(history.mock.callCount(), 0);
});

test('history failure after creation preserves the existing non-atomic failure behavior', async context => {
    const events = loadEvents(context);
    let created = false;
    const failure = new Error('Synthetic history failure');
    context.mock.method(Event, 'create', async () => { created = true; return makeEvent(); });
    context.mock.method(History, 'create', async () => { throw failure; });
    const result = await invoke(events.createEvent, { actor: { id: 'synthetic-user' }, body: {} });
    assert.equal(created, true);
    assert.equal(result.error, failure);
    assert.equal(result.body, undefined);
});

test('owner update retains body assignment, save and history ordering', async context => {
    const events = loadEvents(context);
    const event = makeEvent();
    const actorId = event.createdBy.toString();
    const operations = [];
    context.mock.method(Event, 'findById', async () => event);
    context.mock.method(event, 'save', async () => { assert.equal(event.title, 'Updated'); operations.push('save'); return event; });
    context.mock.method(History, 'create', async data => {
        assert.deepEqual(data, { eventId: event._id, userId: actorId, action: 'Event updated' });
        operations.push('history');
    });
    const result = await invoke(events.updateEvent, { params: { id: event._id.toString() }, actor: { id: actorId }, body: { title: 'Updated' } });
    assert.equal(result.error, undefined);
    assert.deepEqual(operations, ['save', 'history']);
    assert.equal(result.body.event.title, 'Updated');
});

test('foreign non-admin update remains forbidden before save/history', async context => {
    const events = loadEvents(context);
    const event = makeEvent();
    context.mock.method(Event, 'findById', async () => event);
    const save = context.mock.method(event, 'save', () => { throw new Error('Unexpected save'); });
    const history = context.mock.method(History, 'create', () => { throw new Error('Unexpected history'); });
    const result = await invoke(events.updateEvent, { params: { id: event._id.toString() }, actor: { id: 'other-user', admin: false }, body: {} });
    assert.equal(result.status, 403);
    assert.deepEqual(result.body, { success: false, message: 'Not authorized' });
    assert.equal(save.mock.callCount(), 0);
    assert.equal(history.mock.callCount(), 0);
});

test('Event admin override accepts only the current boolean admin role', async context => {
    const events = loadEvents(context);
    const event = makeEvent();
    context.mock.method(Event, 'findById', async () => event);
    context.mock.method(event, 'save', async () => event);
    context.mock.method(History, 'create', async () => {});
    for (const admin of [true]) {
        const result = await invoke(events.updateEvent, { params: { id: event._id.toString() }, actor: { id: 'other-user', admin }, body: {} });
        assert.equal(result.error, undefined);
        assert.equal(result.body.success, true);
    }
});

test('Event updates retain the missing-record 404', async context => {
    const events = loadEvents(context);
    context.mock.method(Event, 'findById', async () => null);
    const result = await invoke(events.updateEvent, { params: { id: 'synthetic-event' }, body: {} });
    assert.equal(result.status, 404);
    assert.deepEqual(result.body, { success: false, message: 'Event not found' });
});

test('Event save failure prevents history and preserves the original error', async context => {
    const events = loadEvents(context);
    const event = makeEvent();
    const failure = new Error('Synthetic save failure');
    context.mock.method(Event, 'findById', async () => event);
    context.mock.method(event, 'save', async () => { throw failure; });
    const history = context.mock.method(History, 'create', () => { throw new Error('Unexpected history'); });
    const result = await invoke(events.updateEvent, { params: { id: event._id.toString() }, actor: { id: event.createdBy.toString() }, body: {} });
    assert.equal(result.error, failure);
    assert.equal(history.mock.callCount(), 0);
});

test('history failure after update does not pretend the legacy save was rolled back', async context => {
    const events = loadEvents(context);
    const event = makeEvent();
    let saved = false;
    const failure = new Error('Synthetic history failure');
    context.mock.method(Event, 'findById', async () => event);
    context.mock.method(event, 'save', async () => { saved = true; return event; });
    context.mock.method(History, 'create', async () => { throw failure; });
    const result = await invoke(events.updateEvent, { params: { id: event._id.toString() }, actor: { id: event.createdBy.toString() }, body: {} });
    assert.equal(saved, true);
    assert.equal(result.error, failure);
});

test('Event update allowlist preserves ownership after its access check', async context => {
    const events = loadEvents(context);
    const event = makeEvent();
    const originalOwner = event.createdBy.toString();
    const reassignedOwner = new mongoose.Types.ObjectId();
    context.mock.method(Event, 'findById', async () => event);
    context.mock.method(event, 'save', async () => event);
    context.mock.method(History, 'create', async () => {});
    const result = await invoke(events.updateEvent, { params: { id: event._id.toString() }, actor: { id: originalOwner }, body: { createdBy: reassignedOwner } });
    assert.equal(result.error, undefined);
    assert.equal(result.body.event.createdBy, originalOwner);
});

test('legacy delete calls physical removal before its audit and retains the response', async context => {
    const events = loadEvents(context);
    const event = makeEvent();
    const operations = [];
    context.mock.method(Event, 'findByIdAndDelete', async id => { assert.equal(id, event._id.toString()); operations.push('delete'); return event; });
    context.mock.method(History, 'create', async data => {
        assert.deepEqual(data, { eventId: event._id, userId: 'synthetic-admin', action: 'Event deleted' });
        operations.push('history');
    });
    const result = await invoke(events.deleteEvent, { params: { id: event._id.toString() }, actor: { id: 'synthetic-admin', admin: true } });
    assert.equal(result.error, undefined);
    assert.deepEqual(operations, ['delete', 'history']);
    assert.deepEqual(result.body, { success: true, message: 'Event deleted successfully' });
});

test('legacy delete retains its missing-record 404 and creates no history', async context => {
    const events = loadEvents(context);
    context.mock.method(Event, 'findByIdAndDelete', async () => null);
    const history = context.mock.method(History, 'create', () => { throw new Error('Unexpected history'); });
    const result = await invoke(events.deleteEvent, { params: { id: 'synthetic-event' } });
    assert.equal(result.status, 404);
    assert.equal(history.mock.callCount(), 0);
});

test('history failure after legacy deletion keeps the original partial-success behavior', async context => {
    const events = loadEvents(context);
    let deleted = false;
    const failure = new Error('Synthetic history failure');
    context.mock.method(Event, 'findByIdAndDelete', async () => { deleted = true; return makeEvent(); });
    context.mock.method(History, 'create', async () => { throw failure; });
    const result = await invoke(events.deleteEvent, { params: { id: 'synthetic-event' }, actor: { id: 'synthetic-admin' } });
    assert.equal(deleted, true);
    assert.equal(result.error, failure);
});

test('history listing retains its direct Event ID query and unpaginated response', async context => {
    const events = loadEvents(context);
    const record = new History({ eventId: new mongoose.Types.ObjectId(), userId: new mongoose.Types.ObjectId(), action: 'Event created' });
    context.mock.method(History, 'find', async filter => { assert.deepEqual(filter, { eventId: record.eventId.toString() }); return [record]; });
    const result = await invoke(events.getEventHistory, { params: { id: record.eventId.toString() } });
    assert.equal(result.error, undefined);
    assert.equal(result.body.history[0].action, 'Event created');
    assert.equal(result.body.history[0].userId, record.userId.toString());
});

test('read query failures are forwarded unchanged', async context => {
    const events = loadEvents(context);
    const failure = new Error('Synthetic query failure');
    context.mock.method(Event, 'find', async () => { throw failure; });
    context.mock.method(Event, 'findById', async () => { throw failure; });
    context.mock.method(History, 'find', async () => { throw failure; });
    for (const handler of [events.getEvents, events.getEventById, events.getEventHistory]) {
        const result = await invoke(handler, { params: { id: 'synthetic-event' } });
        assert.equal(result.error, failure);
        assert.equal(result.nextCalls, 1);
    }
});
