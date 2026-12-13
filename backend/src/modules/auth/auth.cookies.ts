/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Transports refresh credentials with host-only cookie profiles; never validates or creates tokens.
 */

import type { CookieOptions, Response } from 'express';
import type { Environment } from '../../config/environment';
import { ApplicationError } from '../../shared/errors';

export function createRefreshCookie(
  settings: Pick<Environment, 'NODE_ENV'> & { apiOrigin: string },
) {
  const name = settings.NODE_ENV === 'production' ? '__Host-unicon-refresh' : 'unicon-refresh-dev';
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
