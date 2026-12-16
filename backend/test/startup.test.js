/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks startup configuration and import isolation without MongoDB or listeners.
 */

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const test = require('node:test');

const backendDirectory = path.resolve(__dirname, '..');
const { authenticationEnvironment } = require('./support/authentication-config.cjs');

const syntheticEnvironment = {
  ...authenticationEnvironment(),
  NODE_ENV: 'test',
  PORT: '4321',
  MONGODB_URI: 'mongodb://test.invalid/unicon_test',
  MONGODB_DATABASE_NAME: 'unicon_test',
  JWT_SECRET: 'startup-test-only-secret-of-32-bytes',
};

test('app and server imports need no dotenv, configuration, connection or listener', () => {
  const result = spawnSync(
    process.execPath,
    [
      '--eval',
      `
        const assert = require('node:assert/strict');
        require('dotenv').config = () => { throw new Error('Unexpected dotenv load'); };
        require('mongoose').connect = () => { throw new Error('Unexpected database connection'); };
        require('node:http').createServer = () => { throw new Error('Unexpected HTTP server'); };
        const createApplication = require('./dist/config/express');
        const start = require('./dist/server');
        assert.equal(typeof createApplication, 'function');
        assert.equal(typeof start, 'function');
        const app = createApplication(require('./test/support/authentication-config.cjs').applicationSettings({ JWT_SECRET: 'synthetic-test-secret-of-32-bytes!' }));
        assert.equal(typeof app, 'function');
        assert.equal(app.get('port'), undefined);
    `,
    ],
    { cwd: backendDirectory, env: {}, encoding: 'utf8', timeout: 10000 },
  );
  assert.equal(result.status, 0, result.stderr || result.error?.message);
});

// Isolated children stub all external startup effects and never read real .env.
function runEntryPoint({
  databaseFails = false,
  readinessFails = false,
  overrides = {},
  expectInvalid = false,
} = {}) {
  const fixtureDirectory = mkdtempSync(path.join(tmpdir(), 'unicon-startup-'));
  const fixturePath = path.join(fixtureDirectory, 'preload.cjs');
  const databasePath = path.join(backendDirectory, 'dist/config/db.js');
  const dotenvPath = require.resolve('dotenv');
  const fixture = `
        const assert = require('node:assert/strict');
        const { EventEmitter } = require('node:events');
        let dotenvLoaded = false;
        require(${JSON.stringify(dotenvPath)}).config = options => {
            assert.deepEqual(options, { quiet: true });
            dotenvLoaded = true;
            return {};
        };
        let databaseReady = false, readinessReady=false;
        require(${JSON.stringify(require.resolve('mongoose'))}).connection.close=async()=>{};
        require(${JSON.stringify(path.join(backendDirectory, 'dist/shared/database/authentication-storage.js'))}).verifyAuthenticationStorage=async()=>{
          assert.equal(databaseReady,true);
          if (${readinessFails}) throw new Error('sensitive-readiness-details-sentinel');
          readinessReady=true;
        };
        require.cache[${JSON.stringify(databasePath)}] = {
            exports: async config => {
                assert.equal(${expectInvalid}, false, 'Invalid config must never reach connector');
                assert.equal(dotenvLoaded, true);
                assert.deepEqual(config, {
                    MONGODB_URI: 'mongodb://test.invalid/unicon_test',
                    MONGODB_DATABASE_NAME: 'unicon_test'
                });
                await new Promise(resolve => setImmediate(resolve));
                if (${databaseFails}) throw new Error('sensitive-driver-details-sentinel');
                databaseReady = true;
            }
        };
        require('node:http').createServer = app => {
            assert.equal(${expectInvalid}, false, 'Invalid config must never open HTTP');
            assert.equal(databaseReady, true, 'HTTP creation must await the database');
            assert.equal(readinessReady,true,'HTTP must await read-only readiness');
            assert.equal(typeof app, 'function');
            assert.equal(app.get('port'), 4321);
            assert.equal(app.get('env'), 'test');
            assert.equal(app.get('trust proxy'), false);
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
    const env = { ...syntheticEnvironment, ...overrides };
    for (const key of Object.keys(env)) if (env[key] === undefined) delete env[key];
    return spawnSync(process.execPath, ['--require', fixturePath, 'dist/server.js'], {
      cwd: backendDirectory,
      env,
      encoding: 'utf8',
      timeout: 10000,
    });
  } finally {
    rmSync(fixtureDirectory, { recursive: true, force: true });
  }
}

test('entry point validates config and awaits database before its HTTP listener', () => {
  const result = runEntryPoint();
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  assert.match(result.stdout, /The app is running on http:\/\/localhost:4321/);
});

test('database startup failures exit unsuccessfully without exposing raw errors', () => {
  const result = runEntryPoint({ databaseFails: true });
  assert.equal(result.status, 1, result.stderr || result.error?.message);
  assert.match(
    result.stderr,
    /Server startup failed: Unable to initialize database or HTTP server/,
  );
  assert.doesNotMatch(
    result.stdout + result.stderr,
    /sensitive-driver-details-sentinel|The app is running/,
  );
});

for (const [label, overrides, expectedField] of [
  ['missing NODE_ENV', { NODE_ENV: undefined }, 'NODE_ENV'],
  [
    'production database in development',
    { NODE_ENV: 'development', MONGODB_DATABASE_NAME: 'unicon' },
    'MONGODB_DATABASE_NAME',
  ],
  [
    'URI database mismatch',
    { MONGODB_URI: 'mongodb://sensitive-user:sensitive-password@test.invalid/unicon' },
    'MONGODB_URI',
  ],
  ['missing OTP key ring', { OTP_KEYS_JSON: undefined }, 'OTP_KEYS_JSON'],
  ['invalid refresh key ring', { REFRESH_KEYS_JSON: '{bad' }, 'REFRESH_KEYS_JSON'],
  ['missing pseudonym key', { RATE_LIMIT_KEY: undefined }, 'RATE_LIMIT_KEY'],
  ['unsafe origin', { API_ORIGIN: 'http://untrusted.invalid' }, 'origins'],
  ['invalid port', { PORT: '65536' }, 'PORT'],
  ['short secret', { JWT_SECRET: 'sensitive-short-secret' }, 'JWT_SECRET'],
  [
    'legacy-only configuration',
    {
      MONGODB_URI: undefined,
      JWT_SECRET: undefined,
      ATLASDB: syntheticEnvironment.MONGODB_URI,
      SECRETKEY: syntheticEnvironment.JWT_SECRET,
    },
    'MONGODB_URI',
  ],
]) {
  test(`startup rejects ${label} before connector or HTTP initialization`, () => {
    const result = runEntryPoint({ overrides, expectInvalid: true });
    assert.equal(result.status, 1, result.stderr || result.error?.message);
    assert.match(result.stderr, /Server startup failed: Invalid environment configuration:/);
    assert.ok(result.stderr.includes(expectedField));
    assert.doesNotMatch(
      result.stdout + result.stderr,
      /Invalid config must never|sensitive-user|sensitive-password|sensitive-short-secret|startup-test-only-secret|The app is running/,
    );
  });
}

test('readiness failure prevents HTTP listening and emits no raw storage diagnostics', () => {
  const result = runEntryPoint({ readinessFails: true });
  assert.equal(result.status, 1);
  assert.doesNotMatch(
    result.stdout + result.stderr,
    /sensitive-readiness-details|The app is running/,
  );
});

test('read-only storage readiness failure prevents listen and redacts internal metadata details', () => {
  const result = runEntryPoint({ readinessFails: true });
  assert.equal(result.status, 1, result.stderr || result.error?.message);
  assert.match(
    result.stderr,
    /Server startup failed: Unable to initialize database or HTTP server/,
  );
  assert.doesNotMatch(
    result.stdout + result.stderr,
    /sensitive-readiness-details-sentinel|The app is running/,
  );
});

test('production application composition cannot select Fake Email even with an injected settings object', () => {
  const createApplication = require('../dist/config/express');
  const { applicationSettings } = require('./support/authentication-config.cjs');
  const settings = applicationSettings({ NODE_ENV: 'production' });
  assert.throws(() =>
    createApplication({
      ...settings,
      authentication: {
        ...settings.authentication,
        email: { ...settings.authentication.email, adapter: 'fake' },
      },
    }),
  );
});
