/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Builds unmounted refresh transport; issuance and containment remain owned by the existing service.
 */
import express = require('express');
import type { AuthenticationSettings } from '../../config/authentication';
import { createBrowserAuthenticationGuard } from '../../middleware/browser-security';
import { readValidatedRequest, validateRequest } from '../../middleware/validate-request';
import { ApplicationError, asRequestError } from '../../shared/errors';
import type { createRefreshService } from '../sessions/refresh.service';
import { requestRefreshCookie } from './auth.cookies';
import { readLogoutCredential, requireAbsentBody } from './auth.logout.http';
import { accessResponseSchema, cookieAuthenticationRequestSchema } from './otp-auth.validation';
export function createRefreshRouter(options: {
  service: Pick<ReturnType<typeof createRefreshService>, 'refresh'>;
  environment: 'development' | 'test' | 'production';
  browser: AuthenticationSettings['browser'];
}) {
  const router = express.Router();

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });
  // Parent owns preflight/CORS and explicit proxy trust; mount before broader body parsers.
  router.post(
    '/refresh',
    createBrowserAuthenticationGuard(options.browser, false),
    requireAbsentBody,
    validateRequest(cookieAuthenticationRequestSchema),
    async (req, res, next) => {
      try {
        const cookie = requestRefreshCookie(
          {
            NODE_ENV: options.environment,
            apiOrigin: options.browser.apiOrigin,
          },
          req,
        );
        readValidatedRequest(res.locals);
        if (typeof req.ip !== 'string') throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
        // Duplicates select no credential. The service owns cheap syntax rejection and all admission.
        const result = await options.service.refresh(
          readLogoutCredential(req, cookie.name),
          req.ip,
        );
        if (res.destroyed || res.closed || res.writableEnded) return;
        const response = accessResponseSchema.safeParse({
          success: true,
          data: {
            accessToken: result.accessToken,
            expiresIn: result.expiresIn,
            scope: result.scope,
          },
        });
        if (!response.success) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
        cookie.set(res, result.refreshToken, result.idleExpiresAt);
        res.json(response.data);
      } catch (error: unknown) {
        // A concurrent winner may already have set a newer cookie: no error ever clears it.
        if (!res.destroyed && !res.closed && !res.writableEnded) next(asRequestError(error));
      }
    },
  );
  return router;
}
