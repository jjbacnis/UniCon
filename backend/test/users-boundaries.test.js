/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks account HTTP/service boundaries with synthetic identities and mocked persistence.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const User = require('../dist/modules/users/users.model');
const service = require('../dist/modules/users/users.service');
const createController = require('../dist/modules/users/users.controller');

for (const [operation, message] of [
    ['usersList', 'Users List Retrieved Successfully'],
    ['me', undefined],
    ['updateMe', 'User updated successfully'],
    ['softDeleteMe', 'User deleted successfully']
]) {
    test(`HTTP ${operation} delegates account input and retains its response`, async () => {
        const actorId = 'synthetic-token-actor';
        const body = { firstName: 'Changed', id: 'untrusted-body-actor' };
        const data = operation === 'usersList' ? [] : { _id: actorId, email: 'student@example.invalid' };
        const controller = createController({ [operation]: async (...args) => {
            const expectedArgs = operation === 'usersList' ? []
                : operation === 'updateMe' ? [actorId, body] : [actorId];
            assert.deepEqual(args, expectedArgs);
            return data;
        } });
        let response;
        await controller[operation]({
            actor: { id: actorId }, params: { id: 'untrusted-route-actor' }, body
        }, {
            locals: { validated: { body, params: {}, query: {} } },
            json(value) { response = value; }
        }, error => { throw error; });
        const expected = { success: true, data: operation === 'usersList' ? []
            : { id: actorId, email: 'student@example.invalid', fullName: '' } };
        if (message !== undefined) expected.message = message;
        assert.deepEqual(response, expected);
        assert.notEqual(response.data, data);
    });
}

test('HTTP account handlers forward failures once without logging raw errors', async context => {
    const log = context.mock.method(console, 'log', () => {});
    for (const operation of ['usersList', 'me', 'updateMe', 'softDeleteMe']) {
        const failure = new Error('Synthetic account failure');
        const controller = createController({ [operation]: async () => { throw failure; } });
        const forwarded = [];
        await controller[operation]({ actor: { id: 'synthetic-actor' }, body: {} }, {
            locals: { validated: { body: {}, params: {}, query: {} } },
            json() { throw new Error('Unexpected response'); }
        }, error => { forwarded.push(error); });
        assert.deepEqual(forwarded, [failure]);
        assert.equal(failure.status, undefined);
    }
    assert.equal(log.mock.callCount(), 0);
});

test('service preserves the legacy password write when a later profile update fails', async context => {
    const user = new User({ email: 'student@example.invalid', hashed_password: 'synthetic-placeholder' });
    const actorId = user._id.toString();
    const failure = new Error('Synthetic profile update failure');
    let passwordSaved = false;
    context.mock.method(User, 'findById', async id => {
        assert.equal(id, actorId);
        return user;
    });
    context.mock.method(user, 'save', async () => {
        passwordSaved = true;
        assert.equal(user.authenticate('new-synthetic-password'), true);
        return user;
    });
    context.mock.method(User, 'findByIdAndUpdate', async (id, update) => {
        assert.equal(passwordSaved, true);
        assert.equal(id, actorId);
        assert.deepEqual(update, { $set: { firstName: 'Changed' } });
        throw failure;
    });
    await assert.rejects(service.updateMe(actorId, {
        firstName: 'Changed', password: 'new-synthetic-password', admin: true
    }), error => error === failure);
    assert.equal(passwordSaved, true);
    assert.equal(user.admin, false);
});

test('service soft deletion changes status for the supplied actor without physical removal', async context => {
    const user = new User({ email: 'student@example.invalid', status: 'deleted' });
    const actorId = user._id.toString();
    context.mock.method(User, 'findByIdAndUpdate', async (id, update) => {
        assert.equal(id, actorId);
        assert.equal(update.$set.status, 'deleted');
        assert.ok(update.$set.updated instanceof Date);
        assert.deepEqual(Object.keys(update.$set).sort(), ['status', 'updated']);
        return user;
    });
    const remove = context.mock.method(User.collection, 'deleteOne', () => {
        throw new Error('Unexpected physical deletion');
    });
    assert.equal(await service.softDeleteMe(actorId), user);
    assert.equal(remove.mock.callCount(), 0);
});
