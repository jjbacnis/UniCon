/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Tests runtime/Query invariants with explicitly mocked Locks and Channel; real browser proof is separate.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createQueryClient } from '../../../app/query-client';
import { createTransport } from '../../../api/transport';
import { AuthRuntime } from './auth-runtime';
import { fenceSchema } from './browser-coordinator';
import { createProfileApi } from '../../profile/api/profile.api';
import {
  accessFixture,
  jsonResponse,
  mockCoordination,
  profileFixture,
  success,
} from './test-fixtures';
const runtimes: AuthRuntime[] = [];
beforeEach(mockCoordination);
afterEach(() => {
  for (const runtime of runtimes.splice(0)) runtime.dispose();
  vi.restoreAllMocks();
});
async function setup(scope: 'full' | 'onboarding' = 'full', complete = true) {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation((input) =>
      Promise.resolve(
        (typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url
        ).endsWith('/auth/refresh')
          ? success(accessFixture(scope))
          : success(profileFixture(complete)),
      ),
    );
  const runtime = new AuthRuntime(createTransport('/api', fetcher), createQueryClient());
  runtimes.push(runtime);
  await runtime.initializeFreshContext();
  return { runtime, fetcher };
}
test('missing metadata initializes safely; a corrupt hint cannot replace committed metadata', async () => {
  const fetcher = vi.fn<typeof fetch>();
  const runtime = new AuthRuntime(createTransport('/api', fetcher), createQueryClient());
  runtimes.push(runtime);
  await runtime.bootstrap();
  const previous = runtime.coordinator.read();
  expect(previous.phase).toBe('signedOut');
  localStorage.setItem(runtime.coordinator.key, '{}');
  await runtime.bootstrap();
  expect(runtime.coordinator.read().lineageId).toBe(previous.lineageId);
  expect(runtime.getSnapshot().status).toBe('guest');
  expect(fetcher).not.toHaveBeenCalled();
});
test('bootstrap single-flight stores only server DTOs and metadata; reload uses a peer without rotation', async () => {
  const { runtime, fetcher } = await setup();
  await Promise.all([runtime.bootstrap(), runtime.bootstrap(), runtime.bootstrap()]);
  expect(runtime.getSnapshot().status).toBe('full');
  expect(
    fetcher.mock.calls.filter(([path]) =>
      (typeof path === 'string' ? path : path instanceof URL ? path.href : path.url).endsWith(
        '/auth/refresh',
      ),
    ),
  ).toHaveLength(1);
  const peer = new AuthRuntime(createTransport('/api', fetcher), createQueryClient());
  runtimes.push(peer);
  await peer.bootstrap();
  expect(peer.getSnapshot().status).toBe('full');
  expect(
    fetcher.mock.calls.filter(([path]) =>
      (typeof path === 'string' ? path : path instanceof URL ? path.href : path.url).endsWith(
        '/auth/refresh',
      ),
    ),
  ).toHaveLength(1);
  const stored = localStorage.getItem(runtime.coordinator.key);
  expect(fenceSchema.safeParse(JSON.parse(stored ?? '{}') as unknown).success).toBe(true);
  for (const value of [
    stored,
    JSON.stringify(
      runtime.queries
        .getQueryCache()
        .getAll()
        .map((query) => query.state.data),
    ),
    JSON.stringify(runtime.getSnapshot()),
  ])
    expect(value).not.toContain('synthetic-memory-access');
  expect(runtime.queries.getMutationCache().getAll()).toHaveLength(0);
});
test('read network/503 failure retains ready Access and retries read without OTP/rotation', async () => {
  const { runtime, fetcher } = await setup();
  let readsFail = true;
  fetcher.mockImplementation((input) =>
    Promise.resolve(
      (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).endsWith(
        '/auth/refresh',
      )
        ? success(accessFixture())
        : readsFail
          ? jsonResponse(
              { success: false, code: 'AUTHENTICATION_UNAVAILABLE', message: 'Unavailable' },
              503,
            )
          : success(profileFixture()),
    ),
  );
  await expect(runtime.bootstrap()).rejects.toMatchObject({ status: 503 });
  expect(runtime.coordinator.read().phase).toBe('ready');
  expect(runtime.getSnapshot().status).toBe('temporarilyUnavailable');
  readsFail = false;
  await runtime.bootstrap();
  expect(runtime.getSnapshot().status).toBe('full');
  expect(
    fetcher.mock.calls.filter(([path]) =>
      (typeof path === 'string' ? path : path instanceof URL ? path.href : path.url).endsWith(
        '/auth/refresh',
      ),
    ),
  ).toHaveLength(1);
});
test('hidden visibility preserves Access, cache and peer sharing', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  const snapshot = runtime.getSnapshot();
  runtime.queries.setQueryData(['private', 'draft'], 'synthetic draft');
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
  expect(runtime.getSnapshot()).toBe(snapshot);
  expect(runtime.queries.getQueryData(['private', 'draft'])).toBe('synthetic draft');
  const peer = new AuthRuntime(createTransport('/api', fetcher), createQueryClient());
  runtimes.push(peer);
  await peer.bootstrap();
  expect(peer.getSnapshot().status).toBe('full');
  expect(
    fetcher.mock.calls.filter(
      ([path]) => typeof path === 'string' && path.endsWith('/auth/refresh'),
    ),
  ).toHaveLength(1);
});
test('peer refresh reconciles automatically without clearing same-lifecycle private data', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  const peerFetch = vi
    .fn<typeof fetch>()
    .mockImplementation((path) =>
      Promise.resolve(
        typeof path === 'string' && path.endsWith('/auth/refresh')
          ? success(accessFixture())
          : success(profileFixture()),
      ),
    );
  const peer = new AuthRuntime(createTransport('/api', peerFetch), createQueryClient());
  runtimes.push(peer);
  await peer.bootstrap();
  runtime.queries.setQueryData(['private', 'draft'], 'synthetic draft');
  const generation = runtime.getSnapshot().generation;
  fetcher.mockClear();
  await peer.refresh();
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledWith('/api/users/me', expect.anything()));
  await vi.waitFor(() => expect(runtime.getSnapshot().status).toBe('full'));
  expect(runtime.getSnapshot().generation).toBe(generation);
  expect(runtime.queries.getQueryData(['private', 'draft'])).toBe('synthetic draft');
  expect(
    fetcher.mock.calls.some(([path]) => typeof path === 'string' && path.endsWith('/auth/refresh')),
  ).toBe(false);
  expect(
    peerFetch.mock.calls.filter(
      ([path]) => typeof path === 'string' && path.endsWith('/auth/refresh'),
    ),
  ).toHaveLength(1);
});
test('stale pending hint reconciles against committed IndexedDB without clearing the cache', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  const ready = runtime.coordinator.read();
  runtime.queries.setQueryData(['private', 'draft'], 'synthetic draft');
  const stale = JSON.stringify({ ...ready, phase: 'pending', accessId: null });
  localStorage.setItem(runtime.coordinator.key, stale);
  window.dispatchEvent(
    new StorageEvent('storage', { key: runtime.coordinator.key, newValue: stale }),
  );
  await vi.waitFor(() => expect(runtime.coordinator.read()).toEqual(ready));
  expect(runtime.queries.getQueryData(['private', 'draft'])).toBe('synthetic draft');
  expect(runtime.getSnapshot().status).toBe('full');
  expect(
    fetcher.mock.calls.filter(
      ([path]) => typeof path === 'string' && path.endsWith('/auth/refresh'),
    ),
  ).toHaveLength(1);
});
test('pageshow waits for a suspended self read to unwind before restoring settled Access', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  let finish: (response: Response) => void = () => {};
  fetcher.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
  );
  const reading = runtime.bootstrap().catch(() => {});
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
  window.dispatchEvent(new PageTransitionEvent('pagehide'));
  expect(runtime.getSelf()).toBeUndefined();
  expect(runtime.queries.getQueryCache().getAll()).toHaveLength(0);
  window.dispatchEvent(new PageTransitionEvent('pageshow'));
  finish(success(profileFixture()));
  await reading;
  await vi.waitFor(() => expect(runtime.getSnapshot().status).toBe('full'));
  expect(runtime.getSelf()?.id).toBe('a'.repeat(24));
  expect(
    fetcher.mock.calls.filter(
      ([path]) => typeof path === 'string' && path.endsWith('/auth/refresh'),
    ),
  ).toHaveLength(1);
});
test('peer logout clears private state before its held request completes', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  const peer = new AuthRuntime(createTransport('/api', fetcher), createQueryClient());
  runtimes.push(peer);
  await peer.bootstrap();
  let finish: (response: Response) => void = () => {};
  fetcher.mockImplementation(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
  );
  const loggingOut = peer.logout();
  await vi.waitFor(() => expect(runtime.getSelf()).toBeUndefined());
  expect(runtime.queries.getQueryCache().getAll()).toHaveLength(0);
  expect(runtime.getSnapshot().status).toBe('temporarilyUnavailable');
  finish(new Response(null, { status: 204 }));
  await loggingOut;
  await vi.waitFor(() => expect(runtime.getSnapshot().status).toBe('guest'));
});
test('peer identity change clears the previous lifecycle before adopting the new profile', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  const peer = new AuthRuntime(createTransport('/api', fetcher), createQueryClient());
  runtimes.push(peer);
  await peer.bootstrap();
  runtime.queries.setQueryData(['private', 'old-draft'], 'synthetic previous identity');
  let finish: (response: Response) => void = () => {};
  fetcher.mockImplementation((url) =>
    typeof url === 'string' && url.endsWith('/auth/verify-code')
      ? new Promise<Response>((resolve) => {
          finish = resolve;
        })
      : Promise.resolve(success(profileFixture(true, 'e'.repeat(24)))),
  );
  const verifying = peer.verify('c'.repeat(43), '012345');
  await vi.waitFor(() => expect(runtime.getSelf()).toBeUndefined());
  expect(runtime.queries.getQueryCache().getAll()).toHaveLength(0);
  finish(success(accessFixture()));
  await verifying;
  await vi.waitFor(() => expect(runtime.getSnapshot().userId).toBe('e'.repeat(24)));
  expect(runtime.queries.getQueryData(['private', 'old-draft'])).toBeUndefined();
});
test('ambiguous refresh isolates its namespace without replay and permits a new sign-in', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  const before = runtime.coordinator.read();
  fetcher.mockRejectedValue(new TypeError('network contains sensitive details'));
  await expect(runtime.refresh()).rejects.toMatchObject({ kind: 'network' });
  expect(runtime.coordinator.read().phase).toBe('signedOut');
  expect(runtime.coordinator.read().lineageId).not.toBe(before.lineageId);
  expect(runtime.getSelf()).toBeUndefined();
  const count = fetcher.mock.calls.length;
  await runtime.bootstrap();
  const reload = new AuthRuntime(createTransport('/api', fetcher), createQueryClient());
  runtimes.push(reload);
  await reload.bootstrap();
  expect(reload.getSnapshot().status).toBe('guest');
  expect(fetcher).toHaveBeenCalledTimes(count);
});
test('orphan pending isolates its namespace without dispatching a credential request', async () => {
  const { runtime, fetcher } = await setup();
  const before = await runtime.coordinator.lock(() =>
    runtime.coordinator.begin(runtime.coordinator.read(), 'refresh'),
  );
  await runtime.bootstrap();
  expect(runtime.coordinator.read().phase).toBe('signedOut');
  expect(runtime.coordinator.read().lineageId).not.toBe(before.lineageId);
  expect(fetcher).not.toHaveBeenCalled();
});
test('complete profile with onboarding Session elevates with exact empty JSON and full-only success', async () => {
  const { runtime, fetcher } = await setup('onboarding');
  await runtime.bootstrap();
  expect(runtime.getSnapshot()).toMatchObject({ status: 'onboarding', profileComplete: true });
  fetcher.mockImplementation((input) =>
    Promise.resolve(
      (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).endsWith(
        '/complete-onboarding',
      )
        ? success(accessFixture())
        : success(profileFixture()),
    ),
  );
  await runtime.complete({ firstName: 'Must not overwrite' });
  const options = fetcher.mock.calls.find(([path]) =>
    (typeof path === 'string' ? path : path instanceof URL ? path.href : path.url).endsWith(
      '/complete-onboarding',
    ),
  )?.[1];
  expect(options?.body).toBe('{}');
  expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer synthetic-memory-access');
  expect(runtime.getSnapshot().status).toBe('full');
});
test('full scope with incomplete profile fails closed and does not publish profile', async () => {
  const { runtime } = await setup('full', false);
  await expect(runtime.bootstrap()).rejects.toMatchObject({ code: 'INCONSISTENT_PROFILE_SCOPE' });
  expect(runtime.getSnapshot().status).toBe('temporarilyUnavailable');
  expect(runtime.getSelf()).toBeUndefined();
});
test('logout 204 confirms cleanup only and suppresses reload restoration', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  fetcher.mockResolvedValue(new Response(null, { status: 204 }));
  await runtime.logout();
  expect(runtime.getSnapshot()).toMatchObject({ status: 'guest', logout: 'cleanupAcknowledged' });
  expect(runtime.queries.getQueryCache().getAll()).toHaveLength(0);
  const count = fetcher.mock.calls.length;
  const reload = new AuthRuntime(createTransport('/api', fetcher), createQueryClient());
  runtimes.push(reload);
  await reload.bootstrap();
  expect(reload.getSnapshot()).toMatchObject({ status: 'guest', logout: 'localAbsent' });
  expect(fetcher).toHaveBeenCalledTimes(count);
});
test('late private result cannot repopulate Query after logout', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  let finish: (response: Response) => void = () => {};
  fetcher.mockImplementation((input) =>
    (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).endsWith(
      '/private',
    )
      ? new Promise<Response>((resolve) => {
          finish = resolve;
        })
      : Promise.resolve(new Response(null, { status: 204 })),
  );
  const reading = runtime.cacheRead('private', '/private', z.object({ value: z.string() }));
  await vi.waitFor(() =>
    expect(
      fetcher.mock.calls.some(([path]) =>
        (typeof path === 'string' ? path : path instanceof URL ? path.href : path.url).endsWith(
          '/private',
        ),
      ),
    ).toBe(true),
  );
  await runtime.logout();
  const rejected = expect(reading).rejects.toMatchObject({ kind: 'stale' });
  finish(jsonResponse({ value: 'private' }));
  await rejected;
  expect(runtime.queries.getQueryCache().getAll()).toHaveLength(0);
});
test.each(['SESSION_REVOKED', 'SESSION_EXPIRED', 'ACCOUNT_UNAVAILABLE'])(
  'current %s ends local authorization without generic 401 refresh loop',
  async (code) => {
    const { runtime, fetcher } = await setup();
    await runtime.bootstrap();
    fetcher.mockResolvedValue(jsonResponse({ success: false, code, message: 'Denied' }, 401));
    await expect(runtime.read('/users/me', z.unknown())).rejects.toMatchObject({ code });
    expect(runtime.getSnapshot()).toMatchObject({
      status: 'guest',
      logout: code === 'SESSION_REVOKED' ? 'confirmedRevoked' : 'localAbsent',
    });
    expect(runtime.coordinator.read().phase).toBe('signedOut');
  },
);
test('delayed expired response reuses a completed same-lifecycle refresh instead of rotating again', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  let finish: (response: Response) => void = () => {};
  let delayed = true;
  fetcher.mockImplementation((input) => {
    if (typeof input === 'string' && input.endsWith('/delayed')) {
      if (delayed) {
        delayed = false;
        return new Promise<Response>((resolve) => {
          finish = resolve;
        });
      }
      return Promise.resolve(jsonResponse({ value: 'current' }));
    }
    return Promise.resolve(
      typeof input === 'string' && input.endsWith('/auth/refresh')
        ? success(accessFixture())
        : success(profileFixture()),
    );
  });
  const reading = runtime.read('/delayed', z.object({ value: z.string() }));
  await vi.waitFor(() =>
    expect(
      fetcher.mock.calls.some(([input]) => typeof input === 'string' && input.endsWith('/delayed')),
    ).toBe(true),
  );
  await runtime.refresh();
  finish(jsonResponse({ success: false, code: 'ACCESS_TOKEN_EXPIRED', message: 'Expired' }, 401));
  expect(await reading).toEqual({ value: 'current' });
  expect(
    fetcher.mock.calls.filter(
      ([input]) => typeof input === 'string' && input.endsWith('/auth/refresh'),
    ),
  ).toHaveLength(2);
});
test('ordinary Bearer mutation is never replayed on expired Access or network failure', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  fetcher.mockImplementation((input) =>
    Promise.resolve(
      typeof input === 'string' && input.endsWith('/users/me')
        ? success(profileFixture())
        : jsonResponse({ success: false, code: 'ACCESS_TOKEN_EXPIRED', message: 'Expired' }, 401),
    ),
  );
  await expect(
    runtime.write('/mutation', z.unknown(), { method: 'PATCH', json: { bio: 'synthetic' } }),
  ).rejects.toMatchObject({ code: 'ACCESS_TOKEN_EXPIRED' });
  expect(
    fetcher.mock.calls.filter(
      ([input]) => typeof input === 'string' && input.endsWith('/mutation'),
    ),
  ).toHaveLength(1);
  expect(runtime.coordinator.read().phase).toBe('ready');
});
test('metadata read failure and channel decode failure invalidate local state without a credential request', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  const count = fetcher.mock.calls.length;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Denied', 'SecurityError');
  });
  await expect(runtime.bootstrap()).rejects.toMatchObject({
    code: 'COORDINATION_STORAGE_UNAVAILABLE',
  });
  expect(runtime.getSelf()).toBeUndefined();
  expect(runtime.queries.getQueryCache().getAll()).toHaveLength(0);
  expect(fetcher).toHaveBeenCalledTimes(count);
});
test('profile API preserves the canonical DTO cache shape used by the shared auth adapter', async () => {
  const { runtime } = await setup();
  await runtime.bootstrap();
  const result = await createProfileApi(runtime).read();
  expect(runtime.getSelf()?.id).toBe(result.data.id);
  expect(runtime.getSelf()).not.toHaveProperty('data');
});
test('verify queued before a logout boundary cannot create a new Session after that boundary', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  let release = () => {},
    entered = false;
  const barrier = runtime.coordinator.lock(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
        entered = true;
      }),
  );
  await vi.waitFor(() => expect(entered).toBe(true));
  const logout = runtime.logout();
  const verify = runtime.verify('c'.repeat(43), '012345');
  const rejected = expect(verify).rejects.toMatchObject({ kind: 'stale' });
  fetcher.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })));
  release();
  await barrier;
  await logout;
  await rejected;
  expect(
    fetcher.mock.calls.some(
      ([input]) => typeof input === 'string' && input.endsWith('/auth/verify-code'),
    ),
  ).toBe(false);
});

test('unavailable IndexedDB cannot fall back to a LocalStorage-only credential mutation', async () => {
  vi.stubGlobal('indexedDB', {
    open: () => {
      throw new DOMException('Denied', 'SecurityError');
    },
  });
  const fetcher = vi.fn<typeof fetch>();
  const runtime = new AuthRuntime(createTransport('/api', fetcher), createQueryClient());
  runtimes.push(runtime);
  await expect(runtime.bootstrap()).rejects.toMatchObject({
    code: 'COORDINATION_STORAGE_UNAVAILABLE',
  });
  expect(fetcher).not.toHaveBeenCalled();
  expect(runtime.getSelf()).toBeUndefined();
});

test('429 preserves settled Access and shares a deadline without repeated rotations', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  const retryAt = Date.now() + 60000;
  fetcher.mockResolvedValueOnce(
    jsonResponse({ success: false, code: 'RATE_LIMIT_EXCEEDED', message: 'Wait' }, 429, {
      'Retry-After': '60',
    }),
  );
  await expect(runtime.refresh()).rejects.toMatchObject({ status: 429 });
  expect(runtime.coordinator.read()).toMatchObject({ phase: 'ready' });
  expect(runtime.coordinator.read().retryAt).toBeGreaterThanOrEqual(retryAt - 1000);
  const peer = new AuthRuntime(createTransport('/api', fetcher), createQueryClient());
  runtimes.push(peer);
  await peer.bootstrap();
  expect(peer.getSnapshot().status).toBe('full');
  const count = fetcher.mock.calls.length;
  peer.dispose();
  runtime.dispose();
  const reload = new AuthRuntime(createTransport('/api', fetcher), createQueryClient());
  runtimes.push(reload);
  await expect(reload.bootstrap()).rejects.toMatchObject({ status: 429 });
  expect(fetcher).toHaveBeenCalledTimes(count);
  expect(reload.coordinator.read().phase).toBe('ready');
});

test.each(['refresh', 'complete'] as const)(
  '%s conflict adopts only a newer exact peer result before recovery',
  async (kind) => {
    const { runtime, fetcher } = await setup(kind === 'complete' ? 'onboarding' : 'full');
    await runtime.bootstrap();
    fetcher.mockImplementation((url) =>
      Promise.resolve(
        typeof url === 'string' &&
          url.endsWith(kind === 'complete' ? '/complete-onboarding' : '/auth/refresh')
          ? jsonResponse({ success: false, code: 'REFRESH_CONFLICT', message: 'Conflict' }, 409)
          : success(profileFixture()),
      ),
    );
    const operation = kind === 'complete' ? runtime.complete() : runtime.refresh();
    await vi.waitFor(() => expect(runtime.coordinator.read().phase).toBe('conflict'));
    const conflict = runtime.coordinator.read();
    expect(runtime.getSelf()).toBeUndefined();
    // Model the other holder's confirmed result, not another HTTP attempt by this runtime.
    await runtime.coordinator.lock(async () => {
      const pending = await runtime.coordinator.begin(runtime.coordinator.read(), 'refresh');
      const ready = await runtime.coordinator.finish(pending, 'ready');
      vi.spyOn(runtime.coordinator, 'peer').mockImplementation((fence) => {
        expect(fence).toEqual(ready);
        return Promise.resolve({
          fence: ready,
          access: accessFixture(),
          deadline: performance.now() + 60000,
        });
      });
    });
    await operation;
    expect(runtime.getSnapshot().status).toBe('full');
    expect(runtime.coordinator.read().lineageId).toBe(conflict.lineageId);
    expect(
      fetcher.mock.calls.filter(
        ([url]) =>
          typeof url === 'string' &&
          (url.endsWith('/auth/refresh') || url.endsWith('/complete-onboarding')),
      ),
    ).toHaveLength(2);
  },
);

test('conflict with no winner ends within a bounded wait and never replays on reload', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  const before = runtime.coordinator.read();
  fetcher.mockResolvedValueOnce(
    jsonResponse({ success: false, code: 'REFRESH_CONFLICT', message: 'Conflict' }, 409),
  );
  const started = performance.now();
  const operation = runtime.refresh();
  const rejected = expect(operation).rejects.toMatchObject({ code: 'REFRESH_CONFLICT' });
  await vi.waitFor(() => expect(runtime.coordinator.read().phase).toBe('conflict'));
  expect(runtime.coordinator.read().lineageId).toBe(before.lineageId);
  expect(await runtime.coordinator.lock(() => runtime.coordinator.read().phase)).toBe('conflict');
  await rejected;
  expect(performance.now() - started).toBeLessThan(4000);
  expect(runtime.getSnapshot().status).toBe('guest');
  expect(runtime.coordinator.read()).toMatchObject({ phase: 'signedOut', kind: 'invalidate' });
  const count = fetcher.mock.calls.length;
  await runtime.bootstrap();
  expect(fetcher).toHaveBeenCalledTimes(count);
});

test('logout supersedes a waiting conflict without resetting the newer boundary', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  fetcher.mockResolvedValueOnce(
    jsonResponse({ success: false, code: 'REFRESH_CONFLICT', message: 'Conflict' }, 409),
  );
  const rejected = expect(runtime.refresh()).rejects.toMatchObject({ kind: 'stale' });
  await vi.waitFor(() => expect(runtime.coordinator.read().phase).toBe('conflict'));
  fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await runtime.logout();
  const logout = runtime.coordinator.read();
  await rejected;
  expect(runtime.coordinator.read()).toEqual(logout);
  expect(runtime.getSnapshot().status).toBe('guest');
});

test('completion conflict cannot accept a peer that still has onboarding scope', async () => {
  const { runtime, fetcher } = await setup('onboarding');
  await runtime.bootstrap();
  fetcher.mockImplementation((url) =>
    Promise.resolve(
      typeof url === 'string' && url.endsWith('/complete-onboarding')
        ? jsonResponse({ success: false, code: 'REFRESH_CONFLICT', message: 'Conflict' }, 409)
        : success(profileFixture()),
    ),
  );
  const rejected = expect(runtime.complete()).rejects.toMatchObject({ code: 'REFRESH_CONFLICT' });
  await vi.waitFor(() => expect(runtime.coordinator.read().phase).toBe('conflict'));
  await runtime.coordinator.lock(async () => {
    const pending = await runtime.coordinator.begin(runtime.coordinator.read(), 'refresh');
    const ready = await runtime.coordinator.finish(pending, 'ready');
    vi.spyOn(runtime.coordinator, 'peer').mockResolvedValue({
      fence: ready,
      access: accessFixture('onboarding'),
      deadline: performance.now() + 60000,
    });
  });
  await rejected;
  expect(runtime.getSnapshot().status).toBe('guest');
  expect(runtime.coordinator.read().phase).toBe('signedOut');
});

test('a new explicit sign-in supersedes waiting conflict without losing its result', async () => {
  const { runtime, fetcher } = await setup();
  await runtime.bootstrap();
  fetcher.mockResolvedValueOnce(
    jsonResponse({ success: false, code: 'REFRESH_CONFLICT', message: 'Conflict' }, 409),
  );
  const rejected = expect(runtime.refresh()).rejects.toMatchObject({ kind: 'stale' });
  await vi.waitFor(() => expect(runtime.coordinator.read().phase).toBe('conflict'));
  fetcher.mockImplementation((url) =>
    Promise.resolve(
      typeof url === 'string' && url.endsWith('/auth/verify-code')
        ? success(accessFixture())
        : success(profileFixture()),
    ),
  );
  await runtime.verify('c'.repeat(43), '012345');
  const ready = runtime.coordinator.read();
  await rejected;
  await vi.waitFor(() => expect(runtime.getSnapshot().status).toBe('full'));
  expect(runtime.coordinator.read()).toEqual(ready);
  expect(
    fetcher.mock.calls.filter(([url]) => typeof url === 'string' && url.endsWith('/auth/refresh')),
  ).toHaveLength(2);
});
