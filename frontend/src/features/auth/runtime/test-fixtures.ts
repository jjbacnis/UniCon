/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Supplies synthetic unit fixtures and explicitly mocked browser coordination, never browser evidence.
 */
import { vi } from 'vitest';
export const profileFixture = (complete = true, id = 'a'.repeat(24)) => ({
  id,
  email: 'review@campus.example.test',
  emailVerifiedAt: '2026-01-01T00:00:00.000Z',
  institution: {
    id: 'b'.repeat(24),
    name: 'Synthetic College',
    shortName: 'Synthetic',
    slug: 'synthetic-college',
  },
  ...(complete ? { firstName: 'Review' } : {}),
  onboardingCompletedAt: complete ? '2026-01-01T00:00:00.000Z' : null,
  onboardingState: complete ? 'complete' : 'incomplete',
  birthday: null,
  bio: null,
  education: { program: null, semester: null, expectedGraduation: null },
  lifestyle: { homeCountry: null, city: null, housing: null, languages: null },
  privacy: {
    profile: 'private',
    presence: 'hidden',
    fields: Object.fromEntries(
      [
        'lastName',
        'birthday',
        'bio',
        'program',
        'semester',
        'expectedGraduation',
        'homeCountry',
        'city',
        'housing',
        'languages',
      ].map((key) => [key, 'onlyMe']),
    ),
  },
});
export const jsonResponse = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
export const success = (data: unknown) => jsonResponse({ success: true, data });
export const accessFixture = (scope: 'full' | 'onboarding' = 'full') => ({
  accessToken: 'synthetic-memory-access',
  expiresIn: 900,
  scope,
});
export function mockCoordination() {
  const channels = new Map<string, Set<FakeChannel>>();
  class FakeChannel {
    onmessage: ((event: MessageEvent<unknown>) => void) | undefined;
    onmessageerror: (() => void) | undefined;
    constructor(readonly name: string) {
      const group = channels.get(name) ?? new Set<FakeChannel>();
      group.add(this);
      channels.set(name, group);
    }
    postMessage(data: unknown) {
      const copy: unknown = structuredClone(data);
      for (const channel of channels.get(this.name) ?? [])
        if (channel !== this)
          queueMicrotask(() => channel.onmessage?.(new MessageEvent('message', { data: copy })));
    }
    close() {
      channels.get(this.name)?.delete(this);
    }
  }
  let tail = Promise.resolve();
  const locks = {
    request: async <T>(
      _name: string,
      options: { signal: AbortSignal },
      callback: () => Promise<T>,
    ) => {
      const before = tail;
      let release = () => {};
      tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      await before;
      try {
        if (options.signal.aborted) throw new Error();
        return await callback();
      } finally {
        release();
      }
    },
  };
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  Object.defineProperty(navigator, 'locks', { configurable: true, value: locks });
  // This deliberately small IDB double checks runtime orchestration, not browser storage ordering.
  const records = new Map<string, unknown>();
  const database = {
    createObjectStore: () => {},
    close: () => {},
    transaction: () => {
      const transaction = {
        oncomplete: null as (() => void) | null,
        onerror: null,
        onabort: null,
        objectStore: () => ({
          get: (key: string) => request(records.get(key)),
          put: (value: unknown, key: string) => {
            records.set(key, structuredClone(value));
            return request(key);
          },
        }),
      };
      function request(result: unknown) {
        const request = { result, onsuccess: null as (() => void) | null };
        queueMicrotask(() => {
          request.onsuccess?.();
          queueMicrotask(() => transaction.oncomplete?.());
        });
        return request;
      }
      return transaction;
    },
  };
  vi.stubGlobal('indexedDB', {
    open: () => {
      const request = {
        result: database,
        onupgradeneeded: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onerror: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  });
  localStorage.clear();
}
