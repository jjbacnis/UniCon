/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies owner-only Event commands and cancellation retaining Event identity and audit records.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const Event = require('../dist/modules/events/events.model');
const History = require('../dist/modules/event-history/event-history.model');
const service = require('../dist/modules/events/events.service');

test('Events without a valid owner deny updates before save/audit, including for admins', async context => {
    const save = context.mock.fn(() => { throw new Error('Unexpected save'); });
    let owner;
    context.mock.method(Event, 'findById', async () => ({ createdBy: owner, save }));
    const audit = context.mock.method(History, 'create', () => { throw new Error('Unexpected history'); });
    for (owner of [undefined, null, '', 'invalid-owner']) {
        for (const actor of [
            { id: '000000000000000000000001', admin: false },
            { id: '000000000000000000000001', admin: true },
            { id: owner, admin: true }
        ]) {
            assert.deepEqual(await service.updateEvent('000000000000000000000002', { title: 'Denied' }, actor),
                { kind: 'forbidden' });
        }
    }
    assert.equal(save.mock.callCount(), 0);
    assert.equal(audit.mock.callCount(), 0);
});

test('owner cancellation preserves Event identity/details and appends to existing history', async context => {
    const owner = new mongoose.Types.ObjectId();
    const event = new Event({
        title: 'Synthetic meetup', description: 'Synthetic details',
        location: 'Synthetic campus', date: new Date('2030-01-15T18:00:00Z'),
        lat: 43, lng: -79, createdBy: owner
    });
    const before = event.toObject();
    const firstRecord = new History({ eventId: event._id, userId: owner, action: 'Event created' });
    const records = [firstRecord];
    context.mock.method(Event, 'findById', async id => {
        assert.equal(id, event._id.toString());
        return event;
    });
    const save = context.mock.method(event, 'save', async () => { await event.validate(); return event; });
    const append = context.mock.method(History, 'create', async record => {
        assert.deepEqual(record, { eventId: event._id, userId: owner.toString(), action: 'Event updated' });
        records.push(new History(record));
    });
    context.mock.method(History, 'find', async filter => {
        assert.deepEqual(filter, { eventId: event._id.toString() });
        return records;
    });
    const remove = context.mock.method(Event.collection, 'findOneAndDelete', () => {
        throw new Error('Unexpected physical removal');
    });
    const result = await service.updateEvent(event._id.toString(), { status: 'cancelled' }, { id: owner.toString() });
    assert.equal(result.kind, 'updated');
    assert.equal(result.event, event);
    assert.deepEqual(event.toObject(), { ...before, status: 'cancelled' });
    const history = await service.getEventHistory(event._id.toString());
    assert.equal(history.length, 2);
    assert.equal(history[0], firstRecord);
    assert.equal(history[0].action, 'Event created');
    assert.equal(history[1].eventId.toString(), event._id.toString());
    assert.equal(save.mock.callCount(), 1);
    assert.equal(append.mock.callCount(), 1);
    assert.equal(remove.mock.callCount(), 0);
});
