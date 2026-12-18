/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Runs only top-level database-free test files with real network access blocked.
 */

const { readdirSync } = require('node:fs');
const { resolve } = require('node:path');
const { spawnSync } = require('node:child_process');
const { childEnvironment } = require('../test/support/docker.cjs');

const root = resolve(__dirname, '..');
const files = readdirSync(resolve(root, 'test'))
  .filter((file) => file.endsWith('.test.js'))
  .sort();
const result = spawnSync(
  process.execPath,
  [
    '--require',
    resolve(root, 'test/support/no-network.cjs'),
    '--test',
    ...process.argv.slice(2),
    ...files.map((file) => resolve(root, 'test', file)),
  ],
  { cwd: root, env: childEnvironment(), stdio: 'inherit', timeout: 60000, killSignal: 'SIGKILL' },
);
if (result.error) console.error('Database-free tests failed or exceeded the 60-second timeout');
process.exitCode = result.status === 0 ? 0 : 1;
