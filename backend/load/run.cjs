/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Owns bounded local load processes and disposable storage; persists allowlisted numeric reports only.
 */
const { randomBytes, createHash } = require('node:crypto');
const { readFileSync, writeFileSync, mkdtempSync, lstatSync } = require('node:fs');
const { tmpdir, cpus, totalmem } = require('node:os');
const { resolve, join } = require('node:path');
const { spawn, fork, execFileSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const {
  image,
  label,
  docker,
  childEnvironment,
  verifyContainer,
} = require('../test/support/docker.cjs');
const { parseArguments, names, loadManifest, digest } = require('./manifest.cjs');
const pin = require('./k6-pin.json');
const limits = Object.freeze({
  runSeconds: 240,
  startupSeconds: 60,
  appRssBytes: 768 * 1024 * 1024,
  k6RssBytes: 1024 * 1024 * 1024,
  outputBytes: 100 * 1024 * 1024,
});
function verifyK6(path) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64')
    throw new Error('Pinned load platform unavailable');
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 128 * 1024 * 1024)
    throw new Error('Pinned k6 must be a bounded regular file');
  const binary = readFileSync(path);
  if (
    binary.length > 128 * 1024 * 1024 ||
    createHash('sha256').update(binary).digest('hex') !== pin.binarySha256
  )
    throw new Error('Pinned k6 checksum mismatch');
  const result = execFileSync(path, ['version'], {
    env: childEnvironment(),
    encoding: 'utf8',
    timeout: 3000,
    maxBuffer: 4096,
  });
  if (!result.includes(`v${pin.version} `)) throw new Error('Pinned k6 version mismatch');
}
function safeMetrics(text) {
  const lines = text.split('\n').filter((line) => line.startsWith('UNICON_SUMMARY:'));
  if (lines.length !== 1) throw new Error('Missing bounded load summary');
  const result = JSON.parse(lines[0].slice('UNICON_SUMMARY:'.length));
  if (!result || typeof result !== 'object' || Array.isArray(result))
    throw new Error('Invalid load summary');
  for (const [name, values] of Object.entries(result)) {
    if (
      name !== 'unexpected_count' &&
      name !== 'elapsed_ms' &&
      name !== 'committed_refresh_count' &&
      !/^(health|event_read|self_read|activity_read|refresh)_(admitted|rejected_rate|conflict|delivery_refusal|unavailable|transport|server_error|rejected)_(count|ms)$/.test(
        name,
      )
    )
      throw new Error('Unsafe load metric');
    if (
      !values ||
      typeof values !== 'object' ||
      Array.isArray(values) ||
      Object.entries(values).some(
        ([key, value]) =>
          !['count', 'rate', 'avg', 'min', 'med', 'max', 'p(95)', 'p(99)'].includes(key) ||
          typeof value !== 'number' ||
          !Number.isFinite(value) ||
          value < 0,
      )
    )
      throw new Error('Unsafe load metric value');
  }
  if (!result.elapsed_ms?.count) throw new Error('Missing actual load duration');
  return result;
}
function resource(pid) {
  const output = execFileSync('/bin/ps', ['-p', String(pid), '-o', '%cpu=,rss='], {
    env: childEnvironment(),
    encoding: 'utf8',
    timeout: 1000,
    maxBuffer: 1024,
  }).trim();
  if (!/^\d+(?:\.\d+)?\s+\d+$/.test(output)) throw new Error('Resource monitor unavailable');
  const [cpuPercent, rssKiB] = output.split(/\s+/).map(Number);
  return { cpuPercent, rssBytes: rssKiB * 1024 };
}
function assertCleanupOwnership(info, name, runId) {
  if (
    info.Name !== `/${name}` ||
    info.Config.Labels?.[label] !== runId ||
    info.Config.Image !== image
  )
    throw new Error('Owned load container mismatch');
}
function kill(child, signal = 'SIGKILL') {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw new Error('Owned load process cleanup failed');
  }
}
function bounded(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Load deadline exceeded')), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}
function outcomes(metrics, seconds) {
  const result = {};
  for (const operation of ['health', 'event_read', 'self_read', 'activity_read', 'refresh']) {
    const values = {};
    for (const outcome of [
      'admitted',
      'rejected_rate',
      'conflict',
      'delivery_refusal',
      'unavailable',
      'transport',
      'server_error',
      'rejected',
    ]) {
      const count = metrics[`${operation}_${outcome}_count`]?.count ?? 0;
      const timing = metrics[`${operation}_${outcome}_ms`];
      if (count)
        values[outcome] = {
          samples: count,
          actualRps: count / seconds,
          p50Ms: timing?.med ?? null,
          p95Ms: timing?.['p(95)'] ?? null,
          p99Ms: timing?.['p(99)'] ?? null,
        };
    }
    if (Object.keys(values).length) result[operation] = values;
  }
  return result;
}
async function run(args) {
  const selected = parseArguments(args);
  verifyK6(selected.k6);
  resource(process.pid);
  const directory = mkdtempSync(join(tmpdir(), 'unicon-load-'));
  const reportPath = join(directory, 'report.json');
  let privateInput;
  const report = {
    version: 1,
    stage: 'preflight',
    head: null,
    manifest: selected.manifest,
    manifestDigest: digest(selected.manifest),
    k6Version: pin.version,
    sourceDigest: createHash('sha256')
      .update(
        ['run.cjs', 'manifest.cjs', 'app-worker.cjs', 'scenarios.js', 'transaction-telemetry.cjs']
          .map((name) => readFileSync(resolve(__dirname, name)))
          .join('\n'),
      )
      .digest('hex'),
    host: {
      platform: process.platform,
      architecture: process.arch,
      logicalCpus: cpus().length,
      memoryBytes: totalmem(),
      nodeVersion: process.version,
    },
    mongoBudget: {
      cpuCores: 2,
      memoryBytes: 1073741824,
      wiredTigerCacheGiB: 0.25,
      dataTmpfsBytes: 1073741824,
    },
    fixtureSemantics:
      'Synthetic prepared accounts; VU means virtual workload executor, not a real user',
    status: 'failed',
    limits,
    samples: [],
    rateInterpretation:
      'Observed sample count divided by actual measured wall time; one-shot smoke/activity waves are not sustained throughput',
  };
  try {
    report.head = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: resolve(__dirname, '..'),
      encoding: 'utf8',
      timeout: 1000,
    }).trim();
  } catch {
    /* No repository metadata is required for target safety. */
  }
  const runId = randomBytes(8).toString('hex'),
    name = `unicon-it-${runId}`,
    replicaSet = `unicon_rs_${runId}`,
    testId = randomBytes(6).toString('hex');
  let host,
    runInfo,
    app,
    k6,
    monitor,
    watchdog,
    interrupted = false,
    outputBytes = 0,
    readyResolve,
    readyReject;
  const pending = new Map();
  const ready = new Promise((resolveReady, reject) => {
    readyResolve = resolveReady;
    readyReject = reject;
  });
  // Rejects are consumed immediately even if a failure occurs before the readiness wait.
  ready.catch(() => {});
  function abort() {
    interrupted = true;
    kill(k6);
    kill(app);
    readyReject(new Error('Load aborted'));
    for (const waiter of pending.values()) waiter.reject(new Error('Load aborted'));
    pending.clear();
  }
  const signal = () => abort();
  for (const event of ['SIGINT', 'SIGTERM']) process.once(event, signal);
  function rpc(type) {
    if (pending.has(type)) throw new Error('Duplicate load observation');
    return bounded(
      new Promise((resolveValue, reject) => {
        pending.set(type, { resolve: resolveValue, reject });
        app.send({ type });
      }),
      type === 'limiter'
        ? (selected.manifest.seconds + selected.manifest.warmupSeconds + 15) * 1000
        : 5000,
    ).finally(() => pending.delete(type));
  }
  try {
    report.stage = 'container';
    host = JSON.parse(
      docker(['context', 'inspect', '--format', '{{json .Endpoints.docker.Host}}']),
    );
    if (!/^unix:\/\//.test(host)) throw new Error('Local Docker required');
    watchdog = setTimeout(abort, limits.runSeconds * 1000);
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
        '--cpus',
        '2',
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
    runInfo = {
      runId,
      name,
      replicaSet,
      dockerHost: host,
      containerId: info.Id,
      imageId: info.Image,
      port: Number(info.NetworkSettings.Ports['27017/tcp'][0].HostPort),
    };
    verifyContainer(runInfo);
    const deadline = performance.now() + 40000;
    let available = false;
    while (performance.now() < deadline && !interrupted) {
      try {
        const value = docker(
          [
            'exec',
            runInfo.containerId,
            'mongosh',
            '--quiet',
            '--eval',
            `try{rs.status()}catch(error){if(error.code!==94)throw error;rs.initiate({_id:'${replicaSet}',members:[{_id:0,host:'127.0.0.1:27017'}]});}if(!db.hello().isWritablePrimary)quit(1);print('UNICON_READY');`,
          ],
          host,
          3000,
        );
        if (value.includes('UNICON_READY')) {
          available = true;
          break;
        }
      } catch {
        /* Only current run-owned replica-set startup is retried. */
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    if (!available) throw new Error('Load replica set unavailable');
    verifyContainer(runInfo);
    report.stage = 'worker';
    app = fork(resolve(__dirname, 'app-worker.cjs'), [], {
      env: { ...childEnvironment(), NODE_ENV: 'test' },
      execArgv: ['--max-old-space-size=512'],
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      detached: true,
    });
    for (const stream of [app.stdout, app.stderr])
      stream.on('data', (chunk) => {
        outputBytes += chunk.length;
        if (outputBytes > limits.outputBytes) abort();
      });
    app.on('error', abort);
    app.on('exit', () => {
      readyReject(new Error('Load worker exited'));
      for (const waiter of pending.values()) waiter.reject(new Error('Load worker exited'));
      pending.clear();
    });
    app.on('message', (message) => {
      if (message.type === 'ready') readyResolve(message);
      else if (message.type === 'failed') abort();
      else if (pending.has(message.type)) pending.get(message.type).resolve(message.value);
    });
    app.send({ run: runInfo, testId, manifest: selected.manifest });
    const initialized = await bounded(ready, limits.startupSeconds * 1000);
    privateInput = initialized.privateInput;
    report.smoke = initialized.smoke;
    report.population = initialized.population;
    report.stage = 'measurement';
    const before = await rpc('snapshot');
    report.before = before;
    let executionFailed = false;
    report.effectivePoolSize = before.effectivePoolSize;
    let collecting = false;
    monitor = setInterval(async () => {
      if (collecting || interrupted) return;
      collecting = true;
      try {
        const application = await rpc('snapshot');
        const generator =
          k6 && k6.exitCode === null && k6.signalCode === null ? resource(k6.pid) : null;
        const raw = JSON.parse(
          docker(
            ['stats', '--no-stream', '--format', '{{json .}}', runInfo.containerId],
            host,
            3000,
          ),
        );
        const mongoCpu = Number.parseFloat(raw.CPUPerc);
        const memory = /^([\d.]+)(KiB|MiB|GiB|B)/.exec(raw.MemUsage);
        const mongoRss = memory
          ? Number(memory[1]) * { B: 1, KiB: 1024, MiB: 1048576, GiB: 1073741824 }[memory[2]]
          : null;
        if (application.rssBytes > limits.appRssBytes || generator?.rssBytes > limits.k6RssBytes)
          throw new Error('Load memory budget exceeded');
        report.samples.push({
          application,
          generator,
          mongoCpuPercent: Number.isFinite(mongoCpu) ? mongoCpu : null,
          mongoRssBytes: mongoRss,
        });
        if (report.samples.length > 120) throw new Error('Load observation budget exceeded');
      } catch {
        abort();
      } finally {
        collecting = false;
      }
    }, 2000);
    if (selected.manifest.operation === 'limiter') report.component = await rpc('limiter');
    else {
      const emptyConfig = join(directory, 'k6-config.json');
      writeFileSync(emptyConfig, '{}', { mode: 0o600 });
      const source = readFileSync(resolve(__dirname, 'scenarios.js'), 'utf8').replace(
        '/*LOAD_INPUT*/ null',
        JSON.stringify(initialized.privateInput),
      );
      let stdout = '';
      k6 = spawn(
        selected.k6,
        ['run', '--quiet', '--no-usage-report', '--config', emptyConfig, '-'],
        {
          env: { ...childEnvironment(), GOMAXPROCS: '2', K6_AUTO_EXTENSION_RESOLUTION: 'false' },
          stdio: ['pipe', 'pipe', 'pipe'],
          detached: true,
        },
      );
      k6.stdout.on('data', (chunk) => {
        outputBytes += chunk.length;
        if (stdout.length < 2 * 1024 * 1024) stdout += chunk.toString();
        else abort();
      });
      k6.stderr.on('data', (chunk) => {
        outputBytes += chunk.length;
        if (outputBytes > limits.outputBytes) abort();
      });
      const exit = new Promise((resolveExit, reject) => {
        k6.once('exit', (code) => resolveExit(code));
        k6.once('error', () => reject(new Error('Pinned k6 failed')));
        k6.stdin.on('error', () => {});
      });
      k6.stdin.end(source);
      const code = await bounded(
        exit,
        (selected.manifest.seconds + selected.manifest.warmupSeconds + 30) * 1000,
      );
      // Preserve the numeric outcome summary even when thresholds fail.
      report.stage = 'summary';
      const metrics = safeMetrics(stdout);
      const elapsedMs = metrics.elapsed_ms.count;
      const measurementSeconds = Math.max(
        0.001,
        elapsedMs / 1000 - selected.manifest.warmupSeconds,
      );
      report.execution = {
        elapsedMs,
        measurementSeconds,
        pacingMs: ['smoke', 'activity_read'].includes(selected.manifest.operation)
          ? null
          : selected.manifest.pacingMs,
        operations: outcomes(metrics, measurementSeconds),
        unexpected: metrics.unexpected_count?.count ?? 0,
        confirmedRefreshResponses: metrics.committed_refresh_count?.count ?? 0,
      };
      executionFailed = code !== 0 || report.execution.unexpected !== 0;
    }
    clearInterval(monitor);
    monitor = undefined;
    while (collecting) await new Promise((resolve) => setTimeout(resolve, 25));
    report.stage = 'invariants';
    report.after = await rpc('snapshot');
    report.before = before;
    report.invariants = await rpc('verify');
    if (
      report.execution &&
      report.invariants.generationIncrements !== report.execution.confirmedRefreshResponses
    )
      throw new Error('Refresh response/storage mismatch');
    if (interrupted) throw new Error('Load interrupted');
    report.status =
      executionFailed || (report.component?.outcomes?.unavailable?.samples ?? 0) > 0
        ? 'failed'
        : 'completed';
    if (report.status === 'failed') report.code = 'LOAD_UNEXPECTED_OUTCOME';
    report.stage = 'finished';
    report.availability =
      (report.component?.outcomes?.unavailable?.samples ?? 0) > 0 ||
      Object.values(report.execution?.operations ?? {}).some(
        (value) =>
          value.unavailable?.samples || value.transport?.samples || value.server_error?.samples > 0,
      )
        ? 'unavailability_observed_requires_saturation_analysis'
        : 'no_unavailability_observed';
  } catch {
    report.status = 'failed';
    report.code = 'LOAD_FAILED';
  } finally {
    clearInterval(monitor);
    clearTimeout(watchdog);
    kill(k6);
    if (app && app.exitCode === null && app.signalCode === null) {
      const stopped = new Promise((resolve) => app.once('exit', resolve));
      kill(app, 'SIGTERM');
      try {
        await bounded(stopped, 5500);
      } catch {
        kill(app);
        try {
          await bounded(stopped, 1000);
        } catch {
          report.status = 'failed';
          report.code = 'LOAD_CLEANUP_FAILED';
        }
      }
    }
    try {
      if (runInfo) {
        verifyContainer(runInfo);
        docker(['rm', '--force', '--volumes', runInfo.containerId], host, 10000);
      } else if (host) {
        const ids = docker(['ps', '-aq', '--filter', `label=${label}=${runId}`], host)
          .split('\n')
          .filter(Boolean);
        for (const id of ids) {
          const info = JSON.parse(docker(['inspect', id], host))[0];
          assertCleanupOwnership(info, name, runId);
          docker(['rm', '--force', '--volumes', id], host, 10000);
        }
      }
      report.cleanup = 'confirmed';
    } catch {
      report.cleanup = 'unconfirmed';
      report.status = 'failed';
      report.code = 'LOAD_CLEANUP_FAILED';
    }
    for (const event of ['SIGINT', 'SIGTERM']) process.removeListener(event, signal);
    const serialized = JSON.stringify(report, null, 2);
    const forbidden = privateInput
      ? [
          privateInput.base,
          privateInput.eventId,
          ...privateInput.fixtures.flatMap((value) => [value.token, value.refresh]),
        ]
      : [];
    if (forbidden.some((value) => serialized.includes(value))) {
      report.status = 'failed';
      writeFileSync(
        reportPath,
        JSON.stringify({
          status: 'failed',
          code: 'LOAD_ARTIFACT_REJECTED',
          cleanup: report.cleanup,
        }) + '\n',
        { mode: 0o600 },
      );
    } else writeFileSync(reportPath, serialized + '\n', { mode: 0o600 });
  }
  return { reportPath, status: report.status };
}
if (require.main === module) {
  if (process.argv.length === 3 && process.argv[2] === 'plan')
    console.log(
      JSON.stringify(
        names.map((name) => ({
          name,
          manifest: loadManifest(name),
          digest: digest(loadManifest(name)),
        })),
        null,
        2,
      ),
    );
  else
    run(process.argv.slice(2))
      .then((result) => {
        console.log(JSON.stringify(result));
        process.exitCode = result.status === 'completed' ? 0 : 1;
      })
      .catch(() => {
        console.error('Load input/tool verification failed before execution');
        process.exitCode = 1;
      });
}
module.exports = { verifyK6, safeMetrics, outcomes, run };
