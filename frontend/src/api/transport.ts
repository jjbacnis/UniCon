/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Sends explicit native-fetch contracts without retries or credential logging.
 */
import { z } from 'zod';
import { ApiError } from './api-error';

const errorSchema = z.strictObject({
  success: z.literal(false),
  code: z
    .string()
    .regex(/^[A-Z_]+$/)
    .max(80),
  message: z.string().max(300),
});
export function apiBase(origin = '', pageOrigin = window.location.origin): string {
  if (!origin) return '/api';
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new ApiError('protocol', 'INVALID_API_ORIGIN');
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    (url.protocol !== 'https:' &&
      !(
        url.protocol === 'http:' &&
        url.hostname === 'localhost' &&
        new URL(pageOrigin).hostname === 'localhost'
      ))
  )
    throw new ApiError('protocol', 'INVALID_API_ORIGIN');
  return `${url.origin}/api`;
}
export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  json?: unknown;
  bearer?: string;
  browser?: boolean;
  context?: string;
  signal?: AbortSignal;
};
export function createTransport(base: string, fetcher: typeof fetch = (...args) => fetch(...args)) {
  return {
    base,
    async request<T>(path: string, schema: z.ZodType<T>, options: RequestOptions = {}): Promise<T> {
      if (!/^\/[a-z0-9/-]+$/i.test(path)) throw new ApiError('protocol', 'INVALID_API_PATH');
      const headers = new Headers({ Accept: 'application/json' });
      if (options.bearer) headers.set('Authorization', `Bearer ${options.bearer}`);
      if (options.browser) headers.set('X-UniCon-Client', 'web');
      if (options.context) headers.set('X-UniCon-Context', options.context);
      if (options.json !== undefined) headers.set('Content-Type', 'application/json');
      let response: Response;
      try {
        response = await fetcher(`${base}${path}`, {
          method: options.method ?? 'GET',
          headers,
          cache: 'no-store',
          redirect: 'error',
          credentials: options.browser ? 'include' : 'omit',
          ...(options.json === undefined ? {} : { body: JSON.stringify(options.json) }),
          ...(options.signal ? { signal: options.signal } : {}),
        });
      } catch {
        throw new ApiError(
          options.signal?.aborted ? 'cancelled' : 'network',
          'REQUEST_UNAVAILABLE',
        );
      }
      let body: unknown;
      try {
        if (response.status !== 204) {
          if (!response.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
            throw new Error();
          const text = await response.text();
          if (text.length > 131072) throw new Error();
          body = JSON.parse(text) as unknown;
        }
      } catch {
        throw new ApiError(
          options.signal?.aborted ? 'cancelled' : 'protocol',
          'UNEXPECTED_RESPONSE',
          response.status,
        );
      }
      if (!response.ok) {
        const parsed = errorSchema.safeParse(body);
        if (!parsed.success) throw new ApiError('protocol', 'UNEXPECTED_RESPONSE', response.status);
        const retry = response.headers.get('retry-after');
        const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : 0;
        throw new ApiError(
          'http',
          parsed.data.code,
          response.status,
          Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 31 * 86400
            ? Date.now() + seconds * 1000
            : undefined,
        );
      }
      const parsed = schema.safeParse(body);
      if (!parsed.success) throw new ApiError('protocol', 'UNEXPECTED_RESPONSE', response.status);
      return parsed.data;
    },
  };
}
export type Transport = ReturnType<typeof createTransport>;
