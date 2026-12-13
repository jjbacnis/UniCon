/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks configuration boundaries using synthetic values and no database or dotenv.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const { inspect } = require('node:util');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { parseEnvironment, EnvironmentError } = require('../dist/config/environment');

const { authenticationEnvironment } = require('./support/authentication-config.cjs');

const valid = {
    ...authenticationEnvironment(),
    NODE_ENV: 'test',
    MONGODB_URI: 'mongodb://test.invalid/unicon_test',
    MONGODB_DATABASE_NAME: 'unicon_test',
    JWT_SECRET: 'synthetic-test-secret-not-for-use!'
};

test('parser is independent of process.env, ignores unrelated keys and does not mutate input', () => {
    const input = Object.freeze({ ...valid, UNRELATED: 'ignored' });
    const output = parseEnvironment(input);
    assert.equal(output.PORT, 3000);
    for (const field of ['NODE_ENV', 'MONGODB_URI', 'MONGODB_DATABASE_NAME', 'JWT_SECRET']) {
        assert.equal(output[field], valid[field]);
    }
    assert.deepEqual(Object.keys(output).sort(),
        ['JWT_SECRET', 'MONGODB_DATABASE_NAME', 'MONGODB_URI', 'NODE_ENV', 'PORT', 'authentication']);
    assert.equal(Object.isFrozen(output), true);
    assert.equal(Object.hasOwn(input, 'PORT'), false);
});

for (const [NODE_ENV, MONGODB_DATABASE_NAME] of [
    ['development', 'unicon_dev'], ['test', 'unicon_test'], ['production', 'unicon']
]) {
    test(`accepts ${NODE_ENV} only with its assigned database`, () => {
        assert.equal(parseEnvironment({ ...valid, ...authenticationEnvironment({ NODE_ENV }), MONGODB_DATABASE_NAME,
            MONGODB_URI: 'mongodb+srv://cluster.invalid/' }).MONGODB_DATABASE_NAME,
        MONGODB_DATABASE_NAME);
        for (const other of ['unicon_dev', 'unicon_test', 'unicon']) {
            if (other !== MONGODB_DATABASE_NAME) {
                assert.throws(() => parseEnvironment({ ...valid, NODE_ENV,
                    MONGODB_DATABASE_NAME: other }), EnvironmentError);
            }
        }
    });
}

test('requires NODE_ENV and all new required variables without legacy fallbacks', () => {
    for (const field of ['NODE_ENV', 'MONGODB_URI', 'MONGODB_DATABASE_NAME', 'JWT_SECRET']) {
        for (const value of [undefined, '', 123]) {
            assert.throws(() => parseEnvironment({ ...valid, [field]: value,
                ATLASDB: valid.MONGODB_URI, SECRETKEY: valid.JWT_SECRET }), EnvironmentError);
        }
    }
    for (const NODE_ENV of ['testing', 'staging', 'Development']) {
        assert.throws(() => parseEnvironment({ ...valid, NODE_ENV }), EnvironmentError);
    }
});

test('PORT defaults only when absent and accepts integer strings within bounds', () => {
    assert.equal(parseEnvironment(valid).PORT, 3000);
    for (const PORT of ['1', '3000', '65535']) {
        assert.equal(parseEnvironment({ ...valid, PORT }).PORT, Number(PORT));
    }
    for (const PORT of ['', '0', '65536', '-1', '1.5', '1e3', '0x10', '3000abc', ' 3000 ', 3000]) {
        assert.throws(() => parseEnvironment({ ...valid, PORT }), EnvironmentError);
    }
});

test('secret minimum measures UTF-8 bytes without trimming or rewriting the secret', () => {
    for (const JWT_SECRET of ['a'.repeat(32), 'é'.repeat(16), ' value '.repeat(5)]) {
        assert.equal(parseEnvironment({ ...valid, JWT_SECRET }).JWT_SECRET, JWT_SECRET);
    }
    for (const JWT_SECRET of ['a'.repeat(31), 'é'.repeat(15)]) {
        assert.throws(() => parseEnvironment({ ...valid, JWT_SECRET }), EnvironmentError);
    }
});

test('supports SRV, seed lists, IPv6, encoded credentials/database and authSource', () => {
    for (const MONGODB_URI of [
        'mongodb+srv://test-user:synthetic%40password@cluster.invalid/unicon_test',
        'mongodb://host-one.invalid:27017,host-two.invalid:27018/unicon_test?replicaSet=test',
        'mongodb://[::1]:27017/unicon_test',
        'mongodb://test.invalid/unicon%5Ftest?authSource=admin',
        'mongodb://test.invalid/?authSource=unicon',
        'mongodb://test.invalid'
    ]) {
        assert.equal(parseEnvironment({ ...valid, MONGODB_URI }).MONGODB_URI, MONGODB_URI);
    }
});

test('rejects malformed URI, invalid encoding and mismatched database paths', () => {
    for (const MONGODB_URI of [
        'https://test.invalid/unicon_test', 'mongodb://',
        'mongodb+srv://one.invalid,two.invalid/unicon_test',
        'mongodb://user:invalid%ZZ@test.invalid/unicon_test',
        'mongodb://test.invalid/unicon%ZZtest',
        'mongodb://test.invalid/unicon', 'mongodb://test.invalid/unicon_dev',
        'mongodb://test.invalid/unicon_test/extra',
        'mongodb://test.invalid/unicon_test#fragment'
    ]) {
        assert.throws(() => parseEnvironment({ ...valid, MONGODB_URI }), EnvironmentError);
    }
});

test('errors never retain URI, secret or raw validation inputs', () => {
    const secret = 'sensitive-synthetic-secret-sentinel';
    const uri = 'mongodb://sensitive-user:sensitive-password@test.invalid/unicon';
    for (const overrides of [
        { PORT: 'bad' }, { NODE_ENV: secret }, { MONGODB_DATABASE_NAME: secret },
        { MONGODB_URI: `mongodb://${secret}:bad@/` }, {}
    ]) {
        assert.throws(() => parseEnvironment({ ...valid, JWT_SECRET: secret,
            MONGODB_URI: uri, ...overrides }), error => {
            assert.ok(error instanceof EnvironmentError);
            assert.equal(error.cause, undefined);
            const rendered = [error.message, error.stack, String(error), inspect(error), JSON.stringify(error)].join('\n');
            for (const value of [secret, uri, 'sensitive-user', 'sensitive-password']) {
                assert.equal(rendered.includes(value), false);
            }
            return true;
        });
    }
});

test('parser and Express app import without dotenv, configuration or database access', () => {
    const result = spawnSync(process.execPath, ['--eval', `
        const assert = require('node:assert/strict');
        require('dotenv').config = () => { throw new Error('Unexpected dotenv load'); };
        require('mongoose').connect = () => { throw new Error('Unexpected connection'); };
        const { parseEnvironment } = require('./dist/config/environment');
        assert.equal(typeof parseEnvironment, 'function');
        const createApplication = require('./dist/config/express');
        assert.equal(typeof createApplication, 'function');
        assert.equal(typeof createApplication(require('./test/support/authentication-config.cjs').applicationSettings({ JWT_SECRET: 'synthetic-test-secret-of-32-bytes!' })), 'function');
    `], {
        cwd: path.resolve(__dirname, '..'), env: { PATH: process.env.PATH },
        encoding: 'utf8', timeout: 10000
    });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
});
