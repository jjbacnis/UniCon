/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks explicit database settings and safe failures without MongoDB access.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const { inspect } = require('node:util');
const mongoose = require('mongoose');
const connectDatabase = require('../dist/config/db');
const { parseEnvironment } = require('../dist/config/environment');

const { authenticationEnvironment } = require('./support/authentication-config.cjs');

const config = parseEnvironment({
  ...authenticationEnvironment(),
  NODE_ENV: 'test',
  MONGODB_URI: 'mongodb://test.invalid/',
  MONGODB_DATABASE_NAME: 'unicon_test',
  JWT_SECRET: 'synthetic-test-secret-of-32-bytes!',
});

test('invalid database target is rejected before attempting a connection', async (context) => {
  const connect = context.mock.method(mongoose, 'connect', () => {
    throw new Error('Unexpected connection');
  });
  await assert.rejects(
    async () =>
      connectDatabase(
        parseEnvironment({
          ...config,
          PORT: '3000',
          MONGODB_DATABASE_NAME: 'unicon',
        }),
      ),
    /MONGODB_DATABASE_NAME does not match NODE_ENV/,
  );
  assert.equal(connect.mock.callCount(), 0);
});

test('connector awaits connection with explicit dbName and returns Mongoose', async (context) => {
  let finishConnection;
  const pending = new Promise((resolve) => {
    finishConnection = resolve;
  });
  const connect = context.mock.method(mongoose, 'connect', () => pending);
  const log = context.mock.method(console, 'log', () => {});
  const result = connectDatabase(config);
  assert.deepEqual(connect.mock.calls[0].arguments, [
    config.MONGODB_URI,
    { dbName: 'unicon_test', autoCreate: false, autoIndex: false },
  ]);
  assert.equal(log.mock.callCount(), 0);
  finishConnection(mongoose);
  assert.equal(await result, mongoose);
  assert.equal(connect.mock.callCount(), 1);
  assert.deepEqual(log.mock.calls[0].arguments, ['MongoDB connected']);
});

test('connector replaces driver errors without logging or retaining sensitive causes', async (context) => {
  const sensitive = 'mongodb://sensitive-user:sensitive-password@test.invalid/unicon_test';
  const failure = new Error(sensitive);
  failure.details = { config, secret: config.JWT_SECRET };
  context.mock.method(mongoose, 'connect', async () => {
    throw failure;
  });
  const errorLog = context.mock.method(console, 'error', () => {});
  const successLog = context.mock.method(console, 'log', () => {});
  await assert.rejects(connectDatabase(config), (error) => {
    assert.notEqual(error, failure);
    assert.equal(error.cause, undefined);
    assert.equal(
      error.message,
      'MongoDB connection failed; check database configuration and availability',
    );
    const rendered = [inspect(error), error.stack, JSON.stringify(error)].join('\n');
    assert.equal(rendered.includes(sensitive), false);
    assert.equal(rendered.includes(config.JWT_SECRET), false);
    return true;
  });
  assert.equal(errorLog.mock.callCount(), 0);
  assert.equal(successLog.mock.callCount(), 0);
});
