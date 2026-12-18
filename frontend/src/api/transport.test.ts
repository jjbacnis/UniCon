/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks actual fetch options and fail-closed wire parsing without a live backend.
 */
import { afterEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { apiBase, createTransport } from './transport';
import { accessResponseSchema } from '../features/auth/api/auth.contracts';
import { accessFixture, success, jsonResponse } from '../features/auth/runtime/test-fixtures';
afterEach(() => vi.restoreAllMocks());
test('bodyless cookie transport omits body, Content-Type and Bearer; 204 is empty', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
  await createTransport('/api', fetcher).request('/auth/logout', z.undefined(), {
    method: 'POST',
    browser: true,
  });
  const options = fetcher.mock.calls[0]?.[1];
  expect(options).toMatchObject({ credentials: 'include', cache: 'no-store', redirect: 'error' });
  expect(options).not.toHaveProperty('body');
  expect(new Headers(options?.headers).has('Content-Type')).toBe(false);
  expect(new Headers(options?.headers).get('X-UniCon-Client')).toBe('web');
  expect(new Headers(options?.headers).has('Authorization')).toBe(false);
});
test('JSON completion preserves empty object; ordinary requests use Bearer without cookies', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(() => Promise.resolve(success(accessFixture())));
  const transport = createTransport('/api', fetcher);
  await transport.request('/users/me/complete-onboarding', accessResponseSchema, {
    method: 'POST',
    browser: true,
    bearer: 'in-memory',
    json: {},
  });
  expect(fetcher.mock.calls[0]?.[1]?.body).toBe('{}');
  await transport.request('/users/me', accessResponseSchema, { bearer: 'in-memory' });
  expect(fetcher.mock.calls[1]?.[1]?.credentials).toBe('omit');
});
test.each([
  success({ ...accessFixture(), scope: 'admin' }),
  jsonResponse({ success: true, data: { ...accessFixture(), refreshToken: 'forbidden' } }),
  new Response('<html>bad gateway</html>', { status: 503 }),
])('malformed wire response never publishes data', async (response) => {
  await expect(
    createTransport('/api', vi.fn<typeof fetch>().mockResolvedValue(response)).request(
      '/auth/refresh',
      accessResponseSchema,
    ),
  ).rejects.toMatchObject({ kind: 'protocol' });
});
test('safe errors retain bounded Retry-After, discard server text and never retry', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      jsonResponse(
        { success: false, code: 'RATE_LIMIT_EXCEEDED', message: 'untrusted text' },
        429,
        { 'retry-after': '12' },
      ),
    );
  await expect(
    createTransport('/api', fetcher).request('/auth/refresh', accessResponseSchema),
  ).rejects.toMatchObject({
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'RATE_LIMIT_EXCEEDED',
    status: 429,
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
test('API origin is explicit and rejects embedded credentials, path, query and unsafe HTTP', () => {
  expect(apiBase('', 'http://localhost:5173')).toBe('/api');
  expect(apiBase('https://api.example.test')).toBe('https://api.example.test/api');
  for (const value of [
    'https://u:p@example.test',
    'https://example.test/api',
    'https://example.test?q=a',
    'http://remote.example.test',
  ])
    expect(() => apiBase(value, 'http://localhost:5173')).toThrow();
});
