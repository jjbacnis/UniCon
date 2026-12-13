/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Guards compiled legacy authentication with synthetic users and mocked persistence.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const User = require('../dist/modules/users/users.model');
const { authClaimsSchema } = require('../dist/modules/auth/auth-claims.validation');

const signingSecret = 'authentication-test-only-secret-32-bytes';
const accountId = '000000000000000000000001';
const account = { id: accountId, email: 'current@example.invalid', admin: false, status: 'active' };
const claims = { id: accountId, email: 'student@example.invalid', admin: false };
const password = 'synthetic-password';
// Sign-in uses an existing stored hash; the model suite checks production hashing cost.
const storedHash = bcrypt.hashSync(password, 4);

function loadAuth(context) {
    context.mock.method(console, 'log', () => {});
    // An unexpected unmocked query/save must fail locally instead of being buffered.
    context.mock.method(User.collection, 'findOne', () => { throw new Error('Unexpected database query'); });
    context.mock.method(User.collection, 'insertOne', () => { throw new Error('Unexpected database write'); });
    const service = require('../dist/modules/auth/auth.service')({ JWT_SECRET: signingSecret });
    return {
        ...require('../dist/modules/auth/auth.controller')(service),
        validateToken: require('../dist/middleware/authenticate')({ JWT_SECRET: signingSecret }, async () => account),
        requireAdmin: require('../dist/middleware/require-admin')
    };
}

async function invoke(handler, request) {
    const result = { status: 200, body: undefined, error: undefined, nextCalls: 0 };
    // These controller/service regressions supply locals directly; route tests cover runtime parsing.
    const response = {
        locals: { validated: { body: request.body, params: {}, query: {} } },
        status(code) { result.status = code; return this; },
        json(body) { result.body = JSON.parse(JSON.stringify(body)); return this; }
    };
    await handler(request, response, error => {
        result.error = error;
        result.nextCalls += 1;
    });
    return result;
}

test('sign-in preserves active-email lookup, hash selection, JWT claims and response serialization', async context => {
    const auth = loadAuth(context);
    const user = new User({ email: 'student@example.invalid', hashed_password: storedHash, admin: true });
    context.mock.method(User, 'findOne', filter => {
        assert.deepEqual(filter, { email: user.email, status: 'active' });
        return { select: async selection => { assert.equal(selection, '+hashed_password'); return user; } };
    });
    const result = await invoke(auth.signin, { body: { email: 'STUDENT@EXAMPLE.INVALID', password } });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 200);
    assert.equal(result.body.success, true);
    assert.equal(result.body.message, 'User authenticated successfully');
    assert.equal(result.body.user.id, user._id.toString());
    assert.equal('hashed_password' in result.body.user, false);
    const decoded = jwt.verify(result.body.token, signingSecret, { complete: true, algorithms: ['HS256'] });
    assert.equal(decoded.header.alg, 'HS256');
    assert.equal(decoded.payload.id, user._id.toString());
    assert.equal(decoded.payload.email, user.email);
    assert.equal(decoded.payload.admin, true);
    assert.equal(decoded.payload.exp - decoded.payload.iat, 20 * 60);
    assert.equal(authClaimsSchema.safeParse(decoded.payload).success, true);
});

for (const scenario of ['missing user', 'wrong password']) {
    test(`sign-in returns the same credential error for ${scenario}`, async context => {
        const auth = loadAuth(context);
        const user = scenario === 'missing user' ? null : new User({ email: 'student@example.invalid', hashed_password: storedHash });
        context.mock.method(User, 'findOne', () => ({ select: async () => user }));
        const result = await invoke(auth.signin, { body: { email: 'student@example.invalid', password: 'incorrect-password' } });
        assert.equal(result.error.status, 401);
        assert.equal(result.error.message, 'Email and/or password do not match');
        assert.equal(result.body, undefined);
    });
}

test('registration and sign-in reject missing credentials before database access', async context => {
    const auth = loadAuth(context);
    const lookup = context.mock.method(User, 'findOne', () => { throw new Error('Unexpected lookup'); });
    const save = context.mock.method(User.prototype, 'save', () => { throw new Error('Unexpected save'); });
    for (const handler of [auth.signin, auth.register]) {
        for (const body of [{}, { email: 'student@example.invalid' }, { password }]) {
            const result = await invoke(handler, { body });
            assert.equal(result.error.status, 400);
            assert.equal(result.error.message, 'Email and password are required');
        }
    }
    assert.equal(lookup.mock.callCount(), 0);
    assert.equal(save.mock.callCount(), 0);
});

test('registration saves a non-admin User and responds with the existing 201 token/user contract', async context => {
    const auth = loadAuth(context);
    let saved;
    context.mock.method(User.prototype, 'save', async function () {
        saved = this;
        assert.equal(this.admin, false);
        assert.equal(bcrypt.getRounds(this.hashed_password), 12);
        assert.equal(this.authenticate(password), true);
        return this;
    });
    const result = await invoke(auth.register, { body: {
        email: 'student@example.invalid', password, firstName: 'Test', lastName: 'Student'
    } });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 201);
    assert.equal(result.body.message, 'User registered successfully');
    assert.equal(result.body.user.firstName, 'Test');
    assert.equal('admin' in result.body.user, false);
    assert.equal('hashed_password' in result.body.user, false);
    const payload = jwt.verify(result.body.token, signingSecret);
    assert.equal(payload.id, saved._id.toString());
    assert.equal(payload.admin, false);
    assert.equal(payload.exp - payload.iat, 20 * 60);
    assert.equal(authClaimsSchema.safeParse(payload).success, true);
});

test('registration forwards the original save error for centralized classification', async context => {
    const auth = loadAuth(context);
    const failure = Object.assign(new Error('Synthetic duplicate'), { code: 11000 });
    context.mock.method(User.prototype, 'save', async () => { throw failure; });
    const result = await invoke(auth.register, { body: { email: 'student@example.invalid', password } });
    assert.equal(result.error, failure);
    assert.equal(failure.status, undefined);
    assert.equal(result.body, undefined);
});

test('sign-in forwards query failures unchanged', async context => {
    const auth = loadAuth(context);
    const failure = new Error('Synthetic query failure');
    context.mock.method(User, 'findOne', () => ({ select: async () => { throw failure; } }));
    const result = await invoke(auth.signin, { body: { email: 'student@example.invalid', password } });
    assert.equal(result.error, failure);
});

test('independent auth instances use only their supplied secret', async context => {
    const auth = loadAuth(context);
    const otherValidateToken = require('../dist/middleware/authenticate')(
        { JWT_SECRET: 'another-synthetic-secret-of-32-bytes' }, async () => account
    );
    const token = jwt.sign(claims, signingSecret, { algorithm: 'HS256', expiresIn: '20m' });
    const request = { headers: { authorization: `Bearer ${token}` } };
    assert.equal((await invoke(auth.validateToken, request)).error, undefined);
    assert.equal(request.auth.id, accountId);
    const result = await invoke(otherValidateToken, { headers: request.headers });
    assert.equal(result.error.status, 401);
    assert.equal(result.error.message, 'Invalid access token');
});

test('token middleware rejects missing or non-Bearer authorization headers', async context => {
    const auth = loadAuth(context);
    for (const headers of [{}, { authorization: 'Basic synthetic' }]) {
        const result = await invoke(auth.validateToken, { headers });
        assert.equal(result.error.status, 401);
        assert.equal(result.error.message, 'Authentication required');
        assert.equal(result.nextCalls, 1);
    }
});

test('token middleware attaches verified claims separately from the current account actor', async context => {
    const auth = loadAuth(context);
    const token = jwt.sign(claims, signingSecret, { algorithm: 'HS256', expiresIn: '20m' });
    const request = { headers: { authorization: `Bearer ${token}` } };
    const result = await invoke(auth.validateToken, request);
    assert.equal(result.error, undefined);
    assert.equal(result.nextCalls, 1);
    assert.deepEqual(request.auth, jwt.verify(token, signingSecret));
    assert.deepEqual(request.actor, account);
    assert.notEqual(request.actor.email, request.auth.email);
});

for (const scenario of ['malformed', 'expired', 'wrong secret', 'wrong algorithm']) {
    test(`token middleware rejects a ${scenario} token`, async context => {
        const auth = loadAuth(context);
        const token = scenario === 'malformed' ? 'invalid-token' : jwt.sign(
            { ...claims, ...(scenario === 'expired' ? { iat: Math.floor(Date.now() / 1000) - 120 } : {}) },
            scenario === 'wrong secret' ? 'incorrect-test-secret' : signingSecret,
            { algorithm: scenario === 'wrong algorithm' ? 'HS384' : 'HS256', expiresIn: scenario === 'expired' ? 1 : 60 }
        );
        const request = { headers: { authorization: `Bearer ${token}` } };
        const result = await invoke(auth.validateToken, request);
        assert.equal(result.error.status, 401);
        assert.equal(result.error.errorCode, scenario === 'malformed' ? 'ACCESS_TOKEN_MALFORMED'
            : scenario === 'expired' ? 'ACCESS_TOKEN_EXPIRED' : 'ACCESS_TOKEN_INVALID');
        assert.equal(result.nextCalls, 1);
        assert.equal(request.auth, undefined);
    });
}

test('admin middleware uses only the current strict boolean role and fails closed without actor', async context => {
    const auth = loadAuth(context);
    for (const actor of [{ admin: false }, {}, { admin: 'legacy-truthy-value' }]) {
        const result = await invoke(auth.requireAdmin, { actor, auth: { admin: true } });
        assert.equal(result.error.status, 403);
        assert.equal(result.error.message, 'Administrator access required');
    }
    for (const actor of [{ admin: true }]) {
        const result = await invoke(auth.requireAdmin, { actor, auth: { admin: false } });
        assert.equal(result.error, undefined);
        assert.equal(result.nextCalls, 1);
    }
    assert.equal((await invoke(auth.requireAdmin, { auth: { admin: true } })).error.errorCode, 'INTERNAL_ERROR');
});

test('signed string and incomplete payloads are rejected before an actor is attached', async context => {
    const auth = loadAuth(context);
    for (const payload of ['synthetic-payload', { unrelated: 'synthetic-value' }]) {
        const token = jwt.sign(payload, signingSecret, { algorithm: 'HS256' });
        const request = { headers: { authorization: `Bearer ${token}` } };
        const result = await invoke(auth.validateToken, request);
        assert.equal(result.error.errorCode, 'ACCESS_TOKEN_MALFORMED');
        assert.equal(request.auth, undefined);
        assert.equal(request.actor, undefined);
    }
});
