/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks replica-set commit and rollback without changing existing application services.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const { useTestDatabase } = require('../support/database.cjs');

const context = useTestDatabase();

test(
  'replica set commits writes and rolls back insert/update after a synthetic failure',
  { timeout: 15000 },
  async () => {
    // This collection is only an infrastructure probe, not a new business model.
    const records = await context.mongoose.connection.db.createCollection(
      '_unicon_transaction_probe',
    );
    const session = await context.mongoose.startSession();
    const options = { maxCommitTimeMS: 3000, writeConcern: { w: 'majority' } };
    try {
      await session.withTransaction(async () => {
        await records.insertOne({ _id: 'committed', value: 'original' }, { session });
      }, options);
      assert.deepEqual(await records.findOne({ _id: 'committed' }), {
        _id: 'committed',
        value: 'original',
      });

      const failure = new Error('Synthetic transaction rollback probe');
      await assert.rejects(
        session.withTransaction(async () => {
          await records.updateOne(
            { _id: 'committed' },
            { $set: { value: 'uncommitted' } },
            { session },
          );
          await records.insertOne({ _id: 'aborted', value: 'uncommitted' }, { session });
          assert.equal(
            (await records.findOne({ _id: 'committed' }, { session })).value,
            'uncommitted',
          );
          assert.equal(await records.countDocuments({}, { session }), 2);
          throw failure;
        }, options),
        (error) => error === failure,
      );

      assert.deepEqual(await records.find().toArray(), [{ _id: 'committed', value: 'original' }]);
      assert.equal(session.inTransaction(), false);
    } finally {
      await session.endSession();
    }
  },
);
