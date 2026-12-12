/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests the compiled database connector with fake configuration and no MongoDB access.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const dotenv = require('dotenv');

// Load a fresh connector with dotenv stubbed, preserving the caller's environment.
function loadConnector(context) {
    const previousUri = process.env.ATLASDB;
    const connectorPath = require.resolve('../dist/config/db');
    delete require.cache[connectorPath];
    context.mock.method(dotenv, 'config', () => ({}));
    context.after(() => {
        if (previousUri === undefined) delete process.env.ATLASDB;
        else process.env.ATLASDB = previousUri;
        delete require.cache[connectorPath];
    });
    return require(connectorPath);
}

test('connector rejects missing ATLASDB before attempting a connection', async context => {
    const connectDatabase = loadConnector(context);
    delete process.env.ATLASDB;
    const connect = context.mock.method(mongoose, 'connect', () => {
        throw new Error('Unexpected connection attempt');
    });
    const errorLog = context.mock.method(console, 'error', () => {});

    await assert.rejects(connectDatabase(), {
        message: 'ATLASDB environment variable is required'
    });
    assert.equal(connect.mock.callCount(), 0);
    assert.deepEqual(errorLog.mock.calls[0].arguments, ['ATLASDB environment variable is required']);
});

test('connector awaits the configured connection and returns the Mongoose instance', async context => {
    const connectDatabase = loadConnector(context);
    process.env.ATLASDB = 'mongodb://test.invalid/unicon_test';
    let finishConnection;
    const pendingConnection = new Promise(resolve => { finishConnection = resolve; });
    const connect = context.mock.method(mongoose, 'connect', () => pendingConnection);
    const successLog = context.mock.method(console, 'log', () => {});

    const result = connectDatabase();
    assert.deepEqual(connect.mock.calls[0].arguments, ['mongodb://test.invalid/unicon_test']);
    assert.equal(successLog.mock.callCount(), 0);
    finishConnection(mongoose);
    assert.equal(await result, mongoose);
    assert.equal(connect.mock.callCount(), 1);
    assert.deepEqual(successLog.mock.calls[0].arguments, ['MongoDB connected']);
});

test('connector logs the connection error message and rethrows the same failure', async context => {
    const connectDatabase = loadConnector(context);
    process.env.ATLASDB = 'mongodb://test.invalid/unicon_test';
    const failure = new Error('Synthetic connection failure');
    context.mock.method(mongoose, 'connect', async () => { throw failure; });
    const errorLog = context.mock.method(console, 'error', () => {});
    const successLog = context.mock.method(console, 'log', () => {});

    await assert.rejects(connectDatabase(), error => error === failure);
    assert.deepEqual(errorLog.mock.calls[0].arguments, ['Synthetic connection failure']);
    assert.equal(successLog.mock.callCount(), 0);
});
