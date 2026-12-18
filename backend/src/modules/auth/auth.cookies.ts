/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Transports refresh credentials with host-only cookie profiles; never validates or creates tokens.
 */

import type { CookieOptions, Response, Request } from 'express';
import type { Environment } from '../../config/environment';
import { ApplicationError } from '../../shared/errors';

export function createRefreshCookie(
  settings: Pick<Environment, 'NODE_ENV'> & { apiOrigin: string },
  context?: string,
) {
  const prefix =
    settings.NODE_ENV === 'production' ? '__Host-unicon-refresh' : 'unicon-refresh-dev';
  const name = context === undefined ? prefix : `${prefix}-${context}`;
  const options: CookieOptions = {
    httpOnly: true,
    secure: settings.NODE_ENV === 'production' || new URL(settings.apiOrigin).protocol === 'https:',
    sameSite: 'strict',
    path: '/',
  };
  return {
    name,
    set(res: Response, credential: string, expiresAt: Date): void {
      const remaining = expiresAt.getTime() - Date.now();
      if (
        !Number.isFinite(remaining) ||
        remaining <= 0 ||
        typeof credential !== 'string' ||
        !credential ||
        credential.length > 256
      ) {
        throw new ApplicationError('INTERNAL_ERROR');
      }
      // The caller supplies the effective Session deadline, including the fixed onboarding cap.
      // Session expiry remains authoritative on the server, independently of browser expiry.
      res.cookie(name, credential, { ...options, maxAge: remaining });
    },
    clear(res: Response): void {
      // Express 5 ignores maxAge on clearCookie and supplies an expiry in the past.
      res.clearCookie(name, options);
    },
  };
}

// The request captures its namespace before any awaited work. Old responses cannot target new cookies.
export function requestRefreshCookie(
  settings: Pick<Environment, 'NODE_ENV'> & { apiOrigin: string },
  req: Pick<Request, 'headers' | 'rawHeaders'>,
) {
  const base = createRefreshCookie(settings);
  const values = req.rawHeaders.filter(
    (value, index) => index % 2 === 0 && value.toLowerCase() === 'x-unicon-context',
  );
  const context = req.headers['x-unicon-context'];
  if (
    values.length > 1 ||
    (context !== undefined && (typeof context !== 'string' || !/^[a-f0-9]{32}$/.test(context)))
  )
    throw new ApplicationError('AUTH_CLIENT_REQUIRED');
  // Headerless clients retain their existing cookie transport; new clients never read that namespace.
  if (context === undefined) return base;
  const name = `${base.name}-${context}`;
  const cookies = req.headers.cookie ?? '';
  if (Buffer.byteLength(cookies, 'utf8') > 16384) throw new ApplicationError('VALIDATION_ERROR');
  const obsolete = new Set(
    cookies
      .split(';')
      .map((field) => field.split('=')[0].trim())
      .filter(
        (key) =>
          key !== name &&
          (key === base.name || new RegExp(`^${base.name}-[a-f0-9]{32}$`).test(key)),
      ),
  );
  // Bound response headers while allowing subsequent requests to finish cleanup.
  const cleanup = [...obsolete].slice(0, 32);
  const options: CookieOptions = {
    httpOnly: true,
    secure: settings.NODE_ENV === 'production' || new URL(settings.apiOrigin).protocol === 'https:',
    sameSite: 'strict',
    path: '/',
  };
  return {
    name,
    set(res: Response, credential: string, expiresAt: Date) {
      createRefreshCookie(settings, context).set(res, credential, expiresAt);
      for (const old of cleanup) res.clearCookie(old, options);
    },
    clear(res: Response) {
      res.clearCookie(name, options);
      for (const old of cleanup) res.clearCookie(old, options);
    },
  };
}
