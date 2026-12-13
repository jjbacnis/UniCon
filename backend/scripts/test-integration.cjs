/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Owns one temporary local replica set, bounded test execution and container cleanup.
 */

const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const { readdirSync } = require('node:fs');
const { resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const {
  image,
  label,
  docker,
  childEnvironment,
  verifyContainer,
} = require('../test/support/docker.cjs');

const root = resolve(__dirname, '..');
const runId = randomBytes(8).toString('hex');
const name = `unicon-it-${runId}`;
const replicaSet = `unicon_rs_${runId}`;
let host;
let child;
let processGroup;
let stopped = false;

function stopTests() {
  if (!processGroup) return;
  try {
    process.kill(-processGroup, 'SIGKILL');
  } catch (error) {
    if (error.code !== 'ESRCH') throw new Error('Unable to stop integration child processes');
  }
}

function cleanup() {
  stopTests();
  if (!host) return;
  // Also handles interruption between docker create and capturing its ID.
  const ids = docker(['ps', '-aq', '--filter', `label=${label}=${runId}`], host)
    .split('\n')
    .filter(Boolean);
  for (const id of ids) {
    const info = JSON.parse(docker(['inspect', id], host))[0];
    if (
      info.Name !== `/${name}` ||
      info.Config.Labels?.[label] !== runId ||
      info.Config.Image !== image
    ) {
      throw new Error('Refusing cleanup of a container not owned by this integration run');
    }
    docker(['rm', '--force', '--volumes', id], host, 10000);
  }
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    stopped = true;
    try {
      cleanup();
    } catch {
      console.error('Integration signal cleanup failed; inspect the run-owned container');
    }
    process.exit(signal === 'SIGINT' ? 130 : 143);
  });
}

async function main() {
  const directory = resolve(root, 'test/integration');
  const available = readdirSync(directory)
    .filter((file) => file.endsWith('.test.cjs'))
    .sort();
  const reverse = process.argv[2] === '--reverse';
  const requested = process.argv.slice(reverse ? 3 : 2);
  if (
    requested.some((file) => !available.includes(file)) ||
    new Set(requested).size !== requested.length
  ) {
    throw new Error('Select only unique integration test basenames from test/integration');
  }
  const files = requested.length ? requested : available;
  if (!files.length) throw new Error('No integration test files selected');
  if (reverse) files.reverse();
  host = JSON.parse(docker(['context', 'inspect', '--format', '{{json .Endpoints.docker.Host}}']));
  if (!/^unix:\/\/\//.test(host))
    throw new Error('Integration tests require a local Unix-socket Docker daemon');
  // --pull=never keeps image installation explicit and startup bounded.
  docker(
    [
      'create',
      '--pull=never',
      '--name',
      name,
      '--label',
      `${label}=${runId}`,
      '--publish',
      '127.0.0.1::27017',
      '--tmpfs',
      '/data/db:rw,size=1g',
      '--tmpfs',
      '/data/configdb:rw,size=32m',
      '--memory',
      '1g',
      image,
      'mongod',
      '--replSet',
      replicaSet,
      '--bind_ip_all',
      '--oplogSize',
      '32',
      '--wiredTigerCacheSizeGB',
      '0.25',
      '--quiet',
    ],
    host,
  );
  docker(['start', name], host);
  const info = JSON.parse(docker(['inspect', name], host))[0];
  const run = {
    runId,
    name,
    replicaSet,
    dockerHost: host,
    containerId: info.Id,
    imageId: info.Image,
    port: Number(info.NetworkSettings.Ports['27017/tcp'][0].HostPort),
  };
  verifyContainer(run);
  console.log(`Integration container ${name}; loopback port ${run.port}`);
  const deadline = Date.now() + 40000;
  let ready = false;
  while (Date.now() < deadline && !stopped) {
    try {
      const result = docker(
        [
          'exec',
          run.containerId,
          'mongosh',
          '--quiet',
          '--eval',
          `try { rs.status() } catch (error) { if (error.code !== 94) throw error; rs.initiate({ _id: '${replicaSet}', members: [{ _id: 0, host: '127.0.0.1:27017' }] }); } if (!db.hello().isWritablePrimary) quit(1); print('UNICON_READY');`,
        ],
        host,
        3000,
      );
      if (result.includes('UNICON_READY')) {
        ready = true;
        break;
      }
    } catch {
      /* The new mongod may not yet be accepting replica-set commands. */
    }
    await delay(200);
  }
  if (!ready) throw new Error('Integration replica set did not become ready within 40 seconds');
  verifyContainer(run);
  // node:test's default file-level process isolation keeps Mongoose globals independent.
  // The CLI sorts files itself; separate invocations enforce reverse order on this same container.
  const batches = reverse ? files.map((file) => [file]) : [files];
  const testDeadline = Date.now() + 90000;
  for (const batch of batches) {
    const remaining = testDeadline - Date.now();
    if (remaining <= 0) throw new Error('Integration tests exceeded the 90-second timeout');
    const code = await new Promise((resolveCode) => {
      child = spawn(
        process.execPath,
        ['--test', ...batch.map((file) => resolve(directory, file))],
        {
          cwd: root,
          env: {
            ...childEnvironment(),
            NODE_ENV: 'test',
            UNICON_INTEGRATION_RUN: JSON.stringify(run),
          },
          stdio: 'inherit',
          detached: true,
        },
      );
      processGroup = child.pid;
      const timer = setTimeout(stopTests, remaining);
      child.once('error', () => {
        clearTimeout(timer);
        resolveCode(1);
      });
      child.once('exit', (status) => {
        clearTimeout(timer);
        child = undefined;
        resolveCode(status === 0 ? 0 : 1);
      });
    });
    if (code !== 0) throw new Error('Integration tests failed or exceeded the 90-second timeout');
    stopTests();
    processGroup = undefined;
  }
}

main()
  .catch((error) => {
    // Harness errors are fixed messages, never application/driver errors or configuration.
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => {
    try {
      cleanup();
    } catch {
      console.error('Integration container cleanup failed');
      process.exitCode = 1;
    }
  });
