/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks guarded administrator CLI lifecycle and transaction outcomes without network access.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const { Types, mongo } = require('mongoose');
const { parseDatabaseSettings } = require('../dist/config/database-settings');
const { targetFingerprint } = require('../dist/operator/operator-target');
const {
  parseOperatorArguments,
  operatorInvocation,
} = require('../dist/operator/operator.validation');
const { runOperator } = require('../dist/operator/run');
const { applyUserAdministratorPromotion } = require('../dist/operator/users-grant-admin');
const { ApplicationError } = require('../dist/shared/errors');
const userId = 'abcdef000000000000000001';
const environment = {
  NODE_ENV: 'development',
  MONGODB_URI: 'mongodb://synthetic.invalid/unicon_dev',
  MONGODB_DATABASE_NAME: 'unicon_dev',
};
const pin = targetFingerprint(parseDatabaseSettings(environment));
const variables = { ...environment, OPERATOR_TARGETS_JSON: JSON.stringify({ development: pin }) };
const args = [
  'users:grant-admin',
  '--user-id',
  userId,
  '--environment',
  'development',
  '--expect-database',
  'unicon_dev',
  '--expect-target',
  pin,
];
function fake(outcome = { status: 'promoted', affectedId: userId }, overrides = {}) {
  const calls = [];
  return {
    calls,
    io: {
      readInput: async () => {
        throw new Error('Unexpected file read');
      },
      apply: async () => {
        throw new Error('Unexpected Institution write');
      },
      connect: async () => {
        calls.push('connect');
      },
      close: async () => {
        calls.push('close');
      },
      grantAdmin: async (id, env) => {
        calls.push([id, env]);
        return outcome;
      },
      ...overrides,
    },
  };
}
test('promotion strict flags canonicalize hexadecimal ID and preserve offline plan without I/O', async () => {
  const uppercase = args.map((value) => (value === userId ? value.toUpperCase() : value));
  assert.equal(parseOperatorArguments(uppercase)['user-id'], userId);
  assert.deepEqual(operatorInvocation(args), { command: 'users:grant-admin', watchdogMs: 35000 });
  assert.deepEqual(operatorInvocation([...args.slice(1), 'users:grant-admin']), {
    command: 'users:grant-admin',
    watchdogMs: 35000,
  });
  const { io, calls } = fake();
  const report = await runOperator(args, variables, io, 'synthetic-operation');
  assert.equal(report.audit.status, 'planned');
  assert.equal(report.audit.affectedId, undefined);
  assert.equal(report.exitCode, 0);
  assert.deepEqual(calls, []);
  for (const invalid of [
    args.filter((value, index) => index !== 1 && index !== 2),
    args.map((value) => (value === userId ? 'invalid' : value)),
    [...args, '--user-id', userId],
    [...args, '--input-file', 'private.json'],
    [...args, '--admin'],
    [...args, 'extra'],
    ['unknown', ...args.slice(1)],
    ['auth:indexes', ...args.slice(1)],
  ]) {
    assert.throws(
      () => parseOperatorArguments(invalid),
      (error) => error.code === 'OPERATOR_INVALID_INPUT',
    );
  }
});
test('promotion preserves independent target/environment/production denial before I/O', async () => {
  const { io, calls } = fake();
  for (const [flags, env] of [
    [[...args, '--apply'], { ...variables, OPERATOR_TARGETS_JSON: '{}' }],
    [[...args, '--apply'], { ...variables, MONGODB_DATABASE_NAME: 'unicon' }],
    [[...args, '--apply', '--allow-production'], variables],
    [args.map((value) => (value === pin ? `sha256:${'0'.repeat(64)}` : value)), variables],
  ])
    assert.equal((await runOperator(flags, env, io)).exitCode, 3);
  const production = {
    NODE_ENV: 'production',
    MONGODB_URI: 'mongodb://synthetic.invalid/unicon?tls=true',
    MONGODB_DATABASE_NAME: 'unicon',
  };
  const prodPin = targetFingerprint(parseDatabaseSettings(production));
  const env = { ...production, OPERATOR_TARGETS_JSON: JSON.stringify({ production: prodPin }) };
  const flags = args.map((value) =>
    value === 'development'
      ? 'production'
      : value === 'unicon_dev'
        ? 'unicon'
        : value === pin
          ? prodPin
          : value,
  );
  assert.equal((await runOperator([...flags, '--apply'], env, io)).exitCode, 3);
  assert.equal(
    (
      await runOperator(
        [...flags, '--apply', '--allow-production', '--confirm-target', pin],
        env,
        io,
      )
    ).exitCode,
    3,
  );
  assert.deepEqual(calls, []);
  assert.equal(
    (
      await runOperator(
        [...flags, '--apply', '--allow-production', '--confirm-target', prodPin],
        env,
        io,
      )
    ).audit.status,
    'promoted',
  );
});
test('promotion audits only confirmed matching identities and separates denial from uncertainty', async () => {
  for (const status of ['promoted', 'noop', 'denied']) {
    const { io, calls } = fake(status === 'denied' ? { status } : { status, affectedId: userId });
    const report = await runOperator([...args, '--apply'], variables, io, 'synthetic-operation');
    assert.equal(report.audit.status, status);
    assert.equal(report.audit.affectedId, status === 'denied' ? undefined : userId);
    assert.equal(report.exitCode, status === 'denied' ? 4 : 0);
    assert.deepEqual(calls, ['connect', [userId, 'development'], 'close']);
    assert.deepEqual(
      Object.keys(report.audit).sort(),
      [
        'operationId',
        'command',
        'environment',
        'targetFingerprint',
        'status',
        'code',
        ...(status === 'denied' ? [] : ['affectedId']),
      ].sort(),
    );
  }
  for (const outcome of [
    { status: 'promoted', affectedId: '000000000000000000000001' },
    { status: 'created', affectedId: userId },
    { status: 'noop' },
  ]) {
    const report = await runOperator([...args, '--apply'], variables, fake(outcome).io);
    assert.equal(report.audit.status, 'uncertain');
    assert.equal(report.audit.affectedId, undefined);
    assert.equal(report.exitCode, 75);
  }
  const report = await runOperator(
    [...args, '--apply'],
    variables,
    fake(undefined, {
      grantAdmin: async () => {
        throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
      },
    }).io,
  );
  assert.equal(report.audit.code, 'OPERATOR_UNCERTAIN');
  assert.equal(report.exitCode, 75);
  const cleanup = await runOperator(
    [...args, '--apply'],
    variables,
    fake(undefined, {
      close: async () => {
        throw new Error('private');
      },
    }).io,
  );
  assert.equal(cleanup.audit.status, 'promoted');
  assert.equal(cleanup.audit.affectedId, userId);
  assert.equal(cleanup.audit.code, 'OPERATOR_CLEANUP_FAILED');
});
test('promotion apply deadline retains 20-second budget and closes without false success', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const { io, calls } = fake(undefined, { grantAdmin: () => new Promise(() => {}) });
  const pending = runOperator([...args, '--apply'], variables, io);
  for (let index = 0; index < 10; index++) await Promise.resolve();
  context.mock.timers.tick(20000);
  const report = await pending;
  assert.equal(report.exitCode, 75);
  assert.equal(report.audit.affectedId, undefined);
  assert.deepEqual(calls, ['connect', 'close']);
});
function transactionFixture({
  changes = {},
  unknown = false,
  transientOnce = false,
  storage = false,
} = {}) {
  let active = false,
    work = 0,
    commits = 0,
    aborts = 0,
    fences = 0;
  const now = new Date('2030-01-01');
  const user = {
    _id: new Types.ObjectId(userId),
    email: 'synthetic@college.invalid',
    institutionId: new Types.ObjectId(),
    status: 'active',
    admin: false,
    emailVerifiedAt: new Date(0),
    onboardingCompletedAt: new Date(1),
    sessionMutationVersion: 1,
    ...changes,
  };
  const collection = {
    async findOne() {
      work++;
      if (storage) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
      return user;
    },
    async updateOne(_filter, update) {
      if (update.$inc) {
        fences++;
        return { modifiedCount: 1 };
      }
      assert.deepEqual(update.$set, { admin: true, updatedAt: now });
      return { modifiedCount: 1 };
    },
    aggregate() {
      return { toArray: async () => [{ ...user, sessionMutationVersion: 2, observedAt: now }] };
    },
  };
  const session = {
    startTransaction() {
      active = true;
    },
    inTransaction: () => active,
    async commitTransaction() {
      commits++;
      if (unknown || (transientOnce && commits === 1)) {
        const error = new mongo.MongoServerError({ code: 91, errmsg: 'synthetic private failure' });
        error.addErrorLabel(
          unknown ? 'UnknownTransactionCommitResult' : 'TransientTransactionError',
        );
        throw error;
      }
      active = false;
    },
    async abortTransaction() {
      aborts++;
      active = false;
    },
    async endSession() {},
  };
  return {
    connection: { startSession: async () => session, db: { collection: () => collection } },
    counts: () => ({ work, commits, aborts, fences }),
  };
}
test('adapter uses direct coordinator: confirmed denial aborts fence; storage and unknown commits never become denial', async () => {
  for (const changes of [
    { admin: 'false' },
    { email: 'UPPER@college.invalid' },
    { institutionId: '000000000000000000000001' },
    { emailVerifiedAt: '2030-01-01' },
    { emailVerifiedAt: new Date(-1) },
    { onboardingCompletedAt: null },
    { onboardingCompletedAt: new Date('2031-01-01') },
    { emailVerifiedAt: new Date(2) },
    { status: 'suspended' },
  ]) {
    const fixture = transactionFixture({ changes });
    assert.deepEqual(await applyUserAdministratorPromotion(fixture.connection, userId, 'test'), {
      status: 'denied',
    });
    assert.deepEqual(fixture.counts(), { work: 1, commits: 0, aborts: 1, fences: 1 });
  }
  for (const options of [{ storage: true }, { unknown: true }]) {
    const fixture = transactionFixture(options);
    await assert.rejects(
      applyUserAdministratorPromotion(fixture.connection, userId, 'test'),
      (error) => error.errorCode === 'AUTHENTICATION_UNAVAILABLE',
    );
    assert.equal(fixture.counts().work, 1);
    assert.equal(fixture.counts().commits, options.unknown ? 3 : 0);
  }
  const retry = transactionFixture({ transientOnce: true });
  assert.deepEqual(await applyUserAdministratorPromotion(retry.connection, userId, 'test'), {
    status: 'promoted',
    affectedId: userId,
  });
  assert.equal(retry.counts().work, 2);
  const noop = transactionFixture({ changes: { admin: true } });
  assert.deepEqual(await applyUserAdministratorPromotion(noop.connection, userId, 'test'), {
    status: 'noop',
    affectedId: userId,
  });
  assert.equal(noop.counts().commits, 1);
});
test('real CLI plan, apply and hard timeout retain command identity, budgets and import isolation', async (context) => {
  const { mkdtemp, writeFile, rm } = require('node:fs/promises');
  const { tmpdir } = require('node:os');
  const path = require('node:path');
  const { spawnSync } = require('node:child_process');
  const directory = await mkdtemp(path.join(tmpdir(), 'unicon-admin-cli-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const root = path.resolve(__dirname, '..');
  const preload = path.join(directory, 'preload.cjs');
  await writeFile(
    preload,
    `
    const mongoose=require(${JSON.stringify(require.resolve('mongoose'))});
    const dotenv=require(${JSON.stringify(require.resolve('dotenv'))});
    let loaded=false;
    dotenv.config=()=>{loaded=true;return {};};
    mongoose.connect=async()=>{if(!loaded)throw new Error('Early connect');mongoose.connection.name='unicon_dev';};
    mongoose.connection.close=async()=>{};
    require(${JSON.stringify(path.join(root, 'dist/operator/users-grant-admin.js'))}).applyUserAdministratorPromotion=async(_connection,id,environment)=>{
      if(environment!=='development')throw new Error('Wrong environment');
      if(process.env.SYNTHETIC_HARD==='yes')return new Promise(()=>{});
      return {status:'promoted',affectedId:id};
    };
    require(${JSON.stringify(path.join(root, 'dist/operator/run.js'))});
    if(loaded)throw new Error('Import loaded environment');
    delete require.cache[${JSON.stringify(path.join(root, 'dist/operator/run.js'))}];
    const timer=setTimeout;
    global.setTimeout=(callback,delay,...rest)=>timer(callback,process.env.SYNTHETIC_HARD==='yes'&&delay===35000?50:delay,...rest);
  `,
  );
  for (const [apply, hard, status, exit] of [
    [false, false, 'planned', 0],
    [true, false, 'promoted', 0],
    [true, true, 'uncertain', 75],
  ]) {
    const result = spawnSync(
      process.execPath,
      [
        '--require',
        path.join(root, 'test/support/no-network.cjs'),
        '--require',
        preload,
        'dist/operator/run.js',
        ...args.slice(1),
        ...(apply ? ['--apply'] : []),
        'users:grant-admin',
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
    assert.equal(result.stdout.trim().split('\n').length, 1);
    const audit = JSON.parse(result.stdout);
    assert.equal(audit.command, 'users:grant-admin');
    assert.equal(audit.status, status);
    assert.equal(audit.affectedId, status === 'promoted' ? userId : undefined);
    assert.equal(result.stdout.includes(environment.MONGODB_URI), false);
  }
});
