/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Mounts guarded onboarding transport; the injected coordinator alone owns transactions and credentials.
 */
import express = require('express');
import type { z } from 'zod';
import type { AuthenticationSettings } from '../../config/authentication';
import { createBrowserAuthenticationGuard } from '../../middleware/browser-security';
import { bodyParserErrorHandler } from '../../middleware/error-handler';
import { readValidatedRequest, validateRequest } from '../../middleware/validate-request';
import { ApplicationError, asRequestError } from '../../shared/errors';
import { completeOnboardingRequestSchema } from './users.profile.validation';
import { readSessionBearer } from '../sessions/sessions.http-authorization';
import { readLogoutCredential } from '../auth/auth.logout.http';
import { requestRefreshCookie } from '../auth/auth.cookies';
import { accessResponseSchema } from '../auth/otp-auth.validation';
import type { createOnboardingCompletion } from '../sessions/sessions.onboarding.service';
export function createOnboardingRouter(options: {
  service: Pick<ReturnType<typeof createOnboardingCompletion>, 'complete'>;
  environment: 'development' | 'test' | 'production';
  browser: AuthenticationSettings['browser'];
}) {
  const router = express.Router();

  router.post(
    '/me/complete-onboarding',
    (_req: express.Request, res: express.Response, next: express.NextFunction) => {
      res.setHeader('Cache-Control', 'private, no-store');
      next();
    },
    createBrowserAuthenticationGuard(options.browser, true),
    express.json({ limit: 8192 }),
    bodyParserErrorHandler,
    validateRequest(completeOnboardingRequestSchema),
    async (req: express.Request, res: express.Response, next: express.NextFunction) => {
      try {
        const cookie = requestRefreshCookie(
          {
            NODE_ENV: options.environment,
            apiOrigin: options.browser.apiOrigin,
          },
          req,
        );
        const { body } = readValidatedRequest<z.output<typeof completeOnboardingRequestSchema>>(
          res.locals,
        );
        const result = await options.service.complete(
          body,
          readSessionBearer(req),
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
        if (!response.success || response.data.data.scope !== 'full')
          throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
        cookie.set(res, result.refreshToken, result.idleExpiresAt);
        res.json(response.data);
      } catch (error: unknown) {
        if (!res.destroyed && !res.closed && !res.writableEnded) next(asRequestError(error));
      }
    },
  );
  return router;
}
