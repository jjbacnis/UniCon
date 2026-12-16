/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Rejects borrowed targets and ownership/topology mismatches without opening sockets or deleting data.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const { workerTarget, verifyBorrowedDatabase } = require('./support/owned-app-worker.cjs');
const run = {
  runId: 'a'.repeat(16),
  name: `unicon-it-${'a'.repeat(16)}`,
  replicaSet: `unicon_rs_${'a'.repeat(16)}`,
  containerId: 'b'.repeat(64),
  imageId: `sha256:${'c'.repeat(64)}`,
  dockerHost: 'unix:///synthetic/docker.sock',
  port: 45678,
};
const testId = 'd'.repeat(12);
const input = { run, testId, jwtSecret: 'e'.repeat(64) };
test('worker input cannot supply a URI, arbitrary database, production environment or foreign run', () => {
  const target = workerTarget(input);
  assert.equal(target.databaseName, `unicon_it_${run.runId}_${testId}`);
  for (const value of [
    undefined,
    { ...input, uri: 'mongodb://forbidden.invalid/unicon' },
    { ...input, databaseName: 'unicon' },
    { ...input, environment: 'production' },
    { ...input, jwtSecret: '' },
    { ...input, testId: '../bad' },
    { ...input, run: { ...run, dockerHost: 'tcp://remote.invalid:2375' } },
  ])
    assert.throws(() => workerTarget(value));
});
test('borrowed connection must match derived name, current replica set and exact existing owner marker', async () => {
  const databaseName = workerTarget(input).databaseName;
  function connection({
    name = databaseName,
    dbName = databaseName,
    replicaSet = run.replicaSet,
    primary = true,
    owner = { runId: run.runId, testId },
  } = {}) {
    return {
      name,
      db: {
        databaseName: dbName,
        admin: () => ({
          command: async () => ({ setName: replicaSet, isWritablePrimary: primary }),
        }),
        collection: (name) => {
          assert.equal(name, '_unicon_test_owner');
          return { findOne: async () => owner };
        },
        dropDatabase: () => assert.fail('Borrowers cannot delete databases'),
      },
    };
  }
  await verifyBorrowedDatabase(connection(), run, testId);
  for (const changes of [
    { name: 'unicon_test' },
    { dbName: 'unicon' },
    { replicaSet: 'other' },
    { primary: false },
    { owner: null },
    { owner: { runId: 'f'.repeat(16), testId } },
    { owner: { runId: run.runId, testId: 'f'.repeat(12) } },
  ])
    await assert.rejects(verifyBorrowedDatabase(connection(changes), run, testId));
});
