/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Borrows one verified parent-owned test database; never provisions or deletes storage.
 */
const mongoose = require('mongoose');
const { databaseTarget, verifyContainer } = require('./docker.cjs');
const { applicationSettings } = require('./authentication-config.cjs');
const {
  verifyAuthenticationStorage,
} = require('../../dist/shared/database/authentication-storage');
const createApplication = require('../../dist/config/express');

function workerTarget(input) {
  if (
    !input ||
    Object.keys(input).sort().join(',') !== 'jwtSecret,run,testId' ||
    typeof input.jwtSecret !== 'string' ||
    !/^[a-f0-9]{64}$/.test(input.jwtSecret)
  )
    throw new Error('Invalid owned worker input');
  return databaseTarget(input.run, input.testId);
}
async function verifyBorrowedDatabase(connection, run, testId) {
  databaseTarget(run, testId, connection.name);
  databaseTarget(run, testId, connection.db.databaseName);
  const hello = await connection.db.admin().command({ hello: 1 });
  if (hello.setName !== run.replicaSet || !hello.isWritablePrimary)
    throw new Error('Borrowed test replica set rejected');
  const owner = await connection.db
    .collection('_unicon_test_owner')
    .findOne({ _id: 'owner' }, { maxTimeMS: 3000 });
  if (owner?.runId !== run.runId || owner?.testId !== testId)
    throw new Error('Borrowed test database ownership rejected');
}

if (require.main === module) {
  let server;
  let ownsConnection = false;
  let finishing = false;
  const watchdog = setTimeout(() => process.exit(1), 30000);
  async function finish(code) {
    if (finishing) return;
    finishing = true;
    const forcedExit = setTimeout(() => process.exit(1), 5000);
    try {
      if (server) {
        server.closeAllConnections();
        await new Promise((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
      }
      if (ownsConnection) await mongoose.disconnect();
      clearTimeout(watchdog);
      clearTimeout(forcedExit);
      if (process.connected)
        process.send({ type: code === 0 ? 'stopped' : 'failed' }, () => process.exit(code));
      else process.exit(code);
    } catch {
      process.exit(1);
    }
  }
  process.on('disconnect', () => {
    void finish(1);
  });
  process.on('SIGTERM', () => {
    void finish(0);
  });
  process.once('message', async (input) => {
    try {
      if (process.env.NODE_ENV !== 'test') throw new Error('Test-only worker');
      const target = workerTarget(input);
      verifyContainer(input.run);
      if (mongoose.connection.readyState !== 0) throw new Error('Worker connection already active');
      ownsConnection = true;
      await mongoose.connect(target.uri, {
        dbName: target.databaseName,
        serverSelectionTimeoutMS: 3000,
        connectTimeoutMS: 3000,
        socketTimeoutMS: 3000,
        maxPoolSize: 2,
        autoCreate: false,
        autoIndex: false,
      });
      await verifyBorrowedDatabase(mongoose.connection, input.run, input.testId);
      verifyContainer(input.run);
      await verifyAuthenticationStorage(mongoose.connection);
      server = createApplication(applicationSettings({ JWT_SECRET: input.jwtSecret })).listen(
        0,
        '127.0.0.1',
      );
      await new Promise((resolve, reject) => {
        server.once('listening', resolve);
        server.once('error', reject);
      });
      process.send({ type: 'ready', port: server.address().port, pid: process.pid });
    } catch {
      await finish(1);
    }
  });
}
module.exports = { workerTarget, verifyBorrowedDatabase };
