/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks authentication HTTP/service boundaries with synthetic inputs and no database.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const User = require('../dist/modules/users/users.model');
const createService = require('../dist/modules/auth/auth.service');
const createController = require('../dist/modules/auth/auth.controller');
const signingSecret = 'boundary-test-only-signing-secret-32-bytes';

for (const [operation, status, message] of [
    ['signin', 200, 'User authenticated successfully'],
    ['register', 201, 'User registered successfully']
]) {
    test(`HTTP ${operation} delegates input without emitting account logs`, async context => {
        const input = { email: 'student@example.invalid', password: 'synthetic-password' };
        const result = { token: 'synthetic-token', user: { _id: 'synthetic-user', email: input.email } };
        const operations = [];
        context.mock.method(console, 'log', () => { operations.push('log'); });
        const controller = createController({
            [operation]: async body => {
                assert.equal(body, input);
                operations.push('service');
                return result;
            }
        });
        const response = {
            locals: { validated: { body: input, params: {}, query: {} } },
            statusCode: 200,
            status(code) { this.statusCode = code; return this; },
            json(body) {
                assert.deepEqual(body, { success: true, message, token: result.token,
                    user: { id: 'synthetic-user', email: input.email, fullName: '' } });
                operations.push('response');
                return this;
            }
        };
        await controller[operation]({ body: input }, response, error => { throw error; });
        assert.equal(response.statusCode, status);
        assert.deepEqual(operations, ['service', 'response']);
    });
}

test('HTTP handlers forward service failures once without mutating or logging them', async context => {
    const log = context.mock.method(console, 'log', () => {});
    for (const operation of ['signin', 'register']) {
        const failure = Object.assign(new Error('Synthetic duplicate'), { code: 11000 });
        const controller = createController({ [operation]: async () => { throw failure; } });
        const forwarded = [];
        await controller[operation]({ body: {} }, {
            locals: { validated: { body: {}, params: {}, query: {} } },
            status() { throw new Error('Unexpected response'); },
            json() { throw new Error('Unexpected response'); }
        }, error => { forwarded.push(error); });
        assert.deepEqual(forwarded, [failure]);
        assert.equal(failure.status, undefined);
    }
    assert.equal(log.mock.callCount(), 0);
});

test('independent services issue JWTs only with their explicitly supplied secret', async context => {
    const user = new User({ email: 'student@example.invalid', hashed_password: 'synthetic-placeholder' });
    context.mock.method(user, 'authenticate', () => true);
    context.mock.method(User, 'findOne', () => ({ select: async () => user }));
    const otherSecret = 'another-boundary-test-only-secret-32-bytes';
    const input = { email: user.email, password: 'synthetic-password' };
    const first = await createService({ JWT_SECRET: signingSecret }).signin(input);
    const second = await createService({ JWT_SECRET: otherSecret }).signin(input);
    for (const [result, secret, wrongSecret] of [
        [first, signingSecret, otherSecret], [second, otherSecret, signingSecret]
    ]) {
        assert.equal(result.user, user);
        assert.equal(jwt.verify(result.token, secret).id, user._id.toString());
        assert.throws(() => jwt.verify(result.token, wrongSecret), /invalid signature/);
    }
});

test('registration does not issue credentials before persistence succeeds', async context => {
    const failure = new Error('Synthetic save failure');
    const sign = context.mock.method(jwt, 'sign', () => { throw new Error('Unexpected JWT issuance'); });
    context.mock.method(User.prototype, 'save', async () => { throw failure; });
    await assert.rejects(createService({ JWT_SECRET: signingSecret }).register({
        email: 'student@example.invalid', password: 'synthetic-password'
    }), error => error === failure);
    assert.equal(sign.mock.callCount(), 0);
    assert.equal(failure.status, undefined);
});

test('service registration still forces non-admin state for callers beyond the HTTP boundary', async context => {
    context.mock.method(User.prototype, 'save', async function () {
        assert.equal(this.admin, false);
        return this;
    });
    const result = await createService({ JWT_SECRET: signingSecret }).register({
        email: 'student@example.invalid', password: 'synthetic-password', admin: true
    });
    assert.equal(result.user.admin, false);
    assert.equal(jwt.verify(result.token, signingSecret).admin, false);
});
