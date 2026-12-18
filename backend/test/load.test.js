/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks offline load guards, capacity binding and metric privacy without Docker, sockets or real k6.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const { readFileSync, mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { loadManifest, digest, parseArguments, capacityPolicies } = require('../load/manifest.cjs');
const { safeMetrics, outcomes, verifyK6 } = require('../load/run.cjs');
const { authenticationPoliciesSchema } = require('../dist/config/authentication-policies');
test('load plans are offline allowlisted and capacity execution binds the exact reviewed manifest and policies', () => {
  assert.equal(parseArguments(['smoke', '--k6', '/synthetic/k6']).manifest.mode, 'default');
  const paced = loadManifest('final-refresh-paced');
  assert.equal(paced.mode, 'default');
  assert.equal(paced.staggerStart, true);
  const capacity = loadManifest('capacity-refresh');
  assert.throws(() => parseArguments(['capacity-refresh', '--k6', '/synthetic/k6']));
  assert.equal(
    parseArguments([
      'capacity-refresh',
      '--k6',
      '/synthetic/k6',
      '--approved-capacity',
      digest(capacity),
    ]).manifest.mode,
    'capacity',
  );
  for (const args of [
    ['unknown'],
    ['final-refresh-paced', '--k6', 'a', '--profile', 'high'],
    ['smoke', '--target', 'https://outside.invalid'],
    ['smoke', '--k6', 'a', '--k6', 'b'],
    ['smoke', '--k6', 'a', '--approved-capacity', digest(capacity)],
    ['capacity-refresh', '--k6', 'a', '--approved-capacity', '0'.repeat(64)],
  ])
    assert.throws(() => parseArguments(args));
  assert.throws(() =>
    parseArguments([
      'capacity-refresh',
      '--k6',
      'a',
      '--profile',
      'high',
      '--approved-capacity',
      digest(capacity),
    ]),
  );
  const high = loadManifest('capacity-refresh', 'high');
  assert.equal(
    parseArguments([
      'capacity-refresh',
      '--k6',
      'a',
      '--profile',
      'high',
      '--approved-capacity',
      digest(high),
    ]).manifest.vus,
    100,
  );
  const policies = authenticationPoliciesSchema.parse(capacityPolicies);
  assert.ok(
    policies.gcra.refreshSession.burst +
      Math.ceil(
        (policies.sessions.refreshGraceSeconds * policies.gcra.refreshSession.requests) /
          policies.gcra.refreshSession.periodSeconds,
      ) <=
      8,
  );
  assert.equal(policies.sessions.maxActive, 20);
  assert.equal(policies.sessions.refreshGraceSeconds, 5);
  assert.equal(policies.otp.maxIncorrectAttempts, 5);
  assert.equal(policies.sessions.accessTokenSeconds, 900);
});
test('load artifacts reject URLs, dynamic identifiers, raw credentials and nonnumeric metric payloads', () => {
  const encode = (value) => 'UNICON_SUMMARY:' + JSON.stringify(value) + '\n';
  const good = {
    event_read_admitted_count: { count: 10, rate: 1 },
    event_read_admitted_ms: { med: 2, 'p(95)': 5, 'p(99)': 8 },
    elapsed_ms: { count: 10000 },
    unexpected_count: { count: 0 },
  };
  assert.deepEqual(outcomes(safeMetrics(encode(good)), 10).event_read.admitted, {
    samples: 10,
    actualRps: 1,
    p50Ms: 2,
    p95Ms: 5,
    p99Ms: 8,
  });
  for (const value of [
    { ...good, url: { count: 1 } },
    { ...good, 'event_read_admitted_count{url:http://outside.invalid/id}': { count: 1 } },
    { ...good, event_read_admitted_count: { token: 'synthetic-secret' } },
    { ...good, event_read_admitted_ms: { med: -1 } },
    { ...good, elapsed_ms: { count: 0 } },
  ])
    assert.throws(() => safeMetrics(encode(value)));
  assert.throws(() => safeMetrics(encode(good) + encode(good)));
});
test('pinned k6 verification rejects an arbitrary executable before it can execute', (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'unicon-load-unit-'));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const binary = join(directory, 'k6');
  writeFileSync(binary, 'not the pinned executable');
  assert.throws(() => verifyK6(binary));
  assert.throws(() => verifyK6(directory));
});
test('k6 script suppresses URL/error tags and summaries even when runtime data contains private fixture values', () => {
  const identifier = 'abcdef000000000000000001',
    token = 'synthetic-private-token',
    refresh = 'synthetic-private-refresh';
  const input = {
    manifest: { ...loadManifest('smoke'), vus: 1 },
    base: 'http://127.0.0.1:45678',
    eventId: identifier,
    fixtures: [{ token, refresh }],
  };
  const source = readFileSync(resolve(__dirname, '../load/scenarios.js'), 'utf8').replace(
    '/*LOAD_INPUT*/ null',
    JSON.stringify(input),
  );
  const captured = [];
  class Metric {
    constructor(name) {
      captured.push({ metric: name });
    }
    add(value, tags) {
      assert.equal(typeof value, 'number');
      assert.equal(tags, undefined);
    }
  }
  const http = {
    cookieJar: () => ({ set: () => {} }),
    request(method, url, body, options) {
      assert.equal(options.tags.name.includes(identifier), false);
      assert.ok(['event_read', 'self_read', 'refresh'].includes(options.tags.name));
      assert.equal(options.redirects, 0);
      captured.push({ method, url, options });
      return {
        status: 200,
        timings: { duration: 1 },
        json: () => ({ data: { accessToken: token } }),
        cookies: { 'unicon-refresh-dev': [{ value: refresh }] },
      };
    },
  };
  const context = {
    exports: {},
    Date,
    require(name) {
      if (name === 'k6/http') return http;
      if (name === 'k6') return { sleep: () => {} };
      if (name === 'k6/execution')
        return { scenario: { startTime: Date.now() - 10 }, vu: { idInTest: 1 } };
      if (name === 'k6/metrics') return { Counter: Metric, Trend: Metric };
      throw Error('Unexpected import');
    },
  };
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    context,
  );
  assert.equal(context.exports.options.systemTags.includes('url'), false);
  assert.equal(context.exports.options.systemTags.includes('error'), false);
  context.exports.default();
  const output = context.exports.handleSummary({
    metrics: {},
    state: { testRunDurationMs: 1000, private: token },
    options: { private: refresh },
  }).stdout;
  for (const privateValue of [token, refresh, identifier, input.base])
    assert.equal(output.includes(privateValue), false);
  assert.ok(captured.filter((value) => value.url).length > 0);
  assert.ok(
    captured.filter((value) => value.metric).every((value) => !value.metric.includes(identifier)),
  );
});

test('published capacity campaign matches executable selections and binds each override set', () => {
  const campaign = require('../load/capacity-campaign.json');
  assert.equal(campaign.status, 'owner-approved');
  assert.equal(campaign.runs.length, 8);
  for (const selection of campaign.runs) {
    const manifest = loadManifest(selection.name, selection.profile);
    assert.deepEqual(selection.manifest, manifest);
    assert.equal(selection.digest, digest(manifest));
    assert.equal(manifest.mode, 'capacity');
    assert.ok(manifest.vus <= 200);
  }
});

test('transaction telemetry counts real method attempts and preserves original commit failures', async () => {
  const { observeTransactions } = require('../load/transaction-telemetry.cjs');
  let time = 0,
    fail = true;
  const error = new Error('synthetic failure');
  const session = {
    startTransaction() {},
    async commitTransaction() {
      if (fail) throw error;
    },
    async abortTransaction() {},
    async endSession() {},
  };
  const connection = {
    async startSession() {
      return session;
    },
  };
  const observer = observeTransactions(connection, () => time);
  const current = await connection.startSession();
  current.startTransaction();
  time = 2;
  await assert.rejects(current.commitTransaction(), (value) => value === error);
  await current.abortTransaction();
  time = 12;
  current.startTransaction();
  fail = false;
  time = 15;
  await current.commitTransaction();
  await current.endSession();
  await current.endSession();
  const result = observer.snapshot();
  assert.equal(result.logicalTransactions, 1);
  assert.equal(result.workAttempts, 2);
  assert.equal(result.workRetries, 1);
  assert.equal(result.commitRetries, 0);
  assert.equal(result.commitErrors, 1);
  assert.equal(result.retryWaitMs, 10);
  assert.deepEqual(result.byRetries['1'], { sessions: 1, totalMs: 15, maxMs: 15 });
  result.byRetries['1'].sessions = 99;
  assert.equal(observer.snapshot().byRetries['1'].sessions, 1);
});

test('telemetry distinguishes same-commit retry from replaying transaction work', async () => {
  const { observeTransactions } = require('../load/transaction-telemetry.cjs');
  let commits = 0;
  const session = {
    startTransaction() {},
    async commitTransaction() {
      if (++commits === 1) throw new Error('synthetic unknown commit');
    },
    async abortTransaction() {},
    async endSession() {},
  };
  const connection = {
    async startSession() {
      return session;
    },
  };
  const observer = observeTransactions(connection);
  const current = await connection.startSession();
  current.startTransaction();
  await assert.rejects(current.commitTransaction());
  await current.commitTransaction();
  await current.endSession();
  assert.equal(observer.snapshot().workAttempts, 1);
  assert.equal(observer.snapshot().workRetries, 0);
  assert.equal(observer.snapshot().commitRetries, 1);
});

test('published local measurements preserve failures, cleanup and confirmed rotation accounting without private artifacts', () => {
  const campaign = require('../load/results/campaign.json');
  const serialized = JSON.stringify(campaign);
  assert.equal(/https?:\/\//.test(serialized), false);
  assert.equal(
    /(?:accessToken|refreshToken|eventId|userId|sessionId|reportPath|cookie|password)/i.test(
      serialized,
    ),
    false,
  );
  assert.equal(campaign.results.filter((row) => row.mode === 'capacity').length, 8);
  for (const row of campaign.results) {
    assert.equal(row.cleanup, 'confirmed');
    assert.equal(row.invariants.hardLimitPreserved, true);
    if (typeof row.execution?.confirmedRefreshResponses === 'number')
      assert.equal(row.invariants.generationIncrements, row.execution.confirmedRefreshResponses);
    if (row.execution?.unexpected > 0 || row.component?.outcomes.unavailable.samples > 0)
      assert.equal(row.status, 'failed');
  }
});

test('historical refresh-policy evidence pins its baseline and separates admitted traffic from rate denial without private data', () => {
  const evidence = require('../load/results/final-policy.json');
  const current = authenticationPoliciesSchema.parse({});
  // R1.2 changes request-email only; archived measurements and their source hash stay immutable.
  assert.deepEqual(evidence.baselinePolicies, {
    ...current,
    gcra: { ...current.gcra, requestCodeEmail: { requests: 5, periodSeconds: 3600, burst: 2 } },
  });
  assert.match(evidence.policySourceSha256, /^[a-f0-9]{64}$/);
  const serialized = JSON.stringify(evidence);
  assert.equal(/https?:\/\//.test(serialized), false);
  assert.equal(
    /"(?:accessToken|refreshToken|eventId|userId|sessionId|reportPath|cookie|password)"\s*:/i.test(
      serialized,
    ),
    false,
  );
  assert.equal(evidence.results.length, 2);
  for (const row of evidence.results) {
    assert.equal(row.mode, 'default');
    assert.equal(row.status, 'completed');
    assert.equal(row.cleanup, 'confirmed');
    assert.equal(row.execution.unexpected, 0);
    assert.equal(row.execution.confirmedRefreshResponses, row.invariants.generationIncrements);
    assert.ok(row.execution.operations.refresh.admitted.samples > 0);
    assert.equal(row.execution.operations.refresh.unavailable, undefined);
  }
  const paced = evidence.results.find((row) => row.name === 'final-refresh-paced');
  assert.equal(paced.execution.operations.refresh.rejected_rate, undefined);
  assert.equal(paced.transactions.workRetries, 0);
  const burst = evidence.results.find((row) => row.name === 'default-refresh-burst');
  assert.equal(
    burst.execution.operations.refresh.admitted.samples +
      burst.execution.operations.refresh.rejected_rate.samples,
    burst.manifest.vus,
  );
});
