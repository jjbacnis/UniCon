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
const runtime = new AuthRuntime(createTransport('/api'), createQueryClient());
runtime.start();
const harness = {
  runtime,
  adapter: createRealAuthAdapter(runtime),
  restoredFromBFCache: false,
  profileApi: createProfileApi(runtime),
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
