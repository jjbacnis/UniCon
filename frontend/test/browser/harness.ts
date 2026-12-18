/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Exposes the real runtime only inside an isolated browser test entry, never product UI.
 */
import { z } from 'zod';
import { AuthRuntime } from '../../src/features/auth/runtime/auth-runtime';
import { createTransport } from '../../src/api/transport';
import { createQueryClient } from '../../src/app/query-client';
import { createRealAuthAdapter } from '../../src/features/auth/realAuthAdapter';
import { createProfileApi } from '../../src/features/profile/api/profile.api';
import { safeFailure } from '../../src/api/api-error';
import { sessionsResponseSchema } from '../../src/features/sessions/api/sessions.contracts';
const runtime = new AuthRuntime(createTransport('/api'), createQueryClient());
runtime.start();
const trace: string[] = [];
// Synthetic test diagnostics contain protocol phases/codes only, never Access or private DTOs.
function recordTrace(event: string) {
  trace.push(event);
  if (trace.length > 128) trace.shift();
}
const originalRead = runtime.coordinator.read.bind(runtime.coordinator);
runtime.coordinator.read = () => {
  const record = originalRead();
  recordTrace(
    `read:${record.revision}:${record.phase}:${record.ownerId === runtime.coordinator.instanceId}`,
  );
  return record;
};
const originalLock = runtime.coordinator.lock.bind(runtime.coordinator);
runtime.coordinator.lock = (work) =>
  originalLock(async () => {
    recordTrace('enter');
    try {
      return await work();
    } catch (error) {
      recordTrace(`error:${safeFailure(error).code}`);
      throw error;
    } finally {
      recordTrace('exit');
    }
  });
runtime.subscribe(() =>
  recordTrace(`state:${runtime.getSnapshot().status}:${runtime.getSnapshot().failure?.code}`),
);
const harness = {
  trace,
  runtime,
  adapter: createRealAuthAdapter(runtime),
  restoredFromBFCache: false,
  profileApi: createProfileApi(runtime),
  sessions: () => runtime.read('/sessions', sessionsResponseSchema),
  privateRead: () => runtime.cacheRead('private', '/private', z.object({ value: z.string() })),
};
declare global {
  interface Window {
    authTest: typeof harness;
  }
}
window.authTest = harness;
window.addEventListener('pageshow', (event) => {
  harness.restoredFromBFCache = event.persisted;
});
