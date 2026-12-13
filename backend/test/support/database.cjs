/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Owns one temporary database/default Mongoose connection per isolated test process.
 */

const { randomBytes } = require('node:crypto');
const { before, after } = require('node:test');
const mongoose = require('mongoose');
const { applicationSettings } = require('./authentication-config.cjs');
const createApplication = require('../../dist/config/express');
const { databaseTarget, verifyContainer } = require('./docker.cjs');

function useTestDatabase() {
  const testId = randomBytes(6).toString('hex');
  let finishSetup;
  const ready = new Promise((resolve) => {
    finishSetup = resolve;
  });
  const context = { ready };
  let run;
  let target;
  let ownsDatabase = false;
  let ownsConnection = false;

  before(
    async () => {
      if (process.env.NODE_ENV !== 'test' || !process.env.UNICON_INTEGRATION_RUN) {
        throw new Error('Integration context requires an explicit run-owned Docker target');
      }
      try {
        run = JSON.parse(process.env.UNICON_INTEGRATION_RUN);
      } catch {
        throw new Error('Invalid integration run descriptor');
      }
      target = databaseTarget(run, testId);
      verifyContainer(run);
      if (mongoose.connection.readyState !== 0)
        throw new Error('An integration process must own only one default connection');
      ownsConnection = true;
      await mongoose.connect(target.uri, {
        dbName: target.databaseName,
        serverSelectionTimeoutMS: 3000,
        connectTimeoutMS: 3000,
        socketTimeoutMS: 3000,
        maxPoolSize: 2,
        autoIndex: false,
        autoCreate: false,
      });
      const hello = await mongoose.connection.db.admin().command({ hello: 1 });
      if (hello.setName !== run.replicaSet || !hello.isWritablePrimary) {
        throw new Error('Integration server is not the expected writable replica set');
      }
      await mongoose.connection.db
        .collection('_unicon_test_owner')
        .insertOne({ _id: 'owner', runId: run.runId, testId });
      ownsDatabase = true;
      Object.assign(context, {
        mongoose,
        databaseName: target.databaseName,
        app: createApplication(
          applicationSettings({ JWT_SECRET: randomBytes(32).toString('hex') }),
        ),
      });
      finishSetup();
    },
    { timeout: 20000 },
  );

  after(
    async () => {
      try {
        if (ownsDatabase && mongoose.connection.readyState === 1) {
          verifyContainer(run);
          databaseTarget(run, testId, mongoose.connection.name);
          databaseTarget(run, testId, mongoose.connection.db.databaseName);
          const owner = await mongoose.connection.db
            .collection('_unicon_test_owner')
            .findOne({ _id: 'owner' });
          if (owner?.runId !== run.runId || owner?.testId !== testId) {
            throw new Error('Refusing cleanup of a database without this test ownership marker');
          }
          await mongoose.connection.db.dropDatabase();
        }
      } finally {
        if (ownsConnection) await mongoose.disconnect();
      }
    },
    { timeout: 20000 },
  );

  return context;
}

module.exports = { useTestDatabase };
