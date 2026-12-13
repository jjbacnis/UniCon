/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests JWT/account boundaries, narrow persistence projection and current-role policies without a database.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const createAuthenticate = require('../dist/middleware/authenticate');
const requireAdmin = require('../dist/middleware/require-admin');
const { authClaimsSchema } = require('../dist/modules/auth/auth-claims.validation');
const User = require('../dist/modules/users/users.model');
const usersService = require('../dist/modules/users/users.service');
const { canUpdateEvent, requireActiveAccount } = require('../dist/shared/authorization');

const secret = 'synthetic-policy-tests-secret-of-at-least-32-bytes';
const accountId = '000000000000000000000001';
const now = Math.floor(Date.now() / 1000);
const claims = { id: accountId, email: 'token@example.invalid', admin: false, iat: now, exp: now + 1200 };
const account = { id: accountId, email: 'current@example.invalid', admin: false, status: 'active' };

function requestFor(payload = claims, options = {}) {
    const token = jwt.sign(payload, secret, { algorithm: 'HS256', ...options });
    return { headers: { authorization: `Bearer ${token}` } };
}

async function invoke(handler, req) {
    const errors = [];
    let calls = 0;
    await handler(req, {}, error => { calls += 1; if (error) errors.push(error); });
    assert.equal(calls, 1);
    return errors[0];
}

test('claims require finite integer NumericDates with exp greater than iat without coercion', () => {
    assert.deepEqual(authClaimsSchema.parse(claims), claims);
    for (const field of ['iat', 'exp']) {
        for (const value of [undefined, null, '123', NaN, Infinity, -Infinity, 123.5, {}, []]) {
            assert.equal(authClaimsSchema.safeParse({ ...claims, [field]: value }).success, false);
        }
    }
    for (const exp of [now, now - 1]) {
        assert.equal(authClaimsSchema.safeParse({ ...claims, exp }).success, false);
    }
});

test('verified malformed claims never reach account lookup and stale request context is cleared', async () => {
    let lookups = 0;
    const authenticate = createAuthenticate({ JWT_SECRET: secret }, async () => { lookups += 1; return account; });
    const payloads = [
        'synthetic-payload', {}, { ...claims, id: 'synthetic-user' },
        { ...claims, email: 42 }, { ...claims, email: 'invalid-email' },
        { ...claims, admin: 'false' }, { ...claims, admin: 1 },
        { ...claims, iat: now + 0.5 }, { ...claims, exp: now + 1200.5 },
        { ...claims, iat: now + 1201 },
        { id: accountId, email: claims.email, admin: false }
    ];
    for (const payload of payloads) {
        const req = requestFor(payload);
        req.auth = claims;
        req.actor = account;
        const error = await invoke(authenticate, req);
        assert.equal(error.errorCode, 'ACCESS_TOKEN_MALFORMED');
        assert.equal(req.auth, undefined);
        assert.equal(req.actor, undefined);
        assert.equal(error.cause, undefined);
        assert.equal(error.issues, undefined);
    }
    assert.equal((await invoke(authenticate, requestFor(claims, { noTimestamp: true }))).errorCode, 'ACCESS_TOKEN_MALFORMED');
    assert.equal(lookups, 0);
});

test('HS256, expiry and nbf verification precede current-account lookup', async () => {
    let lookups = 0;
    const authenticate = createAuthenticate({ JWT_SECRET: secret }, async () => { lookups += 1; return account; });
    const requests = [
        { headers: {} }, { headers: { authorization: 'Basic synthetic' } },
        { headers: { authorization: 'Bearer invalid-token' } },
        requestFor(claims, { algorithm: 'HS384' }),
        requestFor({ ...claims, iat: now - 20, exp: now - 1 }),
        requestFor({ ...claims, nbf: now + 60 })
    ];
    for (const req of requests) assert.equal((await invoke(authenticate, req)).status, 401);
    assert.equal(lookups, 0);
});

test('missing/deleted accounts deny authentication; suspended/unknown states fail closed', async () => {
    for (const [facts, code, status] of [
        [null, 'ACCOUNT_UNAVAILABLE', 401],
        [{ ...account, status: 'deleted' }, 'ACCOUNT_UNAVAILABLE', 401],
        [{ ...account, status: 'suspended' }, 'ACCOUNT_INACTIVE', 403],
        [{ ...account, status: 'unexpected' }, 'ACCOUNT_INACTIVE', 403],
        [{ ...account, status: undefined }, 'ACCOUNT_INACTIVE', 403],
        [{ ...account, admin: 'true' }, 'ACCOUNT_INACTIVE', 403],
        [{ ...account, admin: undefined }, 'ACCOUNT_INACTIVE', 403]
    ]) {
        const req = requestFor();
        const error = await invoke(createAuthenticate({ JWT_SECRET: secret }, async () => facts), req);
        assert.equal(error.errorCode, code);
        assert.equal(error.status, status);
        assert.equal(req.actor, undefined);
    }
});

test('account lookup runs once and administrator policy uses the same current actor', async () => {
    let lookups = 0;
    const authenticate = createAuthenticate({ JWT_SECRET: secret }, async id => {
        assert.equal(id, accountId);
        lookups += 1;
        return { ...account, admin: true };
    });
    const req = requestFor();
    assert.equal(await invoke(authenticate, req), undefined);
    assert.equal(await invoke(requireAdmin, req), undefined);
    assert.equal(lookups, 1);
    assert.equal(req.auth.admin, false);
    assert.equal(req.actor.admin, true);
    assert.equal(req.actor.email, account.email);
    assert.equal(req.auth.email, claims.email);
});

test('account lookup failures retain their identity instead of becoming invalid-token errors', async () => {
    for (const failure of [new Error('Synthetic lookup failure'), new mongoose.mongo.MongoServerError({
        message: 'Synthetic driver failure', code: 91
    })]) {
        const authenticate = createAuthenticate({ JWT_SECRET: secret }, async () => { throw failure; });
        const req = requestFor();
        assert.equal(await invoke(authenticate, req), failure);
        assert.equal(req.actor, undefined);
    }
});

test('User account facts query uses only an inclusive projection and lean results', async context => {
    const raw = {
        _id: new mongoose.Types.ObjectId(accountId), email: account.email,
        status: 'active', admin: false
    };
    const lookup = context.mock.method(User.collection, 'findOne', async (filter, options) => {
        assert.equal(filter._id.toString(), accountId);
        assert.deepEqual(options.projection, { _id: 1, email: 1, status: 1, admin: 1 });
        return raw;
    });
    const facts = await usersService.getAccountFacts(accountId);
    assert.deepEqual(facts, account);
    assert.deepEqual(Object.keys(facts).sort(), ['admin', 'email', 'id', 'status']);
    // Lean preserves malformed stored facts; Mongoose hydration must not cast them to an allowed role/state.
    raw.admin = 'true';
    assert.equal((await usersService.getAccountFacts(accountId)).admin, 'true');
    assert.throws(() => requireActiveAccount({ ...facts, admin: 'true' }), { errorCode: 'ACCOUNT_INACTIVE' });
    lookup.mock.mockImplementation(async () => null);
    assert.equal(await usersService.getAccountFacts(accountId), null);
});

test('Event policy allows only a valid matching owner regardless of administrative role', () => {
    assert.equal(canUpdateEvent({ id: accountId, admin: false }, accountId), true);
    assert.equal(canUpdateEvent({ id: accountId, admin: true }, accountId), true);
    assert.equal(canUpdateEvent({ id: accountId, admin: true }, 'ffffffffffffffffffffffff'), false);
    for (const admin of [false, 'true', 1, null]) {
        assert.equal(canUpdateEvent({ id: accountId, admin }, 'foreign-owner'), false);
    }
    for (const ownerId of [undefined, null, '', 'malformed-owner']) {
        assert.equal(canUpdateEvent({ id: ownerId, admin: true }, ownerId), false);
    }
});
