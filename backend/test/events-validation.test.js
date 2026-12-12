/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Guards Event request schemas, parsed controller inputs and defensive service allowlists.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const Event = require('../dist/modules/events/events.model');
const History = require('../dist/modules/event-history/event-history.model');
const service = require('../dist/modules/events/events.service');
const createController = require('../dist/modules/events/events.controller');
const {
    createEventRequestSchema,
    eventByIdRequestSchema,
    eventListRequestSchema,
    updateEventRequestSchema
} = require('../dist/modules/events/events.validation');

const eventId = '000000000000000000000001';
const eventBody = {
    title: '  Synthetic event  ',
    description: '  Synthetic details  ',
    location: '  Progress Campus  ',
    date: '2030-01-15T18:00:00.000Z',
    lat: 43.7855,
    lng: -79.2272,
    status: 'published'
};
const request = (body, params = {}, query = {}) => ({ body, params, query });

test('Event list and ID reads accept only absent/empty bodies and empty query', () => {
    for (const body of [undefined, {}]) {
        assert.deepEqual(eventListRequestSchema.parse(request(body)), request(body));
        assert.deepEqual(eventByIdRequestSchema.parse(request(body, { id: eventId })), request(body, { id: eventId }));
    }
    for (const body of [null, [], '', 0, false, { title: 'Unexpected' }]) {
        assert.equal(eventListRequestSchema.safeParse(request(body)).success, false);
        assert.equal(eventByIdRequestSchema.safeParse(request(body, { id: eventId })).success, false);
    }
    assert.equal(eventListRequestSchema.safeParse(request(undefined, {}, { page: '1' })).success, false);
    assert.equal(eventByIdRequestSchema.safeParse(request(undefined, { id: eventId }, { expand: 'history' })).success, false);
});

test('Event IDs must be exact hexadecimal ObjectId strings', () => {
    for (const id of [eventId, 'ABCDEFABCDEFABCDEFABCDEF']) {
        assert.equal(eventByIdRequestSchema.safeParse(request(undefined, { id })).success, true);
    }
    for (const id of ['', 'synthetic-event', '0'.repeat(23), '0'.repeat(25), 'g'.repeat(24), 42]) {
        assert.equal(eventByIdRequestSchema.safeParse(request(undefined, { id })).success, false);
    }
});

test('Event creation trims text and accepts the current frontend payload shape', () => {
    const parsed = createEventRequestSchema.parse(request(Object.freeze(eventBody)));
    assert.deepEqual(parsed.body, {
        ...eventBody,
        title: 'Synthetic event',
        description: 'Synthetic details',
        location: 'Progress Campus'
    });
    assert.equal(eventBody.title, '  Synthetic event  ');
});

test('Event creation requires core fields and rejects invalid field values', () => {
    for (const field of ['title', 'description', 'date', 'lat', 'lng']) {
        const body = { ...eventBody };
        delete body[field];
        assert.equal(createEventRequestSchema.safeParse(request(body)).success, false, field);
    }
    const invalidBodies = [
        undefined, null, [], '',
        { ...eventBody, title: '   ' },
        { ...eventBody, description: 'x'.repeat(2001) },
        { ...eventBody, location: 'x'.repeat(251) },
        { ...eventBody, date: '2030-01-15' },
        { ...eventBody, date: '2030-01-15T18:00:00' },
        { ...eventBody, lat: '43.7' },
        { ...eventBody, lat: 90.1 },
        { ...eventBody, lng: -180.1 },
        { ...eventBody, status: 'draft' }
    ];
    for (const body of invalidBodies) {
        assert.equal(createEventRequestSchema.safeParse(request(body)).success, false);
    }
});

test('Event coordinates accept boundaries and timestamps accept explicit offsets', () => {
    for (const [lat, lng] of [[-90, -180], [90, 180]]) {
        assert.equal(createEventRequestSchema.safeParse(request({ ...eventBody, lat, lng })).success, true);
    }
    assert.equal(createEventRequestSchema.safeParse(request({
        ...eventBody, date: '2030-01-15T13:00:00-05:00'
    })).success, true);
});

test('Event updates are partial, permit an empty operation and share field rules', () => {
    assert.deepEqual(updateEventRequestSchema.parse(request({}, { id: eventId })).body, {});
    for (const field of Object.keys(eventBody)) {
        const parsed = updateEventRequestSchema.parse(request({ [field]: eventBody[field] }, { id: eventId }));
        assert.equal(Object.keys(parsed.body).length, 1);
    }
    assert.equal(updateEventRequestSchema.safeParse(request({ title: '' }, { id: eventId })).success, false);
    assert.equal(updateEventRequestSchema.safeParse(request({ status: 'deleted' }, { id: eventId })).success, false);
    assert.equal(createEventRequestSchema.safeParse(request({ ...eventBody, status: 'deleted' })).success, false);
    for (const status of ['published', 'cancelled']) {
        assert.equal(createEventRequestSchema.parse(request({ ...eventBody, status })).body.status, status);
        assert.equal(updateEventRequestSchema.parse(request({ status }, { id: eventId })).body.status, status);
    }
});

test('Event write allowlists reject ownership, identifiers and unknown fields', () => {
    for (const schema of [createEventRequestSchema, updateEventRequestSchema]) {
        const base = schema === createEventRequestSchema ? eventBody : {};
        for (const field of ['_id', 'id', 'createdBy', 'createdAt', 'updatedAt', '__v', 'unexpected']) {
            assert.equal(schema.safeParse(request({ ...base, [field]: 'synthetic-value' },
                schema === updateEventRequestSchema ? { id: eventId } : {})).success, false);
        }
    }
});

test('Event controllers consume parsed locals and never raw body/params', async () => {
    const parsed = createEventRequestSchema.parse(request(eventBody));
    let calls = 0;
    const controller = createController({ createEvent: async (body, actor) => {
        assert.equal(body, parsed.body);
        assert.deepEqual(actor, { id: 'synthetic-user' });
        calls += 1;
        return { _id: eventId, ...parsed.body, date: new Date(parsed.body.date) };
    } });
    const req = { actor: { id: 'synthetic-user' } };
    for (const field of ['body', 'params']) {
        Object.defineProperty(req, field, { get() { throw new Error(`Raw ${field} must not be read`); } });
    }
    await controller.createEvent(req, {
        locals: { validated: parsed }, status() { return this; }, json() { return this; }
    }, error => { throw error; });
    assert.equal(calls, 1);
});

test('missing Event validation is an internal wiring error before service work', async () => {
    let calls = 0;
    const controller = createController({ getEvents: async () => { calls += 1; } });
    const errors = [];
    await controller.getEvents({}, {
        locals: {}, json() { throw new Error('Unexpected response'); }
    }, error => errors.push(error));
    assert.equal(errors[0].errorCode, 'INTERNAL_ERROR');
    assert.equal(calls, 0);
});

test('Event service allowlist ignores untrusted fields outside HTTP routing', async context => {
    const event = new Event({ ...eventBody, date: new Date(eventBody.date), createdBy: eventId });
    context.mock.method(Event, 'findById', async () => event);
    context.mock.method(event, 'save', async () => event);
    context.mock.method(History, 'create', async () => {});
    const result = await service.updateEvent(eventId, {
        title: 'Changed', createdBy: 'ffffffffffffffffffffffff', unexpected: true
    }, { id: eventId });
    assert.equal(result.kind, 'updated');
    assert.equal(result.event.title, 'Changed');
    assert.equal(result.event.createdBy.toString(), eventId);
    assert.equal(result.event.unexpected, undefined);
});
