/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Rejects unsafe integration targets without Docker, network access or database operations.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const { image, label, databaseTarget, validateInspection } = require('./support/docker.cjs');

const runId = 'a'.repeat(16);
const run = {
  runId,
  name: `unicon-it-${runId}`,
  replicaSet: `unicon_rs_${runId}`,
  containerId: 'b'.repeat(64),
  imageId: `sha256:${'c'.repeat(64)}`,
  dockerHost: 'unix:///synthetic/docker.sock',
  port: 45678,
};
const testId = 'd'.repeat(12);
function inspection() {
  return {
    Id: run.containerId,
    Name: `/${run.name}`,
    Image: run.imageId,
    Config: {
      Image: image,
      Labels: { [label]: runId },
      Cmd: ['mongod', '--replSet', run.replicaSet],
    },
    State: { Running: true },
    HostConfig: { NetworkMode: 'bridge', Tmpfs: { '/data/db': 'rw', '/data/configdb': 'rw' } },
    Mounts: [],
    NetworkSettings: { Ports: { '27017/tcp': [{ HostIp: '127.0.0.1', HostPort: '45678' }] } },
  };
}

test('temporary database names and URI are generated only from strict run/test identifiers', () => {
  const target = databaseTarget(run, testId);
  assert.equal(target.databaseName, `unicon_it_${runId}_${testId}`);
  assert.equal(
    target.uri,
    `mongodb://127.0.0.1:45678/${target.databaseName}?replicaSet=${run.replicaSet}&directConnection=true`,
  );
  for (const name of [
    'unicon',
    'unicon_dev',
    'unicon_test',
    'admin',
    `unicon_it_${'e'.repeat(16)}_${testId}`,
  ]) {
    assert.throws(() => databaseTarget(run, testId, name), /target rejected/);
  }
  for (const change of [
    { dockerHost: 'tcp://remote.invalid:2375' },
    { runId: '../bad' },
    { containerId: '--all' },
    { name: 'existing-container' },
    { port: 0 },
    { port: '45678' },
  ]) {
    assert.throws(() => databaseTarget({ ...run, ...change }, testId), /target rejected/);
  }
  assert.throws(() => databaseTarget(run, '../bad'), /target rejected/);
});

test('ownership, running image, loopback mapping and disposable mounts are all required', () => {
  assert.doesNotThrow(() => validateInspection(run, inspection(), '127.0.0.1:45678'));
  const changes = [
    (info) => {
      info.Id = 'e'.repeat(64);
    },
    (info) => {
      info.Name = '/other';
    },
    (info) => {
      info.Config.Labels[label] = 'other';
    },
    (info) => {
      info.Image = `sha256:${'e'.repeat(64)}`;
    },
    (info) => {
      info.State.Running = false;
    },
    (info) => {
      info.NetworkSettings.Ports['27017/tcp'][0].HostIp = '0.0.0.0';
    },
    (info) => {
      info.NetworkSettings.Ports['27017/tcp'][0].HostPort = '27017';
    },
    (info) => {
      info.HostConfig.NetworkMode = 'host';
    },
    (info) => {
      info.Mounts = [{ Type: 'volume' }];
    },
    (info) => {
      delete info.HostConfig.Tmpfs['/data/db'];
    },
    (info) => {
      info.Config.Cmd = ['mongod'];
    },
  ];
  for (const change of changes) {
    const info = inspection();
    change(info);
    assert.throws(() => validateInspection(run, info, '127.0.0.1:45678'), /target rejected/);
  }
  assert.throws(() => validateInspection(run, inspection(), '127.0.0.1:45679'), /target rejected/);
});

test('database-free preload rejects real Mongoose and raw network attempts before sockets open', () => {
  const result = spawnSync(
    process.execPath,
    [
      '--require',
      resolve(__dirname, 'support/no-network.cjs'),
      '--eval',
      `
    const assert = require('node:assert/strict');
    const mongoose = require('mongoose');
    assert.throws(() => mongoose.connect('mongodb://127.0.0.1:1/unicon'), /disabled/);
    assert.throws(() => new mongoose.Mongoose().createConnection('mongodb://127.0.0.1:1/unicon_dev'), /disabled/);
    assert.throws(() => require('node:net').connect(1, '127.0.0.1'), /disabled/);
  `,
    ],
    { encoding: 'utf8', timeout: 5000, env: {} },
  );
  assert.equal(result.status, 0, result.stderr);
});

test('missing run and failed container verification prevent context connection and fixture execution', () => {
  for (const hasRun of [false, true]) {
    const result = spawnSync(
      process.execPath,
      [
        '--eval',
        `
      require('mongoose').connect = () => { throw new Error('CONNECT_ATTEMPT_SENTINEL'); };
      require('./test/support/docker.cjs').verifyContainer = () => { throw new Error('OWNERSHIP_REJECTED'); };
      require('./test/support/database.cjs').useTestDatabase();
      require('node:test')('fixtures never execute', () => { throw new Error('FIXTURE_EXECUTED_SENTINEL'); });
    `,
      ],
      {
        cwd: resolve(__dirname, '..'),
        encoding: 'utf8',
        timeout: 5000,
        env: {
          NODE_ENV: 'test',
          ...(hasRun ? { UNICON_INTEGRATION_RUN: JSON.stringify(run) } : {}),
          MONGODB_URI: 'mongodb+srv://application-environment.invalid/unicon',
          MONGODB_DATABASE_NAME: 'unicon',
        },
      },
    );
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout, hasRun ? /OWNERSHIP_REJECTED/ : /explicit run-owned Docker target/);
    assert.equal(result.stdout.includes('CONNECT_ATTEMPT_SENTINEL'), false);
    assert.equal(result.stdout.includes('FIXTURE_EXECUTED_SENTINEL'), false);
    assert.equal(result.stdout.includes('application-environment.invalid'), false);
  }
});

test('integration CLI rejects arbitrary paths and missing Docker without an environment fallback', () => {
  const script = resolve(__dirname, '../scripts/test-integration.cjs');
  for (const args of [
    ['../support/isolation-worker.cjs'],
    ['--test-isolation=none'],
    ['http-dto.test.cjs', 'http-dto.test.cjs'],
    [],
  ]) {
    const result = spawnSync(process.execPath, [script, ...args], {
      encoding: 'utf8',
      timeout: 5000,
      env: {
        PATH: '/nonexistent',
        MONGODB_URI: 'mongodb+srv://forbidden-environment.invalid/unicon',
      },
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(
      result.stderr,
      args.length
        ? /Select only unique integration test basenames/
        : /Integration Docker operation failed/,
    );
    assert.equal(result.stderr.includes('forbidden-environment.invalid'), false);
    assert.equal(result.stdout.includes('Integration container'), false);
  }
});
