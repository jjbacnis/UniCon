/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Guards auth input contracts and parsed-data boundaries without persistence or HTTP listeners.
 */

const assert = require('node:assert/strict');
const { inspect } = require('node:util');
const test = require('node:test');
const { signInRequestSchema, registrationRequestSchema } = require('../dist/modules/auth/auth.validation');
const { validateRequest, readValidatedRequest } = require('../dist/middleware/validate-request');
const createController = require('../dist/modules/auth/auth.controller');
const { ApplicationError, normalizeError } = require('../dist/shared/errors');

const credentials = { email: 'student@example.invalid', password: 'synthetic-password' };
const request = body => ({ body, params: {}, query: {} });

test('login normalizes email, drops frontend name fields and preserves the exact password', () => {
    const password = ' \té😀password\n ';
    const body = Object.freeze({ email: ' STUDENT+tag@EXAMPLE.INVALID ', password, firstName: '', lastName: 'Ignored' });
    const input = Object.freeze(request(body));
    const parsed = signInRequestSchema.parse(input);
    assert.deepEqual(parsed, request({ email: 'student+tag@example.invalid', password }));
    assert.deepEqual(Buffer.from(parsed.body.password), Buffer.from(password));
    assert.equal(body.email, ' STUDENT+tag@EXAMPLE.INVALID ');
    assert.notEqual(parsed.body, body);
});

test('registration requires six characters while login retains its independent nonempty-password rule', () => {
    for (const password of ['x', '12345']) {
        assert.equal(registrationRequestSchema.safeParse(request({ ...credentials, password })).success, false);
        assert.equal(signInRequestSchema.safeParse(request({ ...credentials, password })).success, true);
    }
    for (const password of ['123456', 'é'.repeat(6), '      ', '  password  ']) {
        assert.equal(registrationRequestSchema.parse(request({ ...credentials, password })).body.password, password);
    }
    for (const password of ['', null, false, 123456, [], {}]) {
        for (const schema of [signInRequestSchema, registrationRequestSchema]) {
            assert.equal(schema.safeParse(request({ ...credentials, password })).success, false);
        }
    }
});

test('both auth schemas reject missing/non-object bodies and malformed credential types', () => {
    const bodies = [undefined, null, [], ['email', 'password'], 'text', 123, true, {},
        { password: credentials.password }, { email: credentials.email },
        { ...credentials, email: '' }, { ...credentials, email: 'not-an-email' },
        { ...credentials, email: 42 }, { ...credentials, email: { $ne: '' } }];
    for (const schema of [signInRequestSchema, registrationRequestSchema]) {
        for (const body of bodies) assert.equal(schema.safeParse(request(body)).success, false);
    }
});

test('allowlists reject privileged/unknown fields and nonempty query or params', () => {
    for (const schema of [signInRequestSchema, registrationRequestSchema]) {
        for (const field of ['admin', 'status', 'hashed_password', 'qrToken', '_id', 'unexpected']) {
            assert.equal(schema.safeParse(request({ ...credentials, [field]: 'synthetic-value' })).success, false);
        }
        assert.equal(schema.safeParse(request(JSON.parse('{"email":"student@example.invalid","password":"synthetic-password","__proto__":{"admin":true}}'))).success, false);
        assert.equal(schema.safeParse({ ...request(credentials), query: { redirect: '/home' } }).success, false);
        assert.equal(schema.safeParse({ ...request(credentials), params: { id: 'synthetic-user' } }).success, false);
    }
});

test('names remain optional strings without introducing required onboarding fields', () => {
    assert.deepEqual(registrationRequestSchema.parse(request(credentials)).body, credentials);
    const named = { ...credentials, firstName: '', lastName: 'Synthetic student' };
    assert.deepEqual(registrationRequestSchema.parse(request(named)).body, named);
    for (const schema of [signInRequestSchema, registrationRequestSchema]) {
        for (const field of ['firstName', 'lastName']) {
            for (const value of [null, 123, [], {}]) {
                assert.equal(schema.safeParse(request({ ...credentials, [field]: value })).success, false);
            }
        }
    }
});

test('validator writes parsed locals without assigning to body/params/query', () => {
    const original = request(Object.freeze({ ...credentials, email: ' STUDENT@EXAMPLE.INVALID ' }));
    const req = {};
    for (const field of ['body', 'params', 'query']) {
        Object.defineProperty(req, field, { get: () => original[field] });
    }
    const res = { locals: {} };
    let calls = 0;
    validateRequest(signInRequestSchema)(req, res, error => { assert.equal(error, undefined); calls += 1; });
    assert.equal(calls, 1);
    assert.deepEqual(readValidatedRequest(res.locals), request(credentials));
    assert.equal(req.body, original.body);
    assert.equal(req.params, original.params);
    assert.equal(req.query, original.query);
    assert.equal(req.body.email, ' STUDENT@EXAMPLE.INVALID ');
});

test('validation failures discard stale locals and never retain Zod inputs/issues/causes', () => {
    const sentinel = 'sensitive-synthetic-validation-sentinel';
    for (const schema of [signInRequestSchema, registrationRequestSchema]) {
        const res = { locals: { validated: request(credentials) } };
        const errors = [];
        validateRequest(schema)({ ...request({ email: sentinel, password: sentinel }), query: { [sentinel]: sentinel } }, res, error => errors.push(error));
        assert.equal(errors.length, 1);
        assert.ok(errors[0] instanceof ApplicationError);
        assert.equal(normalizeError(errors[0]).status, 400);
        assert.equal(errors[0].errorCode, 'VALIDATION_ERROR');
        assert.equal(errors[0].cause, undefined);
        assert.equal(errors[0].issues, undefined);
        assert.equal(res.locals.validated, undefined);
        assert.equal([inspect(errors[0]), errors[0].stack, JSON.stringify(errors[0])].join('\n').includes(sentinel), false);
    }
});

test('controllers consume only parsed locals even if raw body access would throw', async () => {
    for (const [operation, schema] of [['signin', signInRequestSchema], ['register', registrationRequestSchema]]) {
        const parsed = schema.parse(request(credentials));
        let calls = 0;
        const controller = createController({ [operation]: async body => {
            assert.equal(body, parsed.body);
            calls += 1;
            return { token: 'synthetic-token', user: { _id: 'synthetic-user', email: credentials.email } };
        } });
        const req = {};
        Object.defineProperty(req, 'body', { get() { throw new Error('Raw body must not be read'); } });
        const res = { locals: { validated: parsed }, status() { return this; }, json() { return this; } };
        await controller[operation](req, res, error => { throw error; });
        assert.equal(calls, 1);
    }
});

test('invalid requests or missing middleware cannot reach an auth service', async () => {
    for (const [operation, schema] of [['signin', signInRequestSchema], ['register', registrationRequestSchema]]) {
        let calls = 0;
        const controller = createController({ [operation]: async () => { calls += 1; throw new Error('Unexpected service call'); } });
        const req = request({ ...credentials, admin: true });
        const res = { locals: {}, json() { throw new Error('Unexpected response'); } };
        const errors = [];
        validateRequest(schema)(req, res, error => {
            if (error) errors.push(error);
            else throw new Error('Invalid request reached controller');
        });
        assert.equal(errors[0].errorCode, 'VALIDATION_ERROR');
        await controller[operation](request(credentials), res, error => { errors.push(error); });
        assert.equal(errors[1].errorCode, 'INTERNAL_ERROR');
        assert.equal(calls, 0);
    }
});
