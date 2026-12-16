/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Runs fixed-name local HTTP workloads; credentials arrive through stdin and never enter metric labels or summaries.
 */
import http from 'k6/http';
import { sleep } from 'k6';
import execution from 'k6/execution';
import { Counter, Trend } from 'k6/metrics';
const input = /*LOAD_INPUT*/ null;
const labels = ['health', 'event_read', 'self_read', 'activity_read', 'refresh'];
const outcomes = [
  'admitted',
  'rejected_rate',
  'conflict',
  'delivery_refusal',
  'unavailable',
  'transport',
  'server_error',
  'rejected',
];
const metrics = {};
for (const label of labels)
  for (const outcome of outcomes) {
    metrics[`${label}_${outcome}_count`] = new Counter(`${label}_${outcome}_count`);
    metrics[`${label}_${outcome}_ms`] = new Trend(`${label}_${outcome}_ms`, true);
  }
const unexpected = new Counter('unexpected_count');
const committedRefresh = new Counter('committed_refresh_count');
const configuration = input.manifest;
export const options = {
  systemTags: ['method', 'status', 'name'],
  noCookiesReset: true,
  maxRedirects: 0,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(95)', 'p(99)'],
  thresholds: { unexpected_count: ['count==0'] },
  scenarios: {
    local: ['smoke', 'activity_read'].includes(configuration.operation)
      ? {
          executor: 'per-vu-iterations',
          vus: configuration.vus,
          iterations: 1,
          maxDuration: '15s',
        }
      : configuration.spike
        ? {
            executor: 'ramping-vus',
            startVUs: 10,
            stages: [
              { duration: '15s', target: 10 },
              { duration: '10s', target: configuration.vus },
              { duration: '35s', target: 10 },
            ],
            gracefulRampDown: '5s',
          }
        : {
            executor: 'constant-vus',
            vus: configuration.vus,
            duration: `${configuration.seconds + configuration.warmupSeconds}s`,
            gracefulStop: '5s',
          },
  },
};
let state;
function request(label) {
  const start = Date.now();
  const headers = { authorization: `Bearer ${state.token}` };
  const refresh = label === 'refresh';
  const path = refresh
    ? '/api/auth/refresh'
    : label === 'health'
      ? '/api/health'
      : label === 'self_read'
        ? '/api/users/me'
        : `/api/events/${input.eventId}`;
  if (refresh) {
    headers.origin = 'http://localhost:5173';
    headers['X-UniCon-Client'] = 'web';
    http.cookieJar().set(input.base, 'unicon-refresh-dev', state.refresh);
  }
  const response = http.request(refresh ? 'POST' : 'GET', input.base + path, null, {
    headers,
    tags: { name: label },
    timeout: '5s',
    redirects: 0,
  });
  let code;
  if (response.status >= 400) {
    try {
      code = response.json('code');
    } catch {
      code = '';
    }
  }
  const outcome =
    response.status >= 200 && response.status < 300
      ? 'admitted'
      : response.status === 429
        ? 'rejected_rate'
        : response.status === 409 && code === 'REFRESH_CONFLICT'
          ? 'conflict'
          : response.status === 503 && code === 'EMAIL_DELIVERY_UNAVAILABLE'
            ? 'delivery_refusal'
            : response.status === 0
              ? 'transport'
              : response.status === 503
                ? 'unavailable'
                : response.status >= 500
                  ? 'server_error'
                  : 'rejected';
  const elapsed = (Date.now() - execution.scenario.startTime) / 1000;
  if (elapsed >= configuration.warmupSeconds) {
    metrics[`${label}_${outcome}_count`].add(1);
    metrics[`${label}_${outcome}_ms`].add(response.timings.duration);
    if (
      outcome === 'rejected' ||
      outcome === 'conflict' ||
      ['server_error', 'unavailable', 'transport'].includes(outcome) ||
      (configuration.operation === 'smoke' && outcome !== 'admitted')
    )
      unexpected.add(1);
  }
  if (refresh && outcome === 'admitted') {
    committedRefresh.add(1);
    const body = response.json();
    const cookie = response.cookies['unicon-refresh-dev'];
    if (!body?.data?.accessToken || !cookie || cookie.length !== 1) {
      unexpected.add(1);
      return;
    }
    state.token = body.data.accessToken;
    state.refresh = cookie[0].value;
  }
  return Date.now() - start;
}
export default function () {
  unexpected.add(0);
  if (!state) {
    state = { ...input.fixtures[execution.vu.idInTest - 1] };
    if (configuration.staggerStart)
      sleep(((execution.vu.idInTest - 1) * configuration.pacingMs) / configuration.vus / 1000);
  }
  const start = Date.now();
  if (configuration.operation === 'smoke') {
    request('event_read');
    request('self_read');
    request('refresh');
    request('self_read');
  } else request(configuration.operation);
  const remaining = configuration.pacingMs - (Date.now() - start);
  if (!['smoke', 'activity_read'].includes(configuration.operation) && remaining > 0)
    sleep(remaining / 1000);
}
export function handleSummary(data) {
  const summary = {};
  for (const name of Object.keys(metrics)) {
    const values = data.metrics[name]?.values;
    if (values)
      summary[name] = Object.fromEntries(
        Object.entries(values).filter(
          ([, value]) => typeof value === 'number' && Number.isFinite(value),
        ),
      );
  }
  summary.committed_refresh_count = {
    count: data.metrics.committed_refresh_count?.values?.count ?? 0,
  };
  summary.elapsed_ms = { count: data.state.testRunDurationMs };
  summary.unexpected_count = { count: data.metrics.unexpected_count?.values?.count ?? 0 };
  return { stdout: `UNICON_SUMMARY:${JSON.stringify(summary)}\n` };
}
