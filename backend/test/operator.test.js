/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks operator flags, target pins, bounded files and safe lifecycle without real database access.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const { mkdtemp, writeFile, symlink, mkdir, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parseDatabaseSettings } = require('../dist/config/database-settings');
const { targetFingerprint, verifyTargetRegistry } = require('../dist/operator/operator-target');
const {
  parseOperatorArguments,
  readInstitutionInput,
} = require('../dist/operator/operator.validation');
const { runOperator } = require('../dist/operator/run');
const input = {
  name: 'Synthetic College',
  shortName: 'Synthetic',
  slug: 'synthetic-college',
  emailDomains: ['synthetic.invalid'],
  registrationEnabled: false,
};
const environment = {
  NODE_ENV: 'development',
  MONGODB_URI: 'mongodb://synthetic.invalid/unicon_dev',
  MONGODB_DATABASE_NAME: 'unicon_dev',
};
const pin = targetFingerprint(parseDatabaseSettings(environment));
const variables = { ...environment, OPERATOR_TARGETS_JSON: JSON.stringify({ development: pin }) };
const args = [
  'institutions:create',
  '--input-file',
  'synthetic.json',
  '--environment',
  'development',
  '--expect-database',
  'unicon_dev',
  '--expect-target',
  pin,
];
function fake(overrides = {}) {
  const calls = [];
  return {
    calls,
    io: {
      readInput: async () => {
        calls.push('read');
        return input;
      },
      connect: async () => {
        calls.push('connect');
      },
      apply: async () => {
        calls.push('apply');
        return { status: 'created', affectedId: '000000000000000000000001' };
      },
      close: async () => {
        calls.push('close');
      },
      ...overrides,
    },
  };
}
function denied(error) {
  return error.code === 'OPERATOR_INVALID_INPUT' || error.code === 'OPERATOR_TARGET_DENIED';
}

test('operator database parser needs no auth secrets and preserves strict environment/URI mapping', () => {
  assert.deepEqual(parseDatabaseSettings(environment), environment);
  for (const changes of [
    { NODE_ENV: 'staging' },
    { NODE_ENV: 'test' },
    { MONGODB_URI: 'mongodb://synthetic.invalid/unicon' },
    { MONGODB_DATABASE_NAME: 'unicon_it_arbitrary' },
    { MONGODB_URI: 'https://synthetic.invalid' },
  ]) {
    assert.throws(() => parseDatabaseSettings({ ...environment, ...changes }));
  }
});

test('fingerprint is independent of credentials and normalizes seed order, case and default ports', () => {
  const make = (uri) =>
    targetFingerprint(parseDatabaseSettings({ ...environment, MONGODB_URI: uri }));
  const first = make(
    'mongodb://one.invalid,two.invalid/unicon_dev?replicaSet=synthetic&authSource=admin',
  );
  assert.equal(
    first,
    make(
      'mongodb://synthetic-user:synthetic-secret@TWO.INVALID:27017,ONE.INVALID/unicon_dev?authSource=admin&replicaSet=synthetic',
    ),
  );
  for (const uri of [
    'mongodb://one.invalid,three.invalid/unicon_dev?replicaSet=synthetic&authSource=admin',
    'mongodb://one.invalid:27018,two.invalid/unicon_dev?replicaSet=synthetic&authSource=admin',
    'mongodb://one.invalid,two.invalid/unicon_dev?replicaSet=different&authSource=admin',
  ]) {
    assert.notEqual(make(uri), first);
  }
  assert.equal(make('mongodb://[::1]/unicon_dev'), make('mongodb://[::1]:27017/unicon_dev'));
  const production = {
    NODE_ENV: 'production',
    MONGODB_DATABASE_NAME: 'unicon',
    MONGODB_URI: 'mongodb+srv://cluster.invalid/unicon',
  };
  assert.match(targetFingerprint(parseDatabaseSettings(production)), /^sha256:[a-f0-9]{64}$/);
  assert.throws(
    () =>
      targetFingerprint(
        parseDatabaseSettings({ ...production, MONGODB_URI: 'mongodb://cluster.invalid/unicon' }),
      ),
    denied,
  );
});

test('operator rejects unsafe/ambiguous URI options and never includes raw target data in errors', () => {
  for (const tail of [
    '?tls=false&TLS=true',
    '?ssl=true&tls=true',
    '?tlsAllowInvalidCertificates=true',
    '?w=0',
    '?unknown=secret',
    '?authSource=admin;tls=false',
    '?directConnection=TRUE',
    '?loadBalanced=true&replicaSet=x',
  ]) {
    assert.throws(
      () =>
        targetFingerprint(
          parseDatabaseSettings({ ...environment, MONGODB_URI: environment.MONGODB_URI + tail }),
        ),
      denied,
    );
  }
  assert.throws(
    () =>
      targetFingerprint(
        parseDatabaseSettings({
          ...environment,
          MONGODB_URI: 'mongodb://synthetic.invalid:0/unicon_dev',
        }),
      ),
    denied,
  );
  assert.throws(
    () =>
      targetFingerprint(
        parseDatabaseSettings({
          ...environment,
          MONGODB_URI: 'mongodb://synthetic.invalid /unicon_dev',
        }),
      ),
    denied,
  );
});

test('target registry is independent, strict and must match both current target and invocation', () => {
  assert.equal(verifyTargetRegistry(environment, variables.OPERATOR_TARGETS_JSON, pin), pin);
  for (const registry of [
    undefined,
    '{}',
    'invalid',
    JSON.stringify({ development: 'sha256:' + '0'.repeat(64) }),
    JSON.stringify({ development: pin, unknown: pin }),
  ]) {
    assert.throws(() => verifyTargetRegistry(environment, registry, pin), denied);
  }
  assert.throws(
    () =>
      verifyTargetRegistry(
        environment,
        variables.OPERATOR_TARGETS_JSON,
        'sha256:' + '0'.repeat(64),
      ),
    denied,
  );
});

test('strict CLI rejects unknown commands/flags, repeated flags, missing values and unsafe arguments', () => {
  assert.equal(parseOperatorArguments(args).apply, false);
  for (const candidate of [
    [],
    ['users:grant-admin', ...args.slice(1)],
    [...args, '--unknown'],
    [...args, '--apply', '--apply'],
    [...args, '--environment', 'development'],
    [...args, '--apply=false'],
    [...args, 'extra'],
    [...args, '--input-file'],
    [...args, '--input-file', 'bad\nfile'],
    [...args, '--user-id', 'invalid-id'],
  ]) {
    assert.throws(() => parseOperatorArguments(candidate), denied);
  }
});

test('bounded input accepts only valid UTF-8 regular JSON files with strict Institution validation', async (context) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'unicon-operator-input-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'input.json');
  await writeFile(file, JSON.stringify(input));
  assert.deepEqual(await readInstitutionInput(file), input);
  const linked = path.join(directory, 'link.json');
  await symlink(file, linked);
  await assert.rejects(readInstitutionInput(linked), denied);
  const folder = path.join(directory, 'folder');
  await mkdir(folder);
  await assert.rejects(readInstitutionInput(folder), denied);
  for (const content of [
    '{broken',
    ' '.repeat(16385),
    JSON.stringify({ ...input, admin: true }),
    JSON.stringify({ ...input, emailDomains: ['synthetic.invalid', 'SYNTHETIC.INVALID'] }),
    Buffer.from([0xff, 0xfe]),
  ]) {
    await writeFile(file, content);
    await assert.rejects(readInstitutionInput(file), denied);
  }
  await assert.rejects(readInstitutionInput(path.join(directory, 'absent.json')), denied);
});

test('offline plan validates normalized input without connection, apply or cleanup', async () => {
  const { io, calls } = fake({
    readInput: async () => ({ ...input, slug: ' SYNTHETIC-COLLEGE ' }),
  });
  const result = await runOperator(args, variables, io);
  assert.equal(result.exitCode, 0);
  assert.equal(result.audit.status, 'planned');
  assert.deepEqual(calls, []);
  assert.deepEqual(
    Object.keys(result.audit).sort(),
    ['operationId', 'command', 'environment', 'targetFingerprint', 'status', 'code'].sort(),
  );
  const serialized = JSON.stringify(result.audit);
  for (const forbidden of [
    'synthetic.invalid',
    'Synthetic College',
    'MONGODB_URI',
    'synthetic.json',
  ])
    assert.equal(serialized.includes(forbidden), false);
});

test('all target/environment/production checks fail before file I/O or connection', async () => {
  for (const [candidateArgs, candidateVariables] of [
    [args, { ...variables, NODE_ENV: 'production' }],
    [args, { ...variables, MONGODB_DATABASE_NAME: 'unicon' }],
    [args, { ...variables, OPERATOR_TARGETS_JSON: '{}' }],
    [[...args, '--allow-production'], variables],
    [[...args.slice(0, -1), 'sha256:' + '0'.repeat(64)], variables],
  ]) {
    const { io, calls } = fake();
    const result = await runOperator(candidateArgs, candidateVariables, io);
    assert.equal(result.exitCode, 3);
    assert.deepEqual(calls, []);
  }
  const production = {
    NODE_ENV: 'production',
    MONGODB_DATABASE_NAME: 'unicon',
    MONGODB_URI: 'mongodb+srv://cluster.invalid/unicon',
  };
  const fingerprint = targetFingerprint(parseDatabaseSettings(production));
  const prodVars = {
    ...production,
    OPERATOR_TARGETS_JSON: JSON.stringify({ production: fingerprint }),
  };
  const prodArgs = [
    'institutions:create',
    '--input-file',
    'synthetic.json',
    '--environment',
    'production',
    '--expect-database',
    'unicon',
    '--expect-target',
    fingerprint,
  ];
  for (const suffix of [
    ['--apply'],
    ['--apply', '--allow-production'],
    ['--apply', '--allow-production', '--confirm-target', pin],
  ]) {
    const { io, calls } = fake();
    assert.equal((await runOperator([...prodArgs, ...suffix], prodVars, io)).exitCode, 3);
    assert.deepEqual(calls, []);
  }
  // Production lifecycle is mocked only; no production connection is made.
  const { io, calls } = fake();
  assert.equal(
    (
      await runOperator(
        [...prodArgs, '--apply', '--allow-production', '--confirm-target', fingerprint],
        prodVars,
        io,
      )
    ).exitCode,
    0,
  );
  assert.deepEqual(calls, ['read', 'connect', 'apply', 'close']);
});

test('apply returns safe created/noop/conflict outcomes after closing its connection', async () => {
  for (const status of ['created', 'noop', 'conflict']) {
    const { io, calls } = fake({
      apply: async (value) => {
        assert.deepEqual(value, input);
        return status === 'conflict'
          ? { status }
          : { status, affectedId: '000000000000000000000001' };
      },
    });
    const result = await runOperator([...args, '--apply'], variables, io);
    assert.equal(result.audit.status, status);
    assert.equal(result.exitCode, status === 'conflict' ? 4 : 0);
    assert.deepEqual(calls, ['read', 'connect', 'close']);
  }
});

test('invalid data/connection failure never applies; ambiguous mutation never claims success', async () => {
  const raw = new Error('sensitive-synthetic-credential-sentinel');
  for (const [overrides, expected, exit] of [
    [{ readInput: async () => ({ ...input, admin: true }) }, 'denied', 2],
    [
      {
        connect: async () => {
          throw raw;
        },
      },
      'denied',
      1,
    ],
    [
      {
        apply: async () => {
          throw raw;
        },
      },
      'uncertain',
      75,
    ],
  ]) {
    const { io, calls } = fake(overrides);
    const result = await runOperator([...args, '--apply'], variables, io);
    assert.equal(result.audit.status, expected);
    assert.equal(result.exitCode, exit);
    assert.equal(JSON.stringify(result).includes(raw.message), false);
    if (exit === 2) assert.deepEqual(calls, []);
    if (exit === 1) assert.deepEqual(calls, ['read', 'close']);
  }
  const { io } = fake({
    close: async () => {
      throw raw;
    },
  });
  const result = await runOperator([...args, '--apply'], variables, io);
  assert.equal(result.audit.status, 'created');
  assert.equal(result.audit.code, 'OPERATOR_CLEANUP_FAILED');
  assert.equal(result.exitCode, 1);
});

test('operator modules import without dotenv, Express, server startup or database access', () => {
  const result = spawnSync(
    process.execPath,
    [
      '--eval',
      `
    const assert = require('node:assert/strict');
    require('dotenv').config = () => { throw new Error('dotenv called on import'); };
    require('mongoose').connect = () => { throw new Error('database called on import'); };
    require('node:http').createServer = () => { throw new Error('HTTP startup'); };
    const { runOperator } = require('./dist/operator/run');
    assert.equal(typeof runOperator, 'function');
    assert.equal(require.cache[require.resolve('express')], undefined);
    assert.equal(require.cache[require.resolve('./dist/server')], undefined);
  `,
    ],
    { cwd: path.resolve(__dirname, '..'), env: {}, encoding: 'utf8', timeout: 10000 },
  );
  assert.equal(result.status, 0, result.stderr);
});

test('connection and cleanup deadlines terminate safely without issuing a false success', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const never = () => new Promise(() => {});
  const first = fake({ connect: never });
  const pending = runOperator([...args, '--apply'], variables, first.io);
  await new Promise((resolve) => setImmediate(resolve));
  context.mock.timers.tick(6000);
  const denied = await pending;
  assert.equal(denied.audit.status, 'denied');
  assert.equal(denied.exitCode, 1);
  assert.deepEqual(first.calls, ['read', 'close']);
  const second = fake({ apply: never });
  const mutation = runOperator([...args, '--apply'], variables, second.io);
  await new Promise((resolve) => setImmediate(resolve));
  context.mock.timers.tick(20000);
  const uncertain = await mutation;
  assert.equal(uncertain.audit.status, 'uncertain');
  assert.equal(uncertain.exitCode, 75);
  const third = fake({ close: never });
  const cleanup = runOperator([...args, '--apply'], variables, third.io);
  await new Promise((resolve) => setImmediate(resolve));
  context.mock.timers.tick(5000);
  const acknowledged = await cleanup;
  assert.equal(acknowledged.audit.status, 'created');
  assert.equal(acknowledged.audit.code, 'OPERATOR_CLEANUP_FAILED');
});

test('real CLI emits exactly one safe JSON outcome; apply connector is mocked and dotenv never reads a real file', async (context) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'unicon-operator-cli-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const inputFile = path.join(directory, 'institution.json');
  const preload = path.join(directory, 'preload.cjs');
  const root = path.resolve(__dirname, '..');
  await writeFile(inputFile, JSON.stringify(input));
  await writeFile(
    preload,
    `
    const assert = require('node:assert/strict');
    const mongoose = require(${JSON.stringify(require.resolve('mongoose'))});
    require(${JSON.stringify(require.resolve('dotenv'))}).config = options => {
      assert.deepEqual(options, { quiet: true }); return {};
    };
    mongoose.connect = async (uri, options) => {
      assert.equal(uri, ${JSON.stringify(environment.MONGODB_URI)});
      assert.equal(options.dbName, 'unicon_dev');
      assert.equal(options.autoIndex, false);
      assert.equal(options.writeConcern.w, 'majority');
      mongoose.connection.name = 'unicon_dev';
    };
    mongoose.connection.close = async () => {};
    require(${JSON.stringify(path.join(root, 'dist/operator/institutions-create.js'))}).applyInstitutionCreation = async value => {
      assert.equal(value.slug, 'synthetic-college');
      return { status: 'created', affectedId: '000000000000000000000001' };
    };
  `,
  );
  const command = [...args];
  command[2] = inputFile;
  for (const [extra, status, exit] of [
    [[], 'planned', 0],
    [['--apply'], 'created', 0],
    [['--unknown'], 'denied', 2],
  ]) {
    const result = spawnSync(
      process.execPath,
      [
        '--require',
        path.join(root, 'test/support/no-network.cjs'),
        '--require',
        preload,
        'dist/operator/run.js',
        ...command,
        ...extra,
      ],
      {
        cwd: root,
        env: variables,
        encoding: 'utf8',
        timeout: 10000,
      },
    );
    assert.equal(result.status, exit, result.stderr);
    assert.equal(result.stderr, '');
    const lines = result.stdout.trim().split('\n');
    assert.equal(lines.length, 1);
    assert.equal(JSON.parse(lines[0]).status, status);
    for (const value of [input.name, input.emailDomains[0], environment.MONGODB_URI, inputFile])
      assert.equal(result.stdout.includes(value), false);
  }
});

test('default connector refuses an existing connection without closing or taking ownership of it', async (context) => {
  const mongoose = require('mongoose');
  const directory = await mkdtemp(path.join(tmpdir(), 'unicon-operator-ownership-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'input.json');
  await writeFile(file, JSON.stringify(input));
  const stateDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => 1 });
  context.after(() => {
    if (stateDescriptor) Object.defineProperty(mongoose.connection, 'readyState', stateDescriptor);
    else delete mongoose.connection.readyState;
  });
  const close = context.mock.method(mongoose.connection, 'close', async () => {});
  const command = [...args];
  command[2] = file;
  const result = await runOperator([...command, '--apply'], variables);
  assert.equal(result.audit.status, 'denied');
  assert.equal(result.audit.code, 'OPERATOR_UNAVAILABLE');
  assert.equal(close.mock.callCount(), 0);
});

test('apply refuses absent, partial, sparse, nonunique or incompatible actual indexes before any lookup/insert', async (context) => {
  const Institution = require('../dist/modules/institutions/institutions.model');
  const { applyInstitutionCreation } = require('../dist/operator/institutions-create');
  context.mock.method(Institution, 'createCollection', async () => {});
  context.mock.method(Institution, 'createIndexes', async () => {});
  const lookup = context.mock.method(Institution, 'findOne', () => {
    throw new Error('Unexpected lookup');
  });
  const valid = { name: 'institution_domain_unique', key: { emailDomains: 1 }, unique: true };
  for (const actual of [
    undefined,
    { ...valid, unique: false },
    { ...valid, sparse: true },
    { ...valid, partialFilterExpression: { registrationEnabled: true } },
    { ...valid, collation: { locale: 'en' } },
    { ...valid, key: { emailDomains: 1, registrationEnabled: 1 } },
  ]) {
    context.mock.method(Institution, 'listIndexes', async () => [
      { name: 'institution_slug_unique', key: { slug: 1 }, unique: true },
      ...(actual ? [actual] : []),
    ]);
    await assert.rejects(
      applyInstitutionCreation(input),
      /Required Institution indexes unavailable/,
    );
  }
  assert.equal(lookup.mock.callCount(), 0);
});
