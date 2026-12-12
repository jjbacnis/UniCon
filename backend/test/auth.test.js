/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Guards compiled legacy authentication with synthetic users and mocked persistence.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const User = require('../dist/app/models/users');

const signingSecret = 'authentication-test-only';
const password = 'synthetic-password';
// Sign-in uses an existing stored hash; the model suite checks production hashing cost.
const storedHash = bcrypt.hashSync(password, 4);

function loadAuth(context) {
    const previousSecret = process.env.JWT_SECRET;
    const previousFallback = process.env.SECRETKEY;
    process.env.JWT_SECRET = signingSecret;
    delete process.env.SECRETKEY;
    context.after(() => {
        if (previousSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = previousSecret;
        if (previousFallback === undefined) delete process.env.SECRETKEY;
        else process.env.SECRETKEY = previousFallback;
    });
    context.mock.method(require('dotenv'), 'config', () => ({}));
    context.mock.method(console, 'log', () => {});
    // An unexpected unmocked query/save must fail locally instead of being buffered.
    context.mock.method(User.collection, 'findOne', () => { throw new Error('Unexpected database query'); });
    context.mock.method(User.collection, 'insertOne', () => { throw new Error('Unexpected database write'); });
    return require('../dist/app/controllers/auth');
}

async function invoke(handler, request) {
    const result = { status: 200, body: undefined, error: undefined, nextCalls: 0 };
    const response = {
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
        email: 'student@example.invalid', password, firstName: 'Test', lastName: 'Student', admin: true
    } });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 201);
    assert.equal(result.body.message, 'User registered successfully');
    assert.equal(result.body.user.firstName, 'Test');
    assert.equal(result.body.user.admin, false);
    assert.equal('hashed_password' in result.body.user, false);
    const payload = jwt.verify(result.body.token, signingSecret);
    assert.equal(payload.id, saved._id.toString());
    assert.equal(payload.admin, false);
    assert.equal(payload.exp - payload.iat, 20 * 60);
});

test('registration retains duplicate-key status and the original save error', async context => {
    const auth = loadAuth(context);
    const failure = Object.assign(new Error('Synthetic duplicate'), { code: 11000 });
    context.mock.method(User.prototype, 'save', async () => { throw failure; });
    const result = await invoke(auth.register, { body: { email: 'student@example.invalid', password } });
    assert.equal(result.error, failure);
    assert.equal(failure.status, 409);
    assert.equal(result.body, undefined);
});

test('sign-in forwards query failures unchanged', async context => {
    const auth = loadAuth(context);
    const failure = new Error('Synthetic query failure');
    context.mock.method(User, 'findOne', () => ({ select: async () => { throw failure; } }));
    const result = await invoke(auth.signin, { body: { email: 'student@example.invalid', password } });
    assert.equal(result.error, failure);
});

test('secret fallback still verifies tokens and missing signing configuration keeps the legacy 401', async context => {
    const auth = loadAuth(context);
    delete process.env.JWT_SECRET;
    process.env.SECRETKEY = signingSecret;
    const token = jwt.sign({ id: 'synthetic-user' }, signingSecret, { algorithm: 'HS256' });
    const request = { headers: { authorization: `Bearer ${token}` } };
    assert.equal((await invoke(auth.validateToken, request)).error, undefined);
    assert.equal(request.auth.id, 'synthetic-user');
    delete process.env.SECRETKEY;
    const result = await invoke(auth.validateToken, request);
    assert.equal(result.error.status, 401);
    assert.equal(result.error.message, 'Invalid or expired token');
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

test('token middleware accepts HS256 and attaches the decoded payload without claiming shape validation', async context => {
    const auth = loadAuth(context);
    const claims = { id: 'synthetic-user', email: 'student@example.invalid', admin: false };
    const token = jwt.sign(claims, signingSecret, { algorithm: 'HS256' });
    const request = { headers: { authorization: `Bearer ${token}` } };
    const result = await invoke(auth.validateToken, request);
    assert.equal(result.error, undefined);
    assert.equal(result.nextCalls, 1);
    assert.deepEqual(request.auth, jwt.verify(token, signingSecret));
});

for (const scenario of ['malformed', 'expired', 'wrong secret', 'wrong algorithm']) {
    test(`token middleware rejects a ${scenario} token`, async context => {
        const auth = loadAuth(context);
        const token = scenario === 'malformed' ? 'invalid-token' : jwt.sign(
            { id: 'synthetic-user' },
            scenario === 'wrong secret' ? 'incorrect-test-secret' : signingSecret,
            { algorithm: scenario === 'wrong algorithm' ? 'HS384' : 'HS256', expiresIn: scenario === 'expired' ? -1 : 60 }
        );
        const request = { headers: { authorization: `Bearer ${token}` } };
        const result = await invoke(auth.validateToken, request);
        assert.equal(result.error.status, 401);
        assert.equal(result.error.message, 'Invalid or expired token');
        assert.equal(result.nextCalls, 1);
        assert.equal(request.auth, undefined);
    });
}

test('admin middleware preserves token-claim truthiness and denies absent/non-admin contexts', async context => {
    const auth = loadAuth(context);
    for (const authContext of [undefined, { admin: false }, {}, 'synthetic-payload']) {
        const result = await invoke(auth.requireAdmin, { auth: authContext });
        assert.equal(result.error.status, 403);
        assert.equal(result.error.message, 'Administrator access required');
    }
    for (const authContext of [{ admin: true }, { admin: 'legacy-truthy-value' }]) {
        const result = await invoke(auth.requireAdmin, { auth: authContext });
        assert.equal(result.error, undefined);
        assert.equal(result.nextCalls, 1);
    }
});

test('legacy signed string or incomplete payloads are still accepted without new claims validation', async context => {
    const auth = loadAuth(context);
    for (const payload of ['synthetic-payload', { unrelated: 'synthetic-value' }]) {
        const token = jwt.sign(payload, signingSecret, { algorithm: 'HS256' });
        const request = { headers: { authorization: `Bearer ${token}` } };
        const result = await invoke(auth.validateToken, request);
        assert.equal(result.error, undefined);
        assert.deepEqual(request.auth, jwt.verify(token, signingSecret));
    }
});
