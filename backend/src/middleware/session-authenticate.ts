/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Supplies unmounted P5 claims/current contexts only after crypto, stored eligibility and DB-time checks.
 */
import type { RequestHandler } from 'express';
import type {} from '../app/types/auth';
import type { createAccessTokens } from '../modules/auth/access-token';
import type { createSessionAuthorization } from '../modules/sessions/sessions.auth-facts';
import { ApplicationError, asRequestError } from '../shared/errors';
export function createSessionAuthenticate(
  tokens: ReturnType<typeof createAccessTokens>,
  authorization: ReturnType<typeof createSessionAuthorization>,
): RequestHandler {
  return async (req, _res, next) => {
    delete req.accessAuth;
    delete req.authSession;
    delete req.actor;
    try {
      const header = req.headers.authorization;
      if (!header) throw new ApplicationError('AUTHENTICATION_REQUIRED');
      if (!/^Bearer [^\s]+$/.test(header)) throw new ApplicationError('ACCESS_TOKEN_MALFORMED');
      const claims = tokens.verify(header.slice(7));
      const current = await authorization.load(claims);
      tokens.assertTime(claims, current.now);
      await authorization.touch(current, claims);
      req.accessAuth = claims;
      req.authSession = current.session;
      req.actor = current.actor;
      next();
    } catch (error: unknown) {
      next(asRequestError(error));
    }
  };
}
