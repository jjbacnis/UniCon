/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies ownership and loopback mapping of the one disposable integration container.
 */

const { execFileSync } = require('node:child_process');

const image =
  'mongo:8.0.17@sha256:9814652e33f0cf8b9fddea8b46dfc9d8e19b130dcfdd7b510ca58bb0d40c8b71';
const label = 'com.unicon.integration.run';
const commandTimeout = 5000;

function fail() {
  throw new Error('Integration target rejected: expected the current run-owned local container');
}

// Deliberately omit application credentials, NODE_OPTIONS and Docker remote-host overrides.
function childEnvironment() {
  return Object.fromEntries(
    ['PATH', 'HOME', 'TMPDIR', 'SystemRoot']
      .filter((key) => process.env[key])
      .map((key) => [key, process.env[key]]),
  );
}

function docker(args, host, timeout = commandTimeout) {
  if (host && !/^unix:\/\/\//.test(host)) fail();
  try {
    return execFileSync('docker', [...(host ? ['--host', host] : []), ...args], {
      env: childEnvironment(),
      encoding: 'utf8',
      timeout,
      maxBuffer: 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    throw new Error(
      'Integration Docker operation failed or timed out; check the local daemon/image',
    );
  }
}

function validateRun(run) {
  if (
    !run ||
    !/^[a-f0-9]{16}$/.test(run.runId) ||
    run.name !== `unicon-it-${run.runId}` ||
    run.replicaSet !== `unicon_rs_${run.runId}` ||
    !/^[a-f0-9]{64}$/.test(run.containerId) ||
    !/^sha256:[a-f0-9]{64}$/.test(run.imageId) ||
    !/^unix:\/\/\//.test(run.dockerHost) ||
    !Number.isInteger(run.port) ||
    run.port < 1 ||
    run.port > 65535
  )
    fail();
}

function validateInspection(run, info, mapping) {
  validateRun(run);
  const ports = info?.NetworkSettings?.Ports;
  const bindings = ports?.['27017/tcp'];
  const tmpfs = info?.HostConfig?.Tmpfs;
  if (
    info?.Id !== run.containerId ||
    info?.Name !== `/${run.name}` ||
    info?.Config?.Labels?.[label] !== run.runId ||
    info?.Config?.Image !== image ||
    info?.Image !== run.imageId ||
    info?.State?.Running !== true ||
    info?.HostConfig?.NetworkMode === 'host' ||
    !Array.isArray(bindings) ||
    bindings.length !== 1 ||
    bindings[0].HostIp !== '127.0.0.1' ||
    bindings[0].HostPort !== String(run.port) ||
    Object.values(ports).filter(Boolean).length !== 1 ||
    mapping !== `127.0.0.1:${run.port}` ||
    !tmpfs?.['/data/db'] ||
    !tmpfs?.['/data/configdb'] ||
    !Array.isArray(info?.Mounts) ||
    info.Mounts.some((mount) => mount.Type !== 'tmpfs') ||
    !info?.Config?.Cmd?.includes(run.replicaSet)
  )
    fail();
}

function verifyContainer(run) {
  validateRun(run);
  let info;
  try {
    info = JSON.parse(docker(['inspect', run.containerId], run.dockerHost))[0];
  } catch {
    fail();
  }
  const mapping = docker(['port', run.containerId, '27017/tcp'], run.dockerHost);
  validateInspection(run, info, mapping);
}

function databaseTarget(run, testId, databaseName = `unicon_it_${run?.runId}_${testId}`) {
  validateRun(run);
  if (!/^[a-f0-9]{12}$/.test(testId) || databaseName !== `unicon_it_${run.runId}_${testId}`) fail();
  return {
    databaseName,
    uri: `mongodb://127.0.0.1:${run.port}/${databaseName}?replicaSet=${run.replicaSet}&directConnection=true`,
  };
}

module.exports = {
  image,
  label,
  docker,
  childEnvironment,
  validateRun,
  validateInspection,
  verifyContainer,
  databaseTarget,
};
