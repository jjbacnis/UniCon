/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Guards User controller behavior with synthetic documents and mocked database operations.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const bcrypt = require('bcryptjs');
const User = require('../dist/modules/users/users.model');

function loadUsers(context) {
    context.mock.method(console, 'log', () => {});
    for (const method of ['find', 'findOne', 'findOneAndUpdate', 'insertOne', 'updateOne', 'deleteOne']) {
        context.mock.method(User.collection, method, () => { throw new Error('Unexpected database operation'); });
    }
    return require('../dist/modules/users/users.controller')(require('../dist/modules/users/users.service'));
}

function makeUser(overrides = {}) {
    return new User({ email: 'student@example.invalid', hashed_password: 'test-placeholder', ...overrides });
}

async function invoke(handler, request) {
    const result = { body: undefined, error: undefined, nextCalls: 0 };
    const validated = { body: request.body, params: request.params || {}, query: request.query || {} };
    await handler(request, {
        locals: { validated },
        json: body => { result.body = JSON.parse(JSON.stringify(body)); }
    }, error => {
        result.error = error;
        result.nextCalls += 1;
    });
    return result;
}

test('user listing retains the unfiltered query, message and serialized data array', async context => {
    const users = loadUsers(context);
    const user = makeUser();
    context.mock.method(User, 'find', async filter => {
        assert.deepEqual(filter, {});
        return [user];
    });
    const result = await invoke(users.usersList, {});
    assert.equal(result.error, undefined);
    assert.equal(result.body.message, 'Users List Retrieved Successfully');
    assert.equal(result.body.success, true);
    assert.equal(result.body.data[0].id, user._id.toString());
    assert.equal('hashed_password' in result.body.data[0], false);
});

test('user listing retains an empty data array', async context => {
    const users = loadUsers(context);
    context.mock.method(User, 'find', async () => []);
    assert.deepEqual((await invoke(users.usersList, {})).body.data, []);
});

test('self-profile uses the context ID and preserves response serialization', async context => {
    const users = loadUsers(context);
    const user = makeUser();
    context.mock.method(User, 'findById', async id => {
        assert.equal(id, user._id.toString());
        return user;
    });
    const result = await invoke(users.me, { auth: { id: user._id.toString() }, params: { id: 'ignored-user' } });
    assert.equal(result.error, undefined);
    assert.equal(result.body.success, true);
    assert.equal(result.body.data.id, user._id.toString());
    assert.equal('hashed_password' in result.body.data, false);
    assert.equal('message' in result.body, false);
});

for (const scenario of ['missing', 'deleted']) {
    test(`self-profile keeps its 404 for a ${scenario} user`, async context => {
        const users = loadUsers(context);
        context.mock.method(User, 'findById', async () => scenario === 'missing' ? null : makeUser({ status: 'deleted' }));
        const result = await invoke(users.me, { auth: { id: 'synthetic-user' } });
        assert.equal(result.error.status, 404);
        assert.equal(result.error.message, 'User not found');
        assert.equal(result.body, undefined);
    });
}

test('self-profile retains existing suspended-account behavior until authorization hardening', async context => {
    const users = loadUsers(context);
    context.mock.method(User, 'findById', async () => makeUser({ status: 'suspended' }));
    const result = await invoke(users.me, { auth: { id: 'synthetic-user' } });
    assert.equal(result.error, undefined);
    assert.equal(result.body.data.status, 'suspended');
});

test('profile update only forwards allowed fields and keeps query options and context ownership', async context => {
    const users = loadUsers(context);
    context.mock.method(User, 'findByIdAndUpdate', async (id, update, options) => {
        assert.equal(id, 'synthetic-user');
        assert.deepEqual(update, { $set: { firstName: 'Test', lastName: 'Student', email: 'changed@example.invalid' } });
        assert.deepEqual(options, { new: true, runValidators: true });
        return makeUser(update.$set);
    });
    const result = await invoke(users.updateMe, { auth: { id: 'synthetic-user' }, body: {
        firstName: 'Test', lastName: 'Student', email: 'changed@example.invalid',
        id: 'ignored-user', admin: true, status: 'deleted', qrToken: 'ignored', hashed_password: 'ignored'
    } });
    assert.equal(result.error, undefined);
    assert.equal(result.body.message, 'User updated successfully');
    assert.equal(result.body.data.email, 'changed@example.invalid');
    assert.equal(result.body.data.admin, false);
});

test('empty profile updates and falsy passwords keep the existing empty-set operation', async context => {
    const users = loadUsers(context);
    const lookup = context.mock.method(User, 'findById', () => { throw new Error('Unexpected password lookup'); });
    context.mock.method(User, 'findByIdAndUpdate', async (id, update) => {
        assert.deepEqual(update, { $set: {} });
        return makeUser();
    });
    for (const password of [undefined, '', null, false, 0]) {
        const result = await invoke(users.updateMe, { auth: { id: 'synthetic-user' }, body: { firstName: undefined, password } });
        assert.equal(result.error, undefined);
    }
    assert.equal(lookup.mock.callCount(), 0);
});

test('profile update leaves explicit null values for the existing Mongoose validators', async context => {
    const users = loadUsers(context);
    context.mock.method(User, 'findByIdAndUpdate', async (id, update) => {
        assert.deepEqual(update, { $set: { firstName: null } });
        return makeUser();
    });
    assert.equal((await invoke(users.updateMe, { auth: { id: 'synthetic-user' }, body: { firstName: null } })).error, undefined);
});

test('password update saves the hashed password before the separate profile update', async context => {
    const users = loadUsers(context);
    const user = makeUser();
    const operations = [];
    context.mock.method(User, 'findById', async id => {
        assert.equal(id, user._id.toString());
        operations.push('lookup');
        return user;
    });
    context.mock.method(User.prototype, 'save', async function () {
        operations.push('save');
        assert.equal(bcrypt.getRounds(this.hashed_password), 12);
        assert.equal(this.authenticate('new-synthetic-password'), true);
        return this;
    });
    context.mock.method(User, 'findByIdAndUpdate', async (id, update, options) => {
        operations.push('update');
        assert.equal(id, user._id.toString());
        assert.deepEqual(update, { $set: { firstName: 'Updated' } });
        assert.deepEqual(options, { new: true, runValidators: true });
        return user;
    });
    const result = await invoke(users.updateMe, { auth: { id: user._id.toString() }, body: {
        password: 'new-synthetic-password', firstName: 'Updated'
    } });
    assert.equal(result.error, undefined);
    assert.deepEqual(operations, ['lookup', 'save', 'update']);
    assert.equal('hashed_password' in result.body.data, false);
});

test('password update stops with 404 before profile update when the user is absent', async context => {
    const users = loadUsers(context);
    context.mock.method(User, 'findById', async () => null);
    const update = context.mock.method(User, 'findByIdAndUpdate', () => { throw new Error('Unexpected profile update'); });
    const result = await invoke(users.updateMe, { auth: { id: 'synthetic-user' }, body: { password: 'new-synthetic-password' } });
    assert.equal(result.error.status, 404);
    assert.equal(result.error.message, 'User not found');
    assert.equal(update.mock.callCount(), 0);
});

test('profile update keeps 404 when the final update finds no user', async context => {
    const users = loadUsers(context);
    context.mock.method(User, 'findByIdAndUpdate', async () => null);
    const result = await invoke(users.updateMe, { auth: { id: 'synthetic-user' }, body: {} });
    assert.equal(result.error.status, 404);
    assert.equal(result.error.message, 'User not found');
});

test('password save failure prevents the subsequent profile update and forwards the same error', async context => {
    const users = loadUsers(context);
    const failure = new Error('Synthetic save failure');
    context.mock.method(User, 'findById', async () => makeUser());
    context.mock.method(User.prototype, 'save', async () => { throw failure; });
    const update = context.mock.method(User, 'findByIdAndUpdate', () => { throw new Error('Unexpected profile update'); });
    const result = await invoke(users.updateMe, { auth: { id: 'synthetic-user' }, body: { password: 'new-synthetic-password' } });
    assert.equal(result.error, failure);
    assert.equal(update.mock.callCount(), 0);
});

test('soft delete updates status/time without physical deletion and keeps its response', async context => {
    const users = loadUsers(context);
    const earliestTime = Date.now();
    context.mock.method(User, 'findByIdAndUpdate', async (id, update, options) => {
        assert.equal(id, 'synthetic-user');
        assert.equal(update.$set.status, 'deleted');
        assert.ok(update.$set.updated instanceof Date);
        assert.ok(update.$set.updated.getTime() >= earliestTime);
        assert.deepEqual(options, { new: true });
        return makeUser({ status: 'deleted' });
    });
    const remove = context.mock.method(User, 'findByIdAndDelete', () => { throw new Error('Unexpected physical deletion'); });
    const result = await invoke(users.softDeleteMe, { auth: { id: 'synthetic-user' } });
    assert.equal(result.error, undefined);
    assert.equal(result.body.message, 'User deleted successfully');
    assert.equal(result.body.data.status, 'deleted');
    assert.equal(remove.mock.callCount(), 0);
});

test('soft delete retains its missing-user 404', async context => {
    const users = loadUsers(context);
    context.mock.method(User, 'findByIdAndUpdate', async () => null);
    const result = await invoke(users.softDeleteMe, { auth: { id: 'synthetic-user' } });
    assert.equal(result.error.status, 404);
    assert.equal(result.error.message, 'User not found');
});

test('database failures are forwarded unchanged by each User handler', async context => {
    const users = loadUsers(context);
    const failure = Object.assign(new Error('Synthetic database failure'), { code: 11000 });
    context.mock.method(User, 'find', async () => { throw failure; });
    context.mock.method(User, 'findById', async () => { throw failure; });
    context.mock.method(User, 'findByIdAndUpdate', async () => { throw failure; });
    for (const handler of [users.usersList, users.me, users.updateMe, users.softDeleteMe]) {
        const result = await invoke(handler, { auth: { id: 'synthetic-user' }, body: {} });
        assert.equal(result.error, failure);
        assert.equal(result.nextCalls, 1);
        assert.equal(result.body, undefined);
    }
    assert.equal(failure.status, undefined);
});

test('legacy string/incomplete/non-string ID contexts reach Mongoose without new claim validation', async context => {
    const users = loadUsers(context);
    let expectedId;
    context.mock.method(User, 'findById', async id => { assert.equal(id, expectedId); return null; });
    for (const auth of ['synthetic-payload', {}, { id: 123 }]) {
        expectedId = typeof auth === 'string' ? undefined : auth.id;
        const result = await invoke(users.me, { auth });
        assert.equal(result.error.status, 404);
        assert.equal(result.error.message, 'User not found');
    }
});

test('direct calls without auth retain their legacy failure instead of querying another user', async context => {
    const users = loadUsers(context);
    const lookup = context.mock.method(User, 'findById', () => { throw new Error('Unexpected lookup'); });
    const update = context.mock.method(User, 'findByIdAndUpdate', () => { throw new Error('Unexpected update'); });
    for (const handler of [users.me, users.updateMe, users.softDeleteMe]) {
        const result = await invoke(handler, { body: {} });
        assert.ok(result.error instanceof TypeError);
        assert.equal(result.error.message, "Cannot read properties of undefined (reading 'id')");
    }
    assert.equal(lookup.mock.callCount(), 0);
    assert.equal(update.mock.callCount(), 0);
});
