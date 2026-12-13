/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Creates its own synthetic fixtures and uses test hooks to clean up its private database.
 */

const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { useTestDatabase } = require('./database.cjs');
const User = require('../../dist/modules/users/users.model');

const context = useTestDatabase();
const commands = [];
let receive;
process.on('message', (message) => {
  if (receive) {
    const resolve = receive;
    receive = undefined;
    resolve(message);
  } else commands.push(message);
});
function nextCommand() {
  if (commands.length) return Promise.resolve(commands.shift());
  return new Promise((resolve) => {
    receive = resolve;
  });
}

test(
  'private application context owns fixtures with the same unique values',
  { timeout: 45000 },
  async () => {
    await User.createIndexes();
    await User.create({
      email: 'isolation@example.invalid',
      qrToken: 'synthetic-shared-qr',
      hashed_password: 'synthetic-noncredential-hash',
      firstName: 'Independent',
    });
    // Verify the unique index exists within each context without exercising password auth.
    await assert.rejects(
      User.create({
        email: 'isolation@example.invalid',
        qrToken: 'other-synthetic-qr',
        hashed_password: 'synthetic-noncredential-hash',
      }),
      (error) => error.code === 11000,
    );
    process.send({
      type: 'ready',
      databaseName: context.databaseName,
      pid: process.pid,
      application: typeof context.app === 'function',
    });
    while (true) {
      const command = await nextCommand();
      if (command.type === 'finish') break;
      if (command.type === 'mutate') {
        await User.updateOne(
          { email: 'isolation@example.invalid' },
          { $set: { firstName: 'Changed' } },
        );
      } else if (command.type === 'check') {
        const users = await User.find().lean();
        assert.equal(users.length, 1);
        assert.equal(users[0].firstName, 'Independent');
        assert.equal(users[0].qrToken, 'synthetic-shared-qr');
      } else throw new Error('Unknown isolation command');
      process.send({ type: command.type, count: await User.countDocuments() });
    }
  },
);

// Registered after the database cleanup hook, so this acknowledges successful teardown.
after(() => {
  process.send({ type: 'cleaned' });
  process.disconnect();
});
