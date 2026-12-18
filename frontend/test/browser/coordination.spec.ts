/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Exercises real Locks, Channel, storage, cookies and lifecycle fences across isolated browser pages.
 */
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { z } from 'zod';
import { nativeChromium } from './native-chromium';
const origin = 'http://localhost:4176';
const callsSchema = z.object({
  calls: z.array(
    z.object({
      path: z.string(),
      method: z.string(),
      body: z.string(),
      marker: z.string().nullable(),
      contentType: z.string().nullable(),
      hasBearer: z.boolean(),
    }),
  ),
  peak: z.number(),
  sequence: z.number(),
  revoked: z.boolean(),
});
async function fixture(context: BrowserContext) {
  const response = await context.request.get(`${origin}/__fixture/create`);
  const { id } = z.object({ id: z.string() }).parse(await response.json());
  await context.addCookies([{ name: 'fixture', value: id, url: origin }]);
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
  return id;
}
async function open(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto('/test/browser/harness.html');
  await page.waitForFunction(() => !!window.authTest);
  return page;
}
async function forgetMetadata(page: Page) {
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('unicon-auth-coordination', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('TEST_DATABASE_OPEN_FAILED'));
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('fences', 'readwrite');
      transaction.objectStore('fences').delete(window.authTest.runtime.coordinator.key);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(new Error('TEST_DATABASE_DELETE_FAILED'));
    });
    database.close();
    localStorage.removeItem(window.authTest.runtime.coordinator.key);
  });
}
async function invoke(
  page: Page,
  command: 'initializeFreshContext' | 'bootstrap' | 'refresh' | 'logout' | 'selfRevoke',
) {
  return page.evaluate(async (command) => {
    try {
      if (command === 'initializeFreshContext') {
        // Prepare a synthetic returning session only after this runtime's initial bootstrap settled.
        await window.authTest.runtime.bootstrap();
        await window.authTest.runtime.coordinator.lock(async () => {
          const record = window.authTest.runtime.coordinator.read();
          if (record.phase !== 'signedOut' || record.kind !== 'initialize' || record.revision !== 0)
            throw new Error('TEST_CONTEXT_ALREADY_USED');
          await window.authTest.runtime.coordinator.finish(record, 'restoreAllowed');
        });
      } else await window.authTest.runtime[command]();
      return 'ok';
    } catch (error) {
      return error instanceof Error ? error.message : 'failed';
    }
  }, command);
}
async function configure(context: BrowserContext, id: string, data: Record<string, unknown>) {
  await context.request.post(`${origin}/__fixture/configure?id=${id}`, { data });
}
async function status(context: BrowserContext, id: string) {
  return callsSchema.parse(
    await (await context.request.get(`${origin}/__fixture/status?id=${id}`)).json(),
  );
}
async function release(context: BrowserContext, id: string) {
  await context.request.get(`${origin}/__fixture/release?id=${id}`);
}
const state = (page: Page) => page.evaluate(() => window.authTest.runtime.getSnapshot());

test('native focus, reload and Access expiry retain one Session without rotation on tab switches', async ({
  context,
}) => {
  test.setTimeout(30000);
  const id = await fixture(context);
  await configure(context, id, { expiresIn: 10 });
  const browser = await nativeChromium();
  try {
    await browser.send('Storage.setCookies', {
      cookies: [{ name: 'fixture', value: id, url: origin }],
    });
    async function tab() {
      const { targetId } = z
        .object({ targetId: z.string() })
        .parse(await browser.send('Target.createTarget', { url: 'about:blank' }));
      const { sessionId } = z
        .object({ sessionId: z.string() })
        .parse(await browser.send('Target.attachToTarget', { targetId, flatten: true }));
      await browser.send(
        'Page.navigate',
        { url: `${origin}/test/browser/harness.html` },
        sessionId,
      );
      await expect
        .poll(() =>
          browser.evaluate(sessionId, 'Boolean(window.authTest)', z.boolean()).catch(() => false),
        )
        .toBe(true);
      return { targetId, sessionId };
    }
    const a = await tab();
    const evaluate = <T>(page: { sessionId: string }, expression: string, schema: z.ZodType<T>) =>
      browser.evaluate(page.sessionId, expression, schema);
    await evaluate(
      a,
      `(async () => {
      const r = window.authTest.runtime;
      await r.bootstrap();
      const challenge = await r.requestCode('native@campus.example.test');
      await r.verify(challenge.challengeId, '012345');
      r.queries.setQueryData(['private', 'focus-draft'], 'synthetic draft');
      return true;
    })()`,
      z.boolean(),
    );
    const generation = await evaluate(
      a,
      'window.authTest.runtime.getSnapshot().generation',
      z.number(),
    );
    const initialSession = await evaluate(
      a,
      '(async () => (await window.authTest.sessions()).data.currentSessionId)()',
      z.string(),
    );
    const b = await tab();
    const windowSchema = z.object({ windowId: z.number() });
    expect(
      windowSchema.parse(await browser.send('Browser.getWindowForTarget', { targetId: a.targetId }))
        .windowId,
    ).toBe(
      windowSchema.parse(await browser.send('Browser.getWindowForTarget', { targetId: b.targetId }))
        .windowId,
    );
    async function focus(page: { targetId: string; sessionId: string }) {
      await browser.send('Target.activateTarget', { targetId: page.targetId });
      await browser.send('Page.bringToFront', {}, page.sessionId);
      await expect
        .poll(() =>
          evaluate(
            page,
            'document.hasFocus() && document.visibilityState === "visible"',
            z.boolean(),
          ),
        )
        .toBe(true);
    }
    await focus(b);
    await expect.poll(() => evaluate(a, 'document.visibilityState', z.string())).toBe('hidden');
    await expect
      .poll(() => evaluate(b, 'window.authTest.runtime.getSnapshot().status', z.string()))
      .toBe('full');
    for (const page of [a, b, a]) {
      await focus(page);
      expect(await evaluate(page, 'window.authTest.runtime.getSnapshot().status', z.string())).toBe(
        'full',
      );
    }
    expect(
      await evaluate(
        a,
        "window.authTest.runtime.queries.getQueryData(['private', 'focus-draft'])",
        z.string(),
      ),
    ).toBe('synthetic draft');
    expect(await evaluate(a, 'window.authTest.runtime.getSnapshot().generation', z.number())).toBe(
      generation,
    );
    await focus(b);
    const instance = await evaluate(
      b,
      'window.authTest.runtime.coordinator.instanceId',
      z.string(),
    );
    await browser.send('Page.reload', {}, b.sessionId);
    await expect
      .poll(() =>
        evaluate(b, 'window.authTest?.runtime.coordinator.instanceId ?? ""', z.string()).catch(
          () => '',
        ),
      )
      .not.toBe(instance);
    await expect
      .poll(() =>
        evaluate(b, 'window.authTest?.runtime.getSnapshot().status ?? ""', z.string()).catch(
          () => '',
        ),
      )
      .toBe('full');
    expect((await status(context, id)).sequence).toBe(1);

    // Both memory-only Access deadlines expire naturally; concurrent reads share one rotation.
    await new Promise((resolve) => setTimeout(resolve, 10000));
    await Promise.all(
      [a, b].map((page) =>
        evaluate(
          page,
          '(async () => (await window.authTest.profileApi.read()).data.id)()',
          z.string(),
        ),
      ),
    );
    for (const page of [a, b]) {
      await expect
        .poll(() => evaluate(page, 'window.authTest.runtime.getSnapshot().status', z.string()))
        .toBe('full');
      expect(
        await evaluate(
          page,
          '(async () => { const { data } = await window.authTest.sessions(); return { id: data.currentSessionId, count: data.activeCount }; })()',
          z.object({ id: z.string(), count: z.number() }),
        ),
      ).toEqual({ id: initialSession, count: 1 });
    }
    const result = await status(context, id);
    expect(result.sequence).toBe(2);
    expect(result.peak).toBe(1);
    expect(result.calls.filter((call) => call.path === '/auth/request-code')).toHaveLength(1);
    expect(result.calls.filter((call) => call.path === '/auth/verify-code')).toHaveLength(1);
    expect(result.calls.filter((call) => call.path === '/auth/refresh')).toHaveLength(1);
    await evaluate(
      b,
      '(async () => { await window.authTest.runtime.logout(); return true; })()',
      z.boolean(),
    );
    await expect
      .poll(() => evaluate(a, 'window.authTest.runtime.getSnapshot().status', z.string()))
      .toBe('guest');
    expect(await evaluate(b, 'window.authTest.runtime.getSnapshot().status', z.string())).toBe(
      'guest',
    );
    expect(
      await evaluate(
        a,
        'window.authTest.runtime.queries.getQueryCache().getAll().length',
        z.number(),
      ),
    ).toBe(0);
  } finally {
    await browser.close();
  }
});
test('missing metadata isolates a new cookie namespace without sending credentials', async ({
  context,
}) => {
  const id = await fixture(context),
    page = await open(context);
  expect(await invoke(page, 'bootstrap')).toBe('ok');
  expect((await state(page)).status).toBe('guest');
  expect((await status(context, id)).calls).toHaveLength(0);
  expect(await page.evaluate(() => localStorage.length)).toBe(1);
});
test('three simultaneous tabs use one rotation, real HttpOnly cookie and shared memory Access', async ({
  context,
}) => {
  const id = await fixture(context),
    pages = await Promise.all([open(context), open(context), open(context)]);
  const first = pages[0];
  if (!first) throw new Error('Missing page');
  expect(await invoke(first, 'initializeFreshContext')).toBe('ok');
  const results = await Promise.all(pages.map((page) => invoke(page, 'bootstrap')));
  expect(
    results,
    JSON.stringify(
      await Promise.all(pages.map((page) => page.evaluate(() => window.authTest.trace))),
    ),
  ).toEqual(['ok', 'ok', 'ok']);
  for (const page of pages) expect((await state(page)).status).toBe('full');
  const result = await status(context, id);
  expect(result.calls.filter((call) => call.path === '/auth/refresh')).toHaveLength(1);
  expect(result.peak).toBe(1);
  expect(
    (await context.cookies()).find((cookie) => cookie.name.startsWith('synthetic-refresh-'))
      ?.httpOnly,
  ).toBe(true);
  expect(await first.evaluate(() => document.cookie.includes('synthetic-refresh'))).toBe(false);
  const stored = await first.evaluate(() =>
    localStorage.getItem(window.authTest.runtime.coordinator.key),
  );
  expect(stored).not.toMatch(/synthetic-|campus|accessToken|refreshToken|email|profile|tokenHash/);
  const committed = await first.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('unicon-auth-coordination', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('TEST_DATABASE_OPEN_FAILED'));
    });
    try {
      return await new Promise<string>((resolve, reject) => {
        const request = database
          .transaction('fences', 'readonly')
          .objectStore('fences')
          .get(window.authTest.runtime.coordinator.key);
        request.onsuccess = () => {
          const value: unknown = request.result;
          resolve(JSON.stringify(value));
        };
        request.onerror = () => reject(new Error('TEST_DATABASE_READ_FAILED'));
      });
    } finally {
      database.close();
    }
  });
  expect(committed).not.toMatch(
    /synthetic-|campus|accessToken|refreshToken|email|profile|tokenHash/,
  );
});
test('reload handshakes with current peer; delayed unsolicited Access cannot authorize', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  const b = await open(context);
  expect(await invoke(b, 'bootstrap')).toBe('ok');
  await b.reload();
  await b.waitForFunction(() => !!window.authTest);
  expect(await invoke(b, 'bootstrap')).toBe('ok');
  expect((await status(context, id)).sequence).toBe(1);
  await b.evaluate(() => {
    const channel = new BroadcastChannel(window.authTest.runtime.coordinator.channelName);
    const stamp = window.authTest.runtime.coordinator.read();
    channel.postMessage({
      version: 1,
      sender: crypto.randomUUID(),
      messageId: crypto.randomUUID(),
      type: 'reply',
      stamp,
      nonce: crypto.randomUUID(),
      target: window.authTest.runtime.coordinator.instanceId,
      access: { accessToken: 'unsolicited', expiresIn: 900, scope: 'full' },
      remainingMs: 900000,
    });
    channel.close();
  });
  expect((await state(b)).status).toBe('full');
  expect((await status(context, id)).sequence).toBe(1);
});
test('logout tombstone rejects delayed old messages and survives reload without claiming revoke', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  const b = await open(context);
  await invoke(b, 'bootstrap');
  const old = await b.evaluate(() => window.authTest.runtime.coordinator.read());
  await configure(context, id, { behavior: { '/auth/logout': 'cleanupOnly' } });
  await invoke(a, 'logout');
  expect(await state(a)).toMatchObject({ status: 'guest', logout: 'cleanupAcknowledged' });
  expect((await status(context, id)).revoked).toBe(false);
  await b.evaluate((stamp) => {
    const channel = new BroadcastChannel(window.authTest.runtime.coordinator.channelName);
    for (let i = 0; i < 3; i++)
      channel.postMessage({
        version: 1,
        type: 'changed',
        sender: crypto.randomUUID(),
        messageId: crypto.randomUUID(),
        stamp,
      });
    channel.close();
  }, old);
  await b.reload();
  await b.waitForFunction(() => !!window.authTest);
  expect(await invoke(b, 'bootstrap')).toBe('ok');
  expect((await state(b)).status).toBe('guest');
  expect((await status(context, id)).sequence).toBe(1);
});
test('refresh versus logout is serialized and a late refresh cannot undo local logout intent', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  await configure(context, id, { behavior: { '/auth/refresh': 'hold' } });
  const refreshing = invoke(a, 'refresh');
  await expect
    .poll(
      async () =>
        (await status(context, id)).calls.filter((call) => call.path === '/auth/refresh').length,
    )
    .toBe(2);
  const loggingOut = invoke(a, 'logout');
  await release(context, id);
  await Promise.all([refreshing, loggingOut]);
  expect(await state(a)).toMatchObject({ status: 'guest', logout: 'cleanupAcknowledged' });
  expect((await status(context, id)).peak).toBe(1);
});
test('verify versus queued refresh shares the new identity and rejects old private reads', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  const b = await open(context);
  await invoke(b, 'bootstrap');
  await configure(context, id, {
    identity: 'e'.repeat(24),
    behavior: { '/auth/verify-code': 'hold' },
  });
  const verifying = a.evaluate(async () => {
    try {
      await window.authTest.runtime.verify('c'.repeat(43), '012345');
      return 'ok';
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'failed',
        state: window.authTest.runtime.getSnapshot(),
      };
    }
  });
  await expect
    .poll(async () =>
      (await status(context, id)).calls.some((call) => call.path === '/auth/verify-code'),
    )
    .toBe(true);
  const refreshing = invoke(b, 'bootstrap');
  await release(context, id);
  const verified = await verifying;
  expect(verified).toBe('ok');
  expect(await refreshing).toBe('ok');
  expect((await state(a)).userId).toBe('e'.repeat(24));
  expect((await state(b)).userId).toBe('e'.repeat(24));
  expect((await status(context, id)).peak).toBe(1);
  expect(
    (await status(context, id)).calls.filter((call) => call.path === '/auth/refresh'),
  ).toHaveLength(1);
});
test('already-completed profile elevates restricted Session with exact JSON {}', async ({
  context,
}) => {
  const id = await fixture(context);
  await configure(context, id, { scope: 'onboarding', complete: true });
  const a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  expect(await state(a)).toMatchObject({ status: 'onboarding', profileComplete: true });
  const b = await open(context);
  await invoke(b, 'bootstrap');
  await a.evaluate(async () => window.authTest.runtime.complete({ firstName: 'Do not overwrite' }));
  expect((await state(a)).status).toBe('full');
  await invoke(b, 'bootstrap');
  expect((await state(b)).status).toBe('full');
  const call = (await status(context, id)).calls.find(
    (call) => call.path === '/users/me/complete-onboarding',
  );
  expect(call).toMatchObject({
    body: '{}',
    hasBearer: true,
    marker: 'web',
    contentType: 'application/json',
  });
});
test('elevation versus queued refresh never replays old epoch credentials', async ({ context }) => {
  const id = await fixture(context);
  await configure(context, id, { scope: 'onboarding', complete: false });
  const a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  const b = await open(context);
  await invoke(b, 'bootstrap');
  await configure(context, id, { behavior: { '/users/me/complete-onboarding': 'hold' } });
  const completing = a.evaluate(async () =>
    window.authTest.runtime.complete({ firstName: 'Synthetic' }),
  );
  await expect
    .poll(async () =>
      (await status(context, id)).calls.some(
        (call) => call.path === '/users/me/complete-onboarding',
      ),
    )
    .toBe(true);
  const refreshing = invoke(b, 'bootstrap');
  await release(context, id);
  await completing;
  await refreshing;
  expect((await state(b)).status).toBe('full');
  expect((await status(context, id)).peak).toBe(1);
});
for (const mode of [
  'lost',
  'socketLost',
  'malformed',
  'unavailable',
  'postCommitUnavailable',
  'conflict',
])
  test(`ambiguous/conflict ${mode} isolates stale peers and allows sign-in without blind rotation`, async ({
    context,
  }) => {
    const id = await fixture(context),
      a = await open(context);
    await invoke(a, 'initializeFreshContext');
    await invoke(a, 'bootstrap');
    const b = await open(context);
    await invoke(b, 'bootstrap');
    await configure(context, id, { behavior: { '/auth/refresh': mode } });
    expect(await invoke(a, 'refresh')).not.toBe('ok');
    const before = (await status(context, id)).calls.length;
    // Chromium may resend an empty socket-close request internally, before fetch rejects.
    const refreshes = (await status(context, id)).calls.filter(
      (call) => call.path === '/auth/refresh',
    ).length;
    if (mode !== 'socketLost') expect(refreshes).toBe(2);
    expect(await invoke(b, 'bootstrap')).toBe('ok');
    await b.reload();
    await b.waitForFunction(() => !!window.authTest);
    expect(await invoke(b, 'bootstrap')).toBe('ok');
    expect((await state(b)).status).toBe('guest');
    expect((await status(context, id)).calls).toHaveLength(before);
    await configure(context, id, { behavior: {} });
    await b.evaluate(async () => window.authTest.runtime.verify('c'.repeat(43), '012345'));
    await expect.poll(async () => (await state(a)).status).toBe('full');
    expect(
      (await status(context, id)).calls.filter((call) => call.path === '/auth/verify-code'),
    ).toHaveLength(1);
    expect(
      (await status(context, id)).calls.filter((call) => call.path === '/auth/refresh'),
    ).toHaveLength(refreshes);
  });
test('lost holder after request dispatch isolates the cookie namespace before accepting a late response', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  const b = await open(context);
  await invoke(b, 'bootstrap');
  await configure(context, id, { behavior: { '/auth/refresh': 'hold' } });
  const refreshing = invoke(a, 'refresh').catch(() => 'closed');
  await expect
    .poll(
      async () =>
        (await status(context, id)).calls.filter((call) => call.path === '/auth/refresh').length,
    )
    .toBe(2);
  await a.close();
  await refreshing;
  expect(await invoke(b, 'bootstrap')).toBe('ok');
  await release(context, id);
  expect((await state(b)).status).toBe('guest');
});
test('hung live holder cannot be bypassed by lock timeout or a second mutation', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  const b = await open(context);
  await invoke(b, 'bootstrap');
  await configure(context, id, { behavior: { '/auth/refresh': 'hold' } });
  const refreshing = invoke(a, 'refresh');
  await expect
    .poll(
      async () =>
        (await status(context, id)).calls.filter((call) => call.path === '/auth/refresh').length,
    )
    .toBe(2);
  expect(await invoke(b, 'logout')).toBe('COORDINATION_LOCK_TIMEOUT');
  expect((await status(context, id)).calls.some((call) => call.path === '/auth/logout')).toBe(
    false,
  );
  await release(context, id);
  await refreshing;
});
test('read outage does not quarantine settled credentials or require another OTP', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await configure(context, id, { behavior: { '/users/me': 'unavailable' } });
  expect(await invoke(a, 'bootstrap')).toBe('AUTHENTICATION_UNAVAILABLE');
  expect(await a.evaluate(() => window.authTest.runtime.coordinator.read().phase)).toBe('ready');
  await configure(context, id, { behavior: {} });
  expect(await invoke(a, 'bootstrap')).toBe('ok');
  expect((await state(a)).status).toBe('full');
  expect((await status(context, id)).sequence).toBe(1);
});
test('same-runtime settled uncertainty allows explicit cleanup; no revoke claim or automatic sign-in', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  await configure(context, id, { behavior: { '/auth/refresh': 'lost' } });
  await invoke(a, 'refresh');
  expect(await invoke(a, 'logout')).toBe('ok');
  expect(await state(a)).toMatchObject({ status: 'guest', logout: 'cleanupAcknowledged' });
});
test('late private response cannot repopulate cache after logout', async ({ context }) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  const reading = a.evaluate(async () => {
    try {
      await window.authTest.privateRead();
      return 'accepted';
    } catch (error) {
      return error instanceof Error ? error.message : 'failed';
    }
  });
  await expect
    .poll(async () => (await status(context, id)).calls.some((call) => call.path === '/private'))
    .toBe(true);
  await invoke(a, 'logout');
  await release(context, id);
  expect(await reading).toBe('STALE_AUTH_RESULT');
  expect(
    await a.evaluate(() => window.authTest.runtime.queries.getQueryCache().getAll().length),
  ).toBe(0);
});
test('deleted or malformed metadata isolates credentials without replay', async ({ context }) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  await forgetMetadata(a);
  const count = (await status(context, id)).calls.length;
  expect(await invoke(a, 'bootstrap')).toBe('ok');
  await a.evaluate(() => localStorage.setItem(window.authTest.runtime.coordinator.key, '{}'));
  expect(await invoke(a, 'bootstrap')).toBe('ok');
  expect((await status(context, id)).calls).toHaveLength(count);
});
test('page lifecycle reconciliation rejects suspended old state (synthetic lifecycle events)', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  const b = await open(context);
  await invoke(b, 'bootstrap');
  await b.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await invoke(a, 'logout');
  await b.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await expect.poll(async () => (await state(b)).status).toBe('guest');
  expect((await status(context, id)).sequence).toBe(1);
});
test('expired Access read refreshes once; unsupported APIs show recovery instead of guest navigation', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  await configure(context, id, { behavior: { '/users/me': 'expiredOnce' } });
  expect(await a.evaluate(async () => (await window.authTest.profileApi.read()).data.id)).toBe(
    'a'.repeat(24),
  );
  expect((await status(context, id)).sequence).toBe(2);
  const unsupported = await context.newPage();
  await unsupported.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined });
  });
  await unsupported.goto('/feed');
  await expect(unsupported.getByRole('main', { name: 'Session recovery' })).toBeVisible();
  await expect(unsupported.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(unsupported.getByRole('heading', { name: 'Home', exact: true })).toBeHidden();
});
test('actual Back/Forward Cache restore reconciles the retained runtime before private work', async ({
  context,
}) => {
  const id = await fixture(context);
  await context.unrouteAll();
  const a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  const cdp = await context.newCDPSession(a);
  await cdp.send('Page.enable');
  const reasons: string[] = [];
  cdp.on('Page.backForwardCacheNotUsed', (event) => {
    reasons.push(...event.notRestoredExplanations.map((reason) => reason.reason));
  });
  await a.goto('/test/browser/away.html');
  // Playwright goBack assumes network navigation; raw history/CDP observes actual restoration.
  await a.evaluate(() => history.back());
  await expect
    .poll(async () => {
      const result = await cdp.send('Runtime.evaluate', {
        expression: 'window.authTest?.restoredFromBFCache === true',
        returnByValue: true,
      });
      return { restored: result.result.value === true, reasons };
    })
    .toEqual({ restored: true, reasons: [] });
  await expect
    .poll(async () => {
      const result = await cdp.send('Runtime.evaluate', {
        expression: 'window.authTest?.runtime.getSnapshot().status',
        returnByValue: true,
      });
      return result.result.value as unknown;
    })
    .toBe('full');
  expect((await status(context, id)).sequence).toBe(1);
});
test('conflict recovery releases the Web Lock during its bounded wait', async ({ context }) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  const b = await open(context);
  await invoke(b, 'bootstrap');
  const originalLineage = await a.evaluate(
    () => window.authTest.runtime.coordinator.read().lineageId,
  );
  await configure(context, id, { behavior: { '/auth/refresh': 'conflict' } });
  const refreshing = invoke(a, 'refresh');
  await expect
    .poll(async () => b.evaluate(() => window.authTest.runtime.coordinator.read().phase))
    .toBe('conflict');
  expect(
    await b.evaluate(async () =>
      window.authTest.runtime.coordinator.lock(
        () => window.authTest.runtime.coordinator.read().phase,
      ),
    ),
  ).toBe('conflict');
  expect((await status(context, id)).sequence).toBe(1);
  // Either tab may win isolation after the shared deadline. The losing attempt is stale.
  expect(['REFRESH_CONFLICT', 'STALE_AUTH_RESULT']).toContain(await refreshing);
  await expect.poll(async () => (await state(a)).status).toBe('guest');
  await expect.poll(async () => (await state(b)).status).toBe('guest');
  const boundary = await a.evaluate(() => window.authTest.runtime.coordinator.read());
  expect(boundary).toMatchObject({ phase: 'signedOut', kind: 'invalidate' });
  expect(boundary.lineageId).not.toBe(originalLineage);
  expect(await b.evaluate(() => window.authTest.runtime.coordinator.read())).toEqual(boundary);
  expect((await status(context, id)).sequence).toBe(1);
  expect(
    (await status(context, id)).calls.filter((call) => call.path === '/auth/refresh'),
  ).toHaveLength(2);
  expect(await invoke(b, 'bootstrap')).toBe('ok');
});
test('confirmed current revoke and uncertain logout remain distinct from cleanup acknowledgement', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  await configure(context, id, { behavior: { '/auth/logout': 'unavailable' } });
  expect(await invoke(a, 'logout')).toBe('AUTHENTICATION_UNAVAILABLE');
  expect(await state(a)).toMatchObject({ status: 'temporarilyUnavailable', logout: 'uncertain' });
  await configure(context, id, { behavior: {} });
  await invoke(a, 'logout');
  await a.evaluate(async () => window.authTest.runtime.verify('c'.repeat(43), '012345'));
  expect(await invoke(a, 'selfRevoke')).toBe('ok');
  expect(await state(a)).toMatchObject({ status: 'guest', logout: 'confirmedRevoked' });
});
test('metadata write denial and BroadcastChannel absence fail closed before a mutation', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  await a.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Denied', 'SecurityError');
    };
  });
  const count = (await status(context, id)).calls.length;
  expect(await invoke(a, 'refresh')).toBe('COORDINATION_STORAGE_UNAVAILABLE');
  expect((await status(context, id)).calls).toHaveLength(count);
  const b = await context.newPage();
  await b.addInitScript(() => {
    Object.defineProperty(window, 'BroadcastChannel', { value: undefined });
  });
  await b.goto('/feed');
  await expect(b.getByRole('main', { name: 'Session recovery' })).toBeVisible();
  await expect(b.getByRole('heading', { name: 'Home', exact: true })).toBeHidden();
});
for (const fault of ['nonce', 'target', 'revision', 'lineage', 'accessId', 'duplicate'])
  test(`real BroadcastChannel rejects correlated reply fault: ${fault}`, async ({ context }) => {
    await fixture(context);
    const a = await open(context);
    await invoke(a, 'initializeFreshContext');
    await invoke(a, 'bootstrap');
    const accepted = await a.evaluate(async (fault) => {
      const coordinator = window.authTest.runtime.coordinator,
        stamp = coordinator.read();
      const peer = new BroadcastChannel(coordinator.channelName);
      peer.onmessage = (event: MessageEvent<unknown>) => {
        const request = event.data;
        if (
          typeof request !== 'object' ||
          request === null ||
          !('type' in request) ||
          request.type !== 'request' ||
          !('nonce' in request)
        )
          return;
        const reply = {
          version: 1,
          type: 'reply',
          sender: crypto.randomUUID(),
          messageId: crypto.randomUUID(),
          stamp: {
            ...stamp,
            ...(fault === 'revision' ? { revision: stamp.revision + 1 } : {}),
            ...(fault === 'lineage' ? { lineageId: crypto.randomUUID() } : {}),
            ...(fault === 'accessId' ? { accessId: crypto.randomUUID() } : {}),
          },
          nonce: fault === 'nonce' || fault === 'duplicate' ? crypto.randomUUID() : request.nonce,
          target: fault === 'target' ? crypto.randomUUID() : coordinator.instanceId,
          access: { accessToken: 'synthetic-untrusted-peer', expiresIn: 900, scope: 'full' },
          remainingMs: 5000,
        };
        peer.postMessage(reply);
        if (fault === 'duplicate') {
          reply.nonce = request.nonce;
          peer.postMessage(reply);
        }
      };
      try {
        return !!(await coordinator.lock(() => coordinator.peer(stamp)));
      } finally {
        peer.close();
      }
    }, fault);
    expect(accepted).toBe(false);
  });
test('actual simultaneous expiry reads across tabs share one replacement Access', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  const b = await open(context);
  await invoke(b, 'bootstrap');
  // One backend expired classification plus a concurrent explicit refresh exercises the queued loser.
  await configure(context, id, { behavior: { '/users/me': 'expiredOnce' } });
  const results = await Promise.all([
    a.evaluate(async () => (await window.authTest.profileApi.read()).data.id),
    invoke(b, 'refresh'),
  ]).catch(async (error: unknown) => {
    console.log(
      JSON.stringify(
        await Promise.all([a, b].map((page) => page.evaluate(() => window.authTest.trace))),
      ),
    );
    throw error;
  });
  expect(results).toEqual(['a'.repeat(24), 'ok']);
  expect((await status(context, id)).sequence).toBe(2);
});
for (const width of [375, 768, 1440])
  test(`built demo keeps the shared auth flow and responsive layout at ${width}px`, async ({
    context,
  }) => {
    const id = await fixture(context),
      page = await context.newPage();
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/demo.html#/guest/auth');
    await page.getByLabel('Student email').fill('browser@campus.example.test');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    for (const [index, digit] of [...'012345'].entries())
      await page.getByLabel(`Digit ${index + 1}`, { exact: true }).fill(digit);
    await page.getByRole('button', { name: 'Verify', exact: true }).click();
    await page.getByLabel('First name', { exact: true }).fill('Browser');
    await page.getByRole('button', { name: 'Join Unicon', exact: true }).click();
    await expect(page).toHaveURL(/#\/student\/feed$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect((await status(context, id)).calls).toHaveLength(0);
    expect(
      await page.evaluate(() =>
        [...Array(localStorage.length).keys()].some((index) =>
          localStorage.key(index)?.startsWith('unicon.auth.v1:'),
        ),
      ),
    ).toBe(false);
  });
test('built production offers normal sign-in and never falls back to demo', async ({ context }) => {
  const id = await fixture(context),
    page = await context.newPage();
  await page.goto('/auth');
  await expect(page.getByLabel('Student email')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Authentication status' })).toHaveCount(0);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  expect((await status(context, id)).calls).toHaveLength(0);
  await page.getByLabel('Student email').fill('browser@campus.example.test');
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Digit 1', { exact: true }).fill('12');
  // Synthetic lifecycle events reproduce leaving the OTP screen to read email.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByLabel('Digit 1', { exact: true })).toHaveValue('1');
  await expect(page.getByLabel('Digit 2', { exact: true })).toHaveValue('2');
  expect(
    (await status(context, id)).calls.filter((call) => call.path === '/auth/request-code'),
  ).toHaveLength(1);
  await page.getByLabel('Digit 1', { exact: true }).fill('123456');
  await configure(context, id, { behavior: { '/auth/verify-code': 'otpInvalid' } });
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Check the verification code.');
  await expect(page.getByRole('main', { name: 'Session recovery' })).toBeHidden();
  await configure(context, id, { behavior: {} });
  await page.getByLabel('Digit 1', { exact: true }).fill('123456');
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit profile', exact: true })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await expect(page.getByRole('button', { name: 'Edit profile', exact: true })).toBeVisible();
  expect(
    (await status(context, id)).calls.filter((call) => call.path === '/auth/verify-code'),
  ).toHaveLength(2);
  expect(
    (await status(context, id)).calls.filter((call) => call.path === '/auth/refresh'),
  ).toHaveLength(0);

  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await page.getByRole('link', { name: 'Continue as a guest' }).click();
  await page.getByRole('link', { name: 'Join Unicon', exact: true }).first().click();
  const modal = page.getByRole('dialog');
  await expect(modal).toBeVisible();
  await modal.getByLabel('Student email').fill('browser@campus.example.test');
  await modal.getByRole('button', { name: 'Continue', exact: true }).click();
  await modal.getByLabel('Digit 1', { exact: true }).fill('34');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await expect(modal).toBeVisible();
  await expect(modal.getByLabel('Digit 1', { exact: true })).toHaveValue('3');
  await expect(modal.getByLabel('Digit 2', { exact: true })).toHaveValue('4');
  // A real durable logout from a peer must still discard the old modal/challenge.
  const peer = await open(context);
  expect(await invoke(peer, 'logout')).toBe('ok');
  await expect(modal).toBeHidden();
});

test('failure to commit ready after cookie installation quarantines the mutation without replay', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  await a.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- Forward the real store receiver through .call below.
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
      const request = original.call(this, value, key);
      if (
        typeof value === 'object' &&
        value !== null &&
        'phase' in value &&
        value.phase === 'ready'
      )
        this.transaction.abort();
      return request;
    };
  });
  expect(await invoke(a, 'refresh')).toBe('COORDINATION_STORAGE_UNAVAILABLE');
  expect(await a.evaluate(() => window.authTest.runtime.coordinator.read().phase)).toBe(
    'signedOut',
  );
  expect((await status(context, id)).sequence).toBe(2);
  expect(
    (await context.cookies()).find((cookie) => cookie.name.startsWith('synthetic-refresh-'))?.value,
  ).toBe('2');
  expect(await a.evaluate(() => document.cookie.includes('synthetic-refresh'))).toBe(false);
  await a.reload();
  await a.waitForFunction(() => !!window.authTest);
  expect(await invoke(a, 'bootstrap')).toBe('ok');
  expect((await status(context, id)).sequence).toBe(2);
});

test('late old-generation Set-Cookie cannot replace the cookie used after recovery and reload', async ({
  context,
}) => {
  const id = await fixture(context),
    page = await open(context);
  await invoke(page, 'initializeFreshContext');
  await invoke(page, 'bootstrap');
  const old = await page.evaluate(() =>
    window.authTest.runtime.coordinator.read().lineageId.replaceAll('-', ''),
  );
  await configure(context, id, { behavior: { '/auth/refresh': 'hold' } });
  const late = context.request.post(`${origin}/api/auth/refresh`, {
    headers: {
      Origin: origin,
      'X-UniCon-Client': 'web',
      'X-UniCon-Context': old,
    },
  });
  await expect
    .poll(
      async () =>
        (await status(context, id)).calls.filter((call) => call.path === '/auth/refresh').length,
    )
    .toBe(2);
  await forgetMetadata(page);
  await invoke(page, 'bootstrap');
  const current = await page.evaluate(() =>
    window.authTest.runtime.coordinator.read().lineageId.replaceAll('-', ''),
  );
  expect(current).not.toBe(old);
  await page.evaluate(async () => window.authTest.runtime.verify('c'.repeat(43), '123456'));
  const before = (await context.cookies()).find(
    (cookie) => cookie.name === `synthetic-refresh-${current}`,
  )?.value;
  expect(before).toBeTruthy();
  await release(context, id);
  expect((await late).status()).toBe(200);
  expect(
    (await context.cookies()).find((cookie) => cookie.name === `synthetic-refresh-${current}`)
      ?.value,
  ).toBe(before);
  await configure(context, id, { behavior: {} });
  await page.reload();
  await page.waitForFunction(() => !!window.authTest);
  expect(await invoke(page, 'bootstrap')).toBe('ok');
  expect((await state(page)).status).toBe('full');
  expect(
    await page.evaluate(() =>
      window.authTest.runtime.coordinator.read().lineageId.replaceAll('-', ''),
    ),
  ).toBe(current);
  expect(
    (await context.cookies())
      .filter((cookie) => cookie.name.startsWith('synthetic-refresh-'))
      .map((cookie) => cookie.name),
  ).toEqual([`synthetic-refresh-${current}`]);
});

test('a stale pending LocalStorage hint cannot override the committed ready fence at lock handoff', async ({
  context,
}) => {
  const id = await fixture(context),
    page = await open(context);
  await invoke(page, 'initializeFreshContext');
  await invoke(page, 'bootstrap');
  const before = await page.evaluate(async () => {
    const coordinator = window.authTest.runtime.coordinator;
    return coordinator.lock(() => {
      const ready = coordinator.read();
      // Deterministically reproduce the pending snapshot observed in CI after the writer committed ready.
      localStorage.setItem(
        coordinator.key,
        JSON.stringify({ ...ready, phase: 'pending', accessId: null }),
      );
      const observed = coordinator.read();
      localStorage.removeItem(coordinator.key);
      return { ready, observed, missingHint: coordinator.read() };
    });
  });
  expect(before.observed).toEqual(before.ready);
  expect(before.missingHint).toEqual(before.ready);
  expect(await invoke(page, 'bootstrap')).toBe('ok');
  expect((await state(page)).status).toBe('full');
  expect((await status(context, id)).sequence).toBe(1);
  expect(await page.evaluate(() => window.authTest.runtime.coordinator.read().lineageId)).toBe(
    before.ready.lineageId,
  );
});

test('aborted pending metadata commit cannot dispatch a second credential operation', async ({
  context,
}) => {
  const id = await fixture(context),
    page = await open(context);
  await invoke(page, 'initializeFreshContext');
  await invoke(page, 'bootstrap');
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- Forward the real store receiver through .call below.
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
      const request = original.call(this, value, key);
      if (
        typeof value === 'object' &&
        value !== null &&
        'phase' in value &&
        value.phase === 'pending'
      )
        this.transaction.abort();
      return request;
    };
  });
  expect(await invoke(page, 'refresh')).toBe('COORDINATION_STORAGE_UNAVAILABLE');
  expect(
    (await status(context, id)).calls.filter((call) => call.path === '/auth/refresh'),
  ).toHaveLength(1);
  expect(
    await page.evaluate(() =>
      window.authTest.runtime.coordinator.lock(
        () => window.authTest.runtime.coordinator.read().phase,
      ),
    ),
  ).toBe('ready');
  expect((await state(page)).status).toBe('temporarilyUnavailable');
});

test('nonmutating 429 retains shared Access and prevents bootstrap rotation after reload', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  const b = await open(context);
  await invoke(b, 'bootstrap');
  await configure(context, id, { behavior: { '/auth/refresh': 'rateLimited' } });
  expect(await invoke(a, 'refresh')).toBe('RATE_LIMIT_EXCEEDED');
  await expect.poll(async () => (await state(b)).status).toBe('full');
  expect(await invoke(a, 'bootstrap')).toBe('ok');
  expect(await invoke(b, 'bootstrap')).toBe('ok');
  expect((await status(context, id)).sequence).toBe(1);
  // With no live Access holder, reload must honor the shared server deadline.
  await a.close();
  await b.reload();
  await b.waitForFunction(() => !!window.authTest);
  expect(await invoke(b, 'bootstrap')).toBe('RATE_LIMIT_EXCEEDED');
  expect(
    (await status(context, id)).calls.filter((call) => call.path === '/auth/refresh'),
  ).toHaveLength(2);
  expect(await b.evaluate(() => window.authTest.runtime.coordinator.read().phase)).toBe('ready');
});

test('logout initiator adopts a peer new sign-in and both tabs share one new Session', async ({
  context,
}) => {
  const id = await fixture(context),
    a = await open(context);
  await invoke(a, 'initializeFreshContext');
  await invoke(a, 'bootstrap');
  const b = await open(context);
  await invoke(b, 'bootstrap');
  const previous = await a.evaluate(
    async () => (await window.authTest.sessions()).data.currentSessionId,
  );
  await invoke(a, 'logout');
  await expect.poll(async () => (await state(b)).status).toBe('guest');
  await b.evaluate(async () => window.authTest.runtime.verify('c'.repeat(43), '012345'));
  await expect.poll(async () => (await state(a)).status).toBe('full');
  const current = await a.evaluate(
    async () => (await window.authTest.sessions()).data.currentSessionId,
  );
  expect(current).not.toBe(previous);
  expect(
    await b.evaluate(async () => (await window.authTest.sessions()).data.currentSessionId),
  ).toBe(current);
  await a.bringToFront();
  await b.reload();
  await b.waitForFunction(() => !!window.authTest);
  expect(await invoke(b, 'bootstrap')).toBe('ok');
  expect((await state(b)).status).toBe('full');
  const calls = (await status(context, id)).calls;
  expect(calls.filter((call) => call.path === '/auth/verify-code')).toHaveLength(1);
  expect(calls.filter((call) => call.path === '/auth/refresh')).toHaveLength(1);
});
