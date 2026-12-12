/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Guards legacy User request schemas and parsed update-controller boundaries.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const {
    bodylessUserRequestSchema,
    updateProfileRequestSchema
} = require('../dist/modules/users/users.validation');
const createController = require('../dist/modules/users/users.controller');

const request = (body, params = {}, query = {}) => ({ body, params, query });

test('bodyless User requests accept an absent or empty body with empty params/query', () => {
    assert.deepEqual(bodylessUserRequestSchema.parse(request(undefined)), request(undefined));
    assert.deepEqual(bodylessUserRequestSchema.parse(request({})), request({}));
});

test('bodyless User requests reject nonempty or malformed request sources', () => {
    for (const body of [null, [], '', 0, false, { firstName: 'Synthetic' }]) {
        assert.equal(bodylessUserRequestSchema.safeParse(request(body)).success, false);
    }
    assert.equal(bodylessUserRequestSchema.safeParse(request(undefined, { id: 'synthetic-user' })).success, false);
    assert.equal(bodylessUserRequestSchema.safeParse(request(undefined, {}, { page: '1' })).success, false);
});

test('profile updates normalize email while preserving names and exact password contents', () => {
    const password = '  new-password  ';
    const parsed = updateProfileRequestSchema.parse(request({
        firstName: ' Synthetic ', lastName: '', email: ' STUDENT@EXAMPLE.INVALID ', password
    }));
    assert.deepEqual(parsed.body, {
        firstName: ' Synthetic ', lastName: '', email: 'student@example.invalid', password
    });
    assert.deepEqual(Buffer.from(parsed.body.password), Buffer.from(password));
});

test('profile updates remain partial and permit the legacy empty operation', () => {
    assert.deepEqual(updateProfileRequestSchema.parse(request({})).body, {});
    for (const field of ['firstName', 'lastName', 'email', 'password']) {
        const value = field === 'email' ? 'student@example.invalid'
            : field === 'password' ? 'synthetic-password' : 'Synthetic';
        assert.deepEqual(updateProfileRequestSchema.parse(request({ [field]: value })).body, { [field]: value });
    }
});

test('profile updates reject malformed field types, email and short passwords', () => {
    const invalidBodies = [
        undefined, null, [], '',
        { firstName: null }, { lastName: 42 }, { email: 'not-an-email' },
        { email: { $ne: '' } }, { password: 'short' }, { password: 123456 }
    ];
    for (const body of invalidBodies) {
        assert.equal(updateProfileRequestSchema.safeParse(request(body)).success, false);
    }
});

test('profile update allowlist rejects identifiers, account state and unknown fields', () => {
    for (const field of [
        '_id', 'id', 'admin', 'status', 'qrToken', 'hashed_password',
        'created', 'updated', 'unexpected'
    ]) {
        assert.equal(updateProfileRequestSchema.safeParse(request({ [field]: 'synthetic-value' })).success, false);
    }
    assert.equal(updateProfileRequestSchema.safeParse(request({}, { id: 'synthetic-user' })).success, false);
    assert.equal(updateProfileRequestSchema.safeParse(request({}, {}, { redirect: '/profile' })).success, false);
});

test('update controller consumes only parsed locals and preserves actor ownership', async () => {
    const parsed = updateProfileRequestSchema.parse(request({ firstName: 'Changed' }));
    let calls = 0;
    const controller = createController({ updateMe: async (actorId, body) => {
        assert.equal(actorId, 'synthetic-user');
        assert.equal(body, parsed.body);
        calls += 1;
        return { _id: actorId, email: 'student@example.invalid' };
    } });
    const req = { actor: { id: 'synthetic-user' } };
    Object.defineProperty(req, 'body', { get() { throw new Error('Raw body must not be read'); } });
    let response;
    await controller.updateMe(req, {
        locals: { validated: parsed },
        json(value) { response = value; }
    }, error => { throw error; });
    assert.equal(calls, 1);
    assert.equal(response.data.id, 'synthetic-user');
});

test('missing update validation is an internal wiring error before service work', async () => {
    let calls = 0;
    const controller = createController({ updateMe: async () => { calls += 1; } });
    const errors = [];
    await controller.updateMe({ actor: { id: 'synthetic-user' }, body: { firstName: 'Raw' } }, {
        locals: {}, json() { throw new Error('Unexpected response'); }
    }, error => errors.push(error));
    assert.equal(errors.length, 1);
    assert.equal(errors[0].errorCode, 'INTERNAL_ERROR');
    assert.equal(calls, 0);
});
