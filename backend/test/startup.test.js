/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks compiled CommonJS startup without database connections or network listeners.
 */

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const test = require('node:test');

const backendDirectory = path.resolve(__dirname, '..');

// Child processes isolate module mocks and prevent reading the real .env file.
function runIsolated(source, argumentsList = []) {
    return spawnSync(process.execPath, ['--eval', source, ...argumentsList], {
        cwd: backendDirectory,
        env: { ...process.env, ATLASDB: '', JWT_SECRET: 'startup-test-only', DEBUG: '' },
        encoding: 'utf8',
        timeout: 10000
    });
}

test('compiled app and server imports preserve exports without connecting or listening', () => {
    const result = runIsolated(`
        const assert = require('node:assert/strict');
        require('dotenv').config = () => {
            process.env.PORT = '4321';
            return {};
        };
        require('mongoose').connect = () => { throw new Error('Unexpected database connection'); };
        require('node:http').createServer = () => { throw new Error('Unexpected HTTP server'); };

        const app = require('./dist/config/express');
        const serverExport = require('./dist/server');
        assert.equal(typeof app, 'function');
        assert.equal(serverExport, app);
        assert.equal(app.get('port'), 4321);
    `);
    assert.equal(result.status, 0, result.stderr || result.error?.message);
});

// Run the real compiled entry point with only its external startup effects stubbed.
function runEntryPoint(databaseFails) {
    const fixtureDirectory = mkdtempSync(path.join(tmpdir(), 'unicon-startup-'));
    const fixturePath = path.join(fixtureDirectory, 'preload.cjs');
    const databasePath = path.join(backendDirectory, 'dist/config/db.js');
    const dotenvPath = require.resolve('dotenv');
    const fixture = `
        const assert = require('node:assert/strict');
        const { EventEmitter } = require('node:events');
        require(${JSON.stringify(dotenvPath)}).config = () => ({ });
        process.env.PORT = '4321';
        let databaseReady = false;
        require.cache[${JSON.stringify(databasePath)}] = {
            exports: async () => {
                await new Promise(resolve => setImmediate(resolve));
                if (${databaseFails}) throw new Error('Synthetic connection failure');
                databaseReady = true;
            }
        };
        require('node:http').createServer = app => {
            assert.equal(databaseReady, true, 'HTTP creation must await the database');
            assert.equal(typeof app, 'function');
            const server = new EventEmitter();
            server.listen = port => {
                assert.equal(port, 4321);
                queueMicrotask(() => server.emit('listening'));
                return server;
            };
            server.address = () => ({ port: 4321 });
            return server;
        };
    `;
    try {
        writeFileSync(fixturePath, fixture);
        return spawnSync(process.execPath, [
            '--require', fixturePath, 'dist/server.js'
        ], {
            cwd: backendDirectory,
            env: { ...process.env, ATLASDB: '', JWT_SECRET: 'startup-test-only', DEBUG: '' },
            encoding: 'utf8',
            timeout: 10000
        });
    } finally {
        rmSync(fixtureDirectory, { recursive: true, force: true });
    }
}

test('compiled entry point waits for the database before creating its HTTP listener', () => {
    const result = runEntryPoint(false);
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    assert.match(result.stdout, /The app is running on http:\/\/localhost:4321/);
});

test('compiled entry point exits unsuccessfully when database startup fails', () => {
    const result = runEntryPoint(true);
    assert.equal(result.status, 1, result.stderr || result.error?.message);
    assert.match(result.stderr, /Server startup failed: Synthetic connection failure/);
    assert.doesNotMatch(result.stdout, /The app is running/);
});
