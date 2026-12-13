/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Proves that two simultaneous default-connection application contexts cannot share test state.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const { fork } = require('node:child_process');
const { resolve } = require('node:path');
const { childEnvironment } = require('../support/docker.cjs');

function startEnvironment(context) {
  const child = fork(resolve(__dirname, '../support/isolation-worker.cjs'), [], {
    env: {
      ...childEnvironment(),
      NODE_ENV: 'test',
      UNICON_INTEGRATION_RUN: process.env.UNICON_INTEGRATION_RUN,
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const messages = [];
  const waiters = new Map();
  let closed = false;
  let diagnostic = '';
  child.on('error', () => {});
  const exit = new Promise((resolveExit) =>
    child.once('exit', (code) => {
      closed = true;
      if (code !== 0) console.error(diagnostic);
      resolveExit(code);
    }),
  );
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk) => {
      diagnostic = (diagnostic + chunk).slice(-8192);
    });
  }
  child.on('message', (message) => {
    const waiter = waiters.get(message.type);
    if (waiter) {
      waiters.delete(message.type);
      waiter(message);
    } else messages.push(message);
  });
  function wait(type) {
    const index = messages.findIndex((message) => message.type === type);
    if (index >= 0) return Promise.resolve(messages.splice(index, 1)[0]);
    return new Promise((resolveMessage, reject) => {
      function exited() {
        clearTimeout(timer);
        waiters.delete(type);
        reject(new Error('Isolated environment exited before responding'));
      }
      const timer = setTimeout(() => {
        child.removeListener('exit', exited);
        waiters.delete(type);
        reject(new Error('Isolated environment response timed out'));
      }, 10000);
      child.once('exit', exited);
      waiters.set(type, (message) => {
        clearTimeout(timer);
        child.removeListener('exit', exited);
        resolveMessage(message);
      });
    });
  }
  async function finish() {
    if (closed) {
      assert.equal(await exit, 0);
      return;
    }
    const cleaned = wait('cleaned');
    child.send({ type: 'finish' });
    await cleaned;
    assert.equal(await exit, 0);
  }
  context.after(async () => {
    try {
      await finish();
    } finally {
      if (!closed) child.kill('SIGKILL');
    }
  });
  return {
    ready: () => wait('ready'),
    finish,
    command: async (type) => {
      const reply = wait(type);
      child.send({ type });
      return reply;
    },
  };
}

test(
  'two applications isolate identical unique fields, mutations and database cleanup',
  { timeout: 60000 },
  async (context) => {
    const first = startEnvironment(context);
    const second = startEnvironment(context);
    const [a, b] = await Promise.all([first.ready(), second.ready()]);
    assert.notEqual(a.databaseName, b.databaseName);
    assert.notEqual(a.pid, b.pid);
    assert.equal(a.application, true);
    assert.equal(b.application, true);
    await first.command('mutate');
    assert.equal((await second.command('check')).count, 1);
    await first.finish();
    // First's after hook has dropped its database; second must still own its fixtures.
    assert.equal((await second.command('check')).count, 1);
  },
);
