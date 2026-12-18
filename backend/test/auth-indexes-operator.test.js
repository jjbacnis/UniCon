/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies command-specific guards, budgets, audit and real CLI timeout identity with mocked I/O only.
 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { runOperator } = require('../dist/operator/run');
const {
  parseOperatorArguments,
  operatorInvocation,
} = require('../dist/operator/operator.validation');
const { parseDatabaseSettings } = require('../dist/config/database-settings');
const { targetFingerprint } = require('../dist/operator/operator-target');
const environment = {
  NODE_ENV: 'development',
  MONGODB_URI: 'mongodb://synthetic.invalid/unicon_dev',
  MONGODB_DATABASE_NAME: 'unicon_dev',
};
const pin = targetFingerprint(parseDatabaseSettings(environment));
const variables = { ...environment, OPERATOR_TARGETS_JSON: JSON.stringify({ development: pin }) };
const args = [
  'auth:indexes',
  '--environment',
  'development',
  '--expect-database',
  'unicon_dev',
  '--expect-target',
  pin,
];
function fixture(values = {}) {
  const calls = [];
  return {
    calls,
    io: {
      readInput: async () => {
        calls.push('read');
        throw Error('Unexpected input');
      },
      connect: async () => {
        calls.push('connect');
      },
      apply: async () => {
        calls.push('institution');
        throw Error('Unexpected command');
      },
      applyIndexes: async () => {
        calls.push('indexes');
        return { status: 'ready' };
      },
      close: async () => {
        calls.push('close');
      },
      ...values,
    },
  };
}
test('strict indexes command has no input file or arbitrary inventory, existing command budgets are preserved', () => {
  assert.equal(parseOperatorArguments(args).command, 'auth:indexes');
  assert.deepEqual(operatorInvocation([...args.slice(1), 'auth:indexes']), {
    command: 'auth:indexes',
    watchdogMs: 75000,
  });
  assert.equal(parseOperatorArguments(args).apply, false);
  for (const extra of [
    ['--input-file', 'ignored.json'],
    ['--collection', 'users'],
    ['--drop'],
    ['--apply', '--apply'],
  ])
    assert.throws(() => parseOperatorArguments([...args, ...extra]));
  assert.deepEqual(operatorInvocation(args), { command: 'auth:indexes', watchdogMs: 75000 });
  assert.deepEqual(operatorInvocation(['institutions:create']), {
    command: 'institutions:create',
    watchdogMs: 35000,
  });
  assert.equal(operatorInvocation(['sensitive-untrusted-command']).command, 'operator');
});
test('offline plan validates target but never reads a file or connects; all target failures precede I/O', async () => {
  const f = fixture(),
    result = await runOperator(args, variables, f.io);
  assert.equal(result.exitCode, 0);
  assert.equal(result.audit.command, 'auth:indexes');
  assert.equal(result.audit.status, 'planned');
  assert.equal(result.audit.affectedId, undefined);
  assert.deepEqual(f.calls, []);
  for (const values of [
    { ...variables, MONGODB_DATABASE_NAME: 'unicon' },
    { ...variables, OPERATOR_TARGETS_JSON: '{}' },
  ]) {
    const f = fixture(),
      reply = await runOperator([...args, '--apply'], values, f.io);
    assert.equal(reply.exitCode, 3);
    assert.deepEqual(f.calls, []);
    assert.equal(reply.audit.command, 'auth:indexes');
  }
});
test('apply ready/conflict/unknown/cleanup outcomes have command-specific safe audit with no invented affected ID', async () => {
  for (const mode of ['ready', 'conflict', 'unknown', 'cleanup']) {
    const f = fixture({
      applyIndexes: async () => {
        f.calls.push('indexes');
        if (mode === 'unknown') throw Error('private-URI');
        return {
          status: mode === 'conflict' ? 'conflict' : 'ready',
          affectedId: 'must-not-be-copied',
        };
      },
      close: async () => {
        f.calls.push('close');
        if (mode === 'cleanup') throw Error('private-close');
      },
    });
    const reply = await runOperator([...args, '--apply'], variables, f.io);
    assert.equal(reply.audit.command, 'auth:indexes');
    assert.equal(reply.audit.affectedId, undefined);
    assert.equal(
      reply.audit.status,
      mode === 'unknown' ? 'uncertain' : mode === 'conflict' ? 'conflict' : 'ready',
    );
    assert.equal(
      reply.exitCode,
      mode === 'unknown' ? 75 : mode === 'conflict' ? 4 : mode === 'cleanup' ? 1 : 0,
    );
    assert.equal(JSON.stringify(reply).includes('private-'), false);
    assert.deepEqual(f.calls, ['connect', 'indexes', 'close']);
  }
});
test('production apply still needs registry pin and explicit confirmation, offline production plan does not connect', async () => {
  const settings = {
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb+srv://synthetic.invalid/unicon',
      MONGODB_DATABASE_NAME: 'unicon',
    },
    productionPin = targetFingerprint(parseDatabaseSettings(settings)),
    vars = { ...settings, OPERATOR_TARGETS_JSON: JSON.stringify({ production: productionPin }) };
  const command = [
    'auth:indexes',
    '--environment',
    'production',
    '--expect-database',
    'unicon',
    '--expect-target',
    productionPin,
  ];
  for (const extra of [
    [],
    ['--apply'],
    ['--apply', '--allow-production', '--confirm-target', productionPin],
  ]) {
    const f = fixture(),
      reply = await runOperator([...command, ...extra], vars, f.io);
    assert.equal(reply.exitCode, extra.length === 1 ? 3 : 0);
    assert.equal(f.calls.includes('connect'), extra.length > 1);
  }
});
test('60-second apply deadline reports uncertainty, not ready or rollback, and closes the owned connection', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  let entered;
  const started = new Promise((resolve) => {
      entered = resolve;
    }),
    f = fixture({
      applyIndexes: () => {
        entered();
        return new Promise(() => {});
      },
    });
  const pending = runOperator([...args, '--apply'], variables, f.io);
  await started;
  context.mock.timers.tick(60000);
  const reply = await pending;
  assert.equal(reply.exitCode, 75);
  assert.equal(reply.audit.command, 'auth:indexes');
  assert.equal(reply.audit.status, 'uncertain');
  assert.equal(reply.audit.affectedId, undefined);
  assert.equal(f.calls.at(-1), 'close');
});

test('real CLI plan/apply/hard-timeout audit identifies auth:indexes without reading dotenv or using the network', async (context) => {
  const { mkdtemp, writeFile, rm } = require('node:fs/promises'),
    { tmpdir } = require('node:os'),
    path = require('node:path'),
    { spawnSync } = require('node:child_process');
  const directory = await mkdtemp(path.join(tmpdir(), 'unicon-index-cli-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const root = path.resolve(__dirname, '..'),
    preload = path.join(directory, 'preload.cjs');
  await writeFile(
    preload,
    `
    const mongoose=require(${JSON.stringify(require.resolve('mongoose'))});
    require(${JSON.stringify(require.resolve('dotenv'))}).config=()=>({});
    mongoose.connect=async()=>{mongoose.connection.name='unicon_dev';};
    mongoose.connection.close=async()=>{};
    require(${JSON.stringify(path.join(root, 'dist/operator/auth-indexes.js'))}).applyAuthenticationIndexes=async()=>{
      if(process.env.SYNTHETIC_HARD==='yes')return new Promise(()=>{});
      return {status:'ready'};
    };
    const timer=setTimeout;
    global.setTimeout=(callback,delay,...rest)=>timer(callback,process.env.SYNTHETIC_HARD==='yes' && delay===75000?50:delay,...rest);
  `,
  );
  for (const [extra, hard, status, exit] of [
    [[], false, 'planned', 0],
    [['--apply'], false, 'ready', 0],
    [['--apply'], true, 'uncertain', 75],
  ]) {
    const result = spawnSync(
      process.execPath,
      [
        '--require',
        path.join(root, 'test/support/no-network.cjs'),
        '--require',
        preload,
        'dist/operator/run.js',
        ...(hard ? [...args.slice(1), ...extra, 'auth:indexes'] : [...args, ...extra]),
      ],
      {
        cwd: root,
        env: { ...variables, SYNTHETIC_HARD: hard ? 'yes' : 'no' },
        encoding: 'utf8',
        timeout: 10000,
      },
    );
    assert.equal(result.status, exit, result.stderr);
    assert.equal(result.stderr, '');
    const lines = result.stdout.trim().split('\n');
    assert.equal(lines.length, 1);
    const audit = JSON.parse(lines[0]);
    assert.equal(audit.command, 'auth:indexes');
    assert.equal(audit.status, status);
    assert.equal(audit.affectedId, undefined);
    assert.equal(result.stdout.includes(environment.MONGODB_URI), false);
  }
});
