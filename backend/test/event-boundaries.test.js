/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks Event HTTP/service/audit boundaries with synthetic fixtures and mocked persistence.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const Event = require('../dist/modules/events/events.model');
const History = require('../dist/modules/event-history/event-history.model');
const service = require('../dist/modules/events/events.service');
const historyService = require('../dist/modules/event-history/event-history.service');
const createController = require('../dist/modules/events/events.controller');

for (const operation of ['getEvents', 'getEventById', 'createEvent', 'updateEvent', 'deleteEvent', 'getEventHistory']) {
    test(`HTTP ${operation} delegates input and preserves its successful response`, async context => {
        const log = context.mock.method(console, 'log', () => {});
        const eventId = 'synthetic-event';
        const actor = { id: 'synthetic-actor', admin: true };
        const input = { title: 'Changed', createdBy: 'untrusted-body-owner' };
        const event = { _id: eventId, title: 'Synthetic event' };
        const history = [{ action: 'Event created' }];
        const scenarios = {
            getEvents: { args: [], value: [event], body: { success: true, events: [event] } },
            getEventById: { args: [eventId], value: event, body: { success: true, event } },
            createEvent: { args: [input, actor], value: event, body: { success: true, event } },
            updateEvent: { args: [eventId, input, actor], value: { kind: 'updated', event }, body: { success: true, event } },
            deleteEvent: { args: [eventId, actor], value: event, body: { success: true, message: 'Event deleted successfully' } },
            getEventHistory: { args: [eventId], value: history, body: { success: true, history } }
        };
        const scenario = scenarios[operation];
        const controller = createController({ [operation]: async (...args) => {
            assert.deepEqual(args, scenario.args);
            return scenario.value;
        } });
        let body;
        let status = 200;
        const validated = operation === 'getEvents'
            ? { body: undefined, params: {}, query: {} }
            : operation === 'createEvent'
                ? { body: input, params: {}, query: {} }
                : { body: operation === 'updateEvent' ? input : undefined, params: { id: eventId }, query: {} };
        await controller[operation]({ params: { id: eventId }, body: input, actor: actor }, {
            locals: { validated },
            status(code) { status = code; return this; },
            json(value) { body = value; return this; }
        }, error => { throw error; });
        assert.equal(status, operation === 'createEvent' ? 201 : 200);
        assert.deepEqual(body, scenario.body);
        assert.equal(log.mock.callCount(), 0);
    });
}

test('HTTP maps missing/forbidden mutation outcomes without forwarding an error', async () => {
    for (const [operation, value, status, message] of [
        ['updateEvent', { kind: 'not-found' }, 404, 'Event not found'],
        ['updateEvent', { kind: 'forbidden' }, 403, 'Not authorized'],
        ['deleteEvent', null, 404, 'Event not found']
    ]) {
        const controller = createController({ [operation]: async () => value });
        let actualStatus = 200;
        let body;
        await controller[operation]({ actor: { id: 'synthetic-user', admin: false }, params: { id: 'synthetic-event' }, body: {} }, {
            locals: { validated: { body: {}, params: { id: 'synthetic-event' }, query: {} } },
            status(code) { actualStatus = code; return this; },
            json(value) { body = value; return this; }
        }, () => { throw new Error('Unexpected error forwarding'); });
        assert.equal(actualStatus, status);
        assert.deepEqual(body, { success: false, message });
    }
});

test('all Event HTTP handlers forward the same service failure once without a response', async () => {
    for (const operation of ['getEvents', 'getEventById', 'createEvent', 'updateEvent', 'deleteEvent', 'getEventHistory']) {
        const failure = new Error('Synthetic Event operation failure');
        const controller = createController({ [operation]: async () => { throw failure; } });
        const errors = [];
        const validated = operation === 'getEvents'
            ? { body: undefined, params: {}, query: {} }
            : operation === 'createEvent'
                ? { body: {}, params: {}, query: {} }
                : { body: {}, params: { id: 'synthetic-event' }, query: {} };
        await controller[operation]({ actor: { id: 'synthetic-user', admin: false }, params: { id: 'synthetic-event' }, body: {} }, {
            locals: { validated },
            status() { throw new Error('Unexpected response'); },
            json() { throw new Error('Unexpected response'); }
        }, error => { errors.push(error); });
        assert.deepEqual(errors, [failure]);
    }
});

test('Event service retains owner/admin decisions before save and audit', async context => {
    const owner = new mongoose.Types.ObjectId();
    const event = new Event({ title: 'Synthetic event', createdBy: owner });
    context.mock.method(Event, 'findById', async () => event);
    const save = context.mock.method(event, 'save', async () => event);
    const audit = context.mock.method(historyService, 'appendHistory', async () => {});
    assert.deepEqual(await service.updateEvent('synthetic-event', {}, { id: 'foreign-actor', admin: false }), { kind: 'forbidden' });
    assert.equal(save.mock.callCount(), 0);
    assert.equal(audit.mock.callCount(), 0);
    for (const actor of [{ id: owner.toString() }, { id: 'foreign-actor', admin: true }]) {
        const result = await service.updateEvent('synthetic-event', {}, actor);
        assert.equal(result.kind, 'updated');
        assert.equal(result.event, event);
    }
    assert.equal(save.mock.callCount(), 2);
    assert.equal(audit.mock.callCount(), 2);
});

test('missing mutations retain lookup-before-actor handling and do not append history', async context => {
    context.mock.method(Event, 'findById', async () => null);
    context.mock.method(Event, 'findByIdAndDelete', async () => null);
    const audit = context.mock.method(historyService, 'appendHistory', async () => {
        throw new Error('Unexpected history');
    });
    assert.deepEqual(await service.updateEvent('missing-event', {}, undefined), { kind: 'not-found' });
    assert.equal(await service.deleteEvent('missing-event', undefined), null);
    assert.equal(audit.mock.callCount(), 0);
});

test('audit writer maps only explicit Event/actor/action data to the legacy record', async context => {
    const input = { eventId: 'synthetic-event', actorId: 'synthetic-actor', action: 'Event updated', userId: 'untrusted-actor' };
    const create = context.mock.method(History, 'create', async data => {
        assert.deepEqual(data, { eventId: input.eventId, userId: input.actorId, action: input.action });
    });
    await historyService.appendHistory(input);
    assert.equal(create.mock.callCount(), 1);
});

test('audit service keeps query scope and propagates read/write failures unchanged', async context => {
    const failure = new Error('Synthetic audit failure');
    context.mock.method(History, 'create', async () => { throw failure; });
    context.mock.method(History, 'find', async filter => {
        assert.deepEqual(filter, { eventId: 'synthetic-event' });
        throw failure;
    });
    await assert.rejects(historyService.appendHistory({
        eventId: 'synthetic-event', actorId: 'synthetic-actor', action: 'Event updated'
    }), error => error === failure);
    await assert.rejects(historyService.getEventHistory('synthetic-event'), error => error === failure);
});
