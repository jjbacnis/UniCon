/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Reopens only a verified parent-owned limiter database in a fresh process; never owns cleanup.
 */
const mongoose = require('mongoose');
const { databaseTarget, verifyContainer } = require('./docker.cjs');
const { createRateLimitService } = require('../../dist/shared/rate-limit/rate-limit.service');

async function main() {
  if (process.env.NODE_ENV !== 'test' || !process.env.UNICON_INTEGRATION_RUN)
    throw new Error('Test context required');
  const run = JSON.parse(process.env.UNICON_INTEGRATION_RUN);
  const databaseName = process.argv[2];
  const testId = databaseName?.split('_').at(-1);
  const target = databaseTarget(run, testId, databaseName);
  verifyContainer(run);
  await mongoose.connect(target.uri, {
    dbName: target.databaseName,
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 3000,
    connectTimeoutMS: 3000,
    socketTimeoutMS: 3000,
    maxPoolSize: 2,
  });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  const owner = await mongoose.connection.db
    .collection('_unicon_test_owner')
    .findOne({ _id: 'owner' });
  if (
    hello.setName !== run.replicaSet ||
    !hello.isWritablePrimary ||
    owner?.runId !== run.runId ||
    owner?.testId !== testId
  )
    throw new Error('Unexpected test owner');
  const service = createRateLimitService({
    connection: mongoose.connection,
    environment: 'test',
    pseudonymKey: 'synthetic-rate-key-only-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    testClock: () => new Date('2035-01-01T00:00:00Z'),
  });
  const result = await service.reserve([
    {
      policy: {
        id: 'process.persistence',
        algorithm: 'gcra',
        requests: 1,
        periodMs: 1000,
        burst: 1,
      },
      subject: { kind: 'global', value: 'application' },
    },
  ]);
  process.stdout.write(JSON.stringify(result) + '\n');
}
main()
  .catch(() => {
    process.stderr.write('Guarded limiter worker failed\n');
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await mongoose.disconnect();
    } catch {
      process.exitCode = 1;
    }
  });
