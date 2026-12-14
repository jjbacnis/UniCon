/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Parses narrow P5 settings without environment reads, network access or credential issuance.
 */

import { z } from 'zod';
import { isIP } from 'node:net';
import { EnvironmentError } from './configuration-error';
import { authenticationPoliciesSchema } from './authentication-policies';

const secretSchema = z
  .string()
  .max(1024)
  .refine(
    (value) =>
      Buffer.byteLength(value, 'utf8') >= 32 &&
      value.trim().length > 0 &&
      !/[\u0000-\u001f\u007f]/.test(value),
  );
const keyIdSchema = z.string().regex(/^[a-z0-9_-]{1,16}$/);
const keySchema = z.strictObject({
  id: keyIdSchema,
  secret: secretSchema,
  lastSignedAt: z.iso.datetime().optional(),
});
const keyRingSchema = z
  .strictObject({
    activeKeyId: keyIdSchema,
    keys: z.array(keySchema).min(1).max(8),
  })
  .superRefine((ring, context) => {
    if (
      new Set(ring.keys.map((key) => key.id)).size !== ring.keys.length ||
      !ring.keys.some((key) => key.id === ring.activeKeyId) ||
      ring.keys.some((key) =>
        key.id === ring.activeKeyId ? key.lastSignedAt !== undefined : !key.lastSignedAt,
      )
    ) {
      context.addIssue({ code: 'custom', message: 'Invalid active/retired key membership' });
    }
  })
  .transform((ring) =>
    Object.freeze({
      activeKeyId: ring.activeKeyId,
      keys: Object.freeze(ring.keys.map((key) => Object.freeze(key))),
    }),
  );

// Refresh staging is independent of the OTP active/retired derivation lifecycle.
const refreshKeyRingSchema = z
  .strictObject({
    activeKeyId: keyIdSchema,
    keys: z
      .array(keySchema.extend({ staged: z.literal(true).optional() }))
      .min(1)
      .max(3),
  })
  .superRefine((ring, context) => {
    if (
      new Set(ring.keys.map((key) => key.id)).size !== ring.keys.length ||
      !ring.keys.some((key) => key.id === ring.activeKeyId) ||
      ring.keys.some((key) =>
        key.id === ring.activeKeyId
          ? key.lastSignedAt !== undefined || key.staged !== undefined
          : key.staged
            ? key.lastSignedAt !== undefined
            : !key.lastSignedAt,
      )
    ) {
      context.addIssue({ code: 'custom', message: 'Invalid refresh signer/verifier membership' });
    }
  })
  .transform((ring) =>
    Object.freeze({
      activeKeyId: ring.activeKeyId,
      keys: Object.freeze(ring.keys.map((key) => Object.freeze(key))),
    }),
  );

function isExactOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      url.origin === value &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

function isProxyRange(value: string): boolean {
  const parts = value.split('/');
  const version = isIP(parts[0]);
  if (!version || parts.length > 2) return false;
  if (parts.length === 1) return true;
  return (
    /^(0|[1-9]\d*)$/.test(parts[1]) &&
    Number(parts[1]) > 0 &&
    Number(parts[1]) <= (version === 4 ? 32 : 128)
  );
}

const originSchema = z.string().max(256).refine(isExactOrigin);
const settingsSchema = z.object({
  JWT_ISSUER: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[\x21-\x7e]+$/),
  JWT_AUDIENCE: z
    .string()
    .min(1)
    .max(128)
    .regex(/^[\x21-\x7e]+$/),
  OTP_KEYS_JSON: keyRingSchema,
  REFRESH_KEYS_JSON: refreshKeyRingSchema,
  RATE_LIMIT_KEY: secretSchema,
  AUTH_POLICIES_JSON: authenticationPoliciesSchema,
  API_ORIGIN: originSchema,
  AUTH_SITE_DOMAIN: z
    .string()
    .max(253)
    .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/)
    .optional(),
  FRONTEND_ORIGINS_JSON: z
    .array(originSchema)
    .min(1)
    .max(16)
    .refine((origins) => new Set(origins).size === origins.length),
  TRUSTED_PROXY_CIDRS_JSON: z
    .array(z.string().max(64).refine(isProxyRange))
    .max(32)
    .refine((ranges) => new Set(ranges).size === ranges.length),
  EMAIL_ADAPTER: z.enum(['fake', 'resend']),
  EMAIL_LOGO_URL: z
    .string()
    .max(512)
    .refine((value) => {
      try {
        const url = new URL(value);
        return (
          url.protocol === 'https:' &&
          !url.username &&
          !url.password &&
          !url.search &&
          !url.hash &&
          url.pathname.endsWith('.png')
        );
      } catch {
        return false;
      }
    })
    .optional(),
  EMAIL_HTTP_REQUESTS_PER_SECOND: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(100))
    .default(2),
  EMAIL_FROM: z
    .string()
    .max(254)
    .regex(/^[\x21-\x7e]+$/)
    .pipe(z.email())
    .optional(),
  RESEND_API_KEY: z
    .string()
    .min(1)
    .max(512)
    .regex(/^[\x21-\x7e]+$/)
    .optional(),
  EMAIL_TIMEOUT_MS: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(100).max(30000))
    .default(5000),
  EMAIL_MAX_RETRIES: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(0).max(2))
    .default(1),
});

type JsonField =
  | 'OTP_KEYS_JSON'
  | 'REFRESH_KEYS_JSON'
  | 'AUTH_POLICIES_JSON'
  | 'FRONTEND_ORIGINS_JSON'
  | 'TRUSTED_PROXY_CIDRS_JSON';

function readJson(
  variables: Record<string, unknown>,
  field: JsonField,
  fallback?: unknown,
): unknown {
  const value = variables[field];
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== 'string' || value.length > 16384) {
    throw new EnvironmentError(`${field} must be bounded JSON with the documented shape`);
  }
  try {
    return JSON.parse(value);
  } catch {
    throw new EnvironmentError(`${field} must be bounded JSON with the documented shape`);
  }
}

/** Pure parser: callers supply explicit input; raw JSON/Zod values never enter errors. */
export function parseAuthenticationSettings(
  variables: Record<string, unknown>,
  environment: 'development' | 'test' | 'production',
  jwtSecret: string,
) {
  const parsed = settingsSchema.safeParse({
    ...variables,
    JWT_ISSUER: variables.JWT_ISSUER === undefined ? `unicon:${environment}` : variables.JWT_ISSUER,
    JWT_AUDIENCE:
      variables.JWT_AUDIENCE === undefined ? `unicon:web:${environment}` : variables.JWT_AUDIENCE,
    OTP_KEYS_JSON: readJson(variables, 'OTP_KEYS_JSON'),
    REFRESH_KEYS_JSON: readJson(variables, 'REFRESH_KEYS_JSON'),
    AUTH_POLICIES_JSON: readJson(variables, 'AUTH_POLICIES_JSON', {}),
    API_ORIGIN: variables.API_ORIGIN === undefined ? 'http://localhost:3000' : variables.API_ORIGIN,
    FRONTEND_ORIGINS_JSON: readJson(variables, 'FRONTEND_ORIGINS_JSON', ['http://localhost:5173']),
    TRUSTED_PROXY_CIDRS_JSON: readJson(variables, 'TRUSTED_PROXY_CIDRS_JSON', []),
    EMAIL_ADAPTER:
      variables.EMAIL_ADAPTER === undefined
        ? environment === 'production'
          ? 'resend'
          : 'fake'
        : variables.EMAIL_ADAPTER,
  });
  if (!parsed.success) {
    // Only schema-owned top-level field names are rendered, never nested key IDs or values.
    const fields = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))];
    throw new EnvironmentError(`Invalid authentication settings: ${fields.join(', ')}`);
  }
  const settings = parsed.data;
  const secrets = [
    jwtSecret,
    settings.RATE_LIMIT_KEY,
    ...settings.OTP_KEYS_JSON.keys.map((key) => key.secret),
    ...settings.REFRESH_KEYS_JSON.keys.map((key) => key.secret),
  ];
  if (settings.RESEND_API_KEY) secrets.push(settings.RESEND_API_KEY);
  if (
    new Set(secrets.map((secret) => Buffer.from(secret, 'utf8').toString('hex'))).size !==
    secrets.length
  ) {
    throw new EnvironmentError(
      'Authentication keys must be distinct across purposes and key versions',
    );
  }
  if (settings.EMAIL_ADAPTER === 'resend' && (!settings.RESEND_API_KEY || !settings.EMAIL_FROM)) {
    throw new EnvironmentError('Resend requires RESEND_API_KEY and EMAIL_FROM');
  }
  const origins = [settings.API_ORIGIN, ...settings.FRONTEND_ORIGINS_JSON];
  if (
    environment === 'production' &&
    (!settings.AUTH_SITE_DOMAIN ||
      settings.EMAIL_ADAPTER !== 'resend' ||
      !settings.EMAIL_LOGO_URL ||
      origins.some((origin) => {
        const url = new URL(origin);
        const site = settings.AUTH_SITE_DOMAIN;
        return (
          !site ||
          (url.hostname !== site && !url.hostname.endsWith(`.${site}`)) ||
          url.protocol !== 'https:' ||
          url.hostname === 'localhost' ||
          url.hostname.endsWith('.localhost') ||
          isIP(url.hostname.replace(/^\[|\]$/g, '')) !== 0
        );
      }))
  ) {
    throw new EnvironmentError(
      'Production requires Resend and explicit same-site HTTPS origins under AUTH_SITE_DOMAIN',
    );
  }
  if (
    environment !== 'production' &&
    origins.some((origin) => {
      const url = new URL(origin);
      return url.protocol === 'http:' && url.hostname !== 'localhost';
    })
  ) {
    throw new EnvironmentError('HTTP authentication origins must use explicit localhost origins');
  }
  return Object.freeze({
    access: Object.freeze({ issuer: settings.JWT_ISSUER, audience: settings.JWT_AUDIENCE }),
    otpKeys: settings.OTP_KEYS_JSON,
    refreshKeys: settings.REFRESH_KEYS_JSON,
    rateLimitKey: settings.RATE_LIMIT_KEY,
    policies: settings.AUTH_POLICIES_JSON,
    browser: Object.freeze({
      apiOrigin: settings.API_ORIGIN,
      siteDomain: settings.AUTH_SITE_DOMAIN,
      origins: Object.freeze(settings.FRONTEND_ORIGINS_JSON),
      trustedProxyCidrs: Object.freeze(settings.TRUSTED_PROXY_CIDRS_JSON),
    }),
    email: Object.freeze({
      adapter: settings.EMAIL_ADAPTER,
      from: settings.EMAIL_FROM,
      apiKey: settings.RESEND_API_KEY,
      timeoutMs: settings.EMAIL_TIMEOUT_MS,
      maxRetries: settings.EMAIL_MAX_RETRIES,
      logoUrl: settings.EMAIL_LOGO_URL,
      httpRequestsPerSecond: settings.EMAIL_HTTP_REQUESTS_PER_SECOND,
    }),
  });
}

export type AuthenticationSettings = ReturnType<typeof parseAuthenticationSettings>;
