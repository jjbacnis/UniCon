/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Builds unmounted browser verification transport with exact credentials DTO and response-gated alerts.
 */
import express = require('express');
import type { z } from 'zod';
import type { AuthenticationSettings } from '../../config/authentication';
import type { createEmailService } from '../../shared/email/email.service';
import { createBrowserAuthenticationGuard } from '../../middleware/browser-security';
import { bodyParserErrorHandler } from '../../middleware/error-handler';
import { readValidatedRequest, validateRequest } from '../../middleware/validate-request';
import { ApplicationError, asRequestError } from '../../shared/errors';
import { createSecurityEventIntent } from '../sessions/credential-commit';
import { requestRefreshCookie } from './auth.cookies';
import { otpRejectionError } from './otp-challenge.service';
import { accessResponseSchema, verifyCodeRequestSchema } from './otp-auth.validation';
import type { createOtpVerificationService } from './otp-verification.service';
import { createVerificationDispatch } from './otp-verification.dispatch';
export function createOtpVerificationRouter(options: {
  service: Pick<ReturnType<typeof createOtpVerificationService>, 'verify'>;
  email: Pick<ReturnType<typeof createEmailService>, 'sendSecurityEvent'>;
  environment: 'development' | 'test' | 'production';
  browser: AuthenticationSettings['browser'];
}) {
  const router = express.Router();
  const delivery = createVerificationDispatch(options.email);

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });
  // Parent owns exact CORS/preflight and proxy configuration; mount before broader body parsers.
  router.post(
    '/verify-code',
    createBrowserAuthenticationGuard(options.browser, true),
    express.json({ limit: 8192 }),
    bodyParserErrorHandler,
    validateRequest(verifyCodeRequestSchema),
    async (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const intent = createSecurityEventIntent();
      const lifecycle = delivery.watch(res, intent);
      try {
        const cookie = requestRefreshCookie(
          {
            NODE_ENV: options.environment,
            apiOrigin: options.browser.apiOrigin,
          },
          req,
        );
        const { body } = readValidatedRequest<z.output<typeof verifyCodeRequestSchema>>(res.locals);
        let result;
        try {
          result = await options.service.verify(body, req.ip, {}, intent);
        } finally {
          lifecycle.verificationSettled();
        }
        if (res.destroyed || res.closed || res.writableEnded) return;
        if (result.kind === 'rejected') throw otpRejectionError(result);
        const response = accessResponseSchema.safeParse({
          success: true,
          data: {
            accessToken: result.accessToken,
            expiresIn: result.expiresIn,
            scope: result.scope,
          },
        });
        if (!response.success) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
        cookie.set(res, result.session.refreshToken, result.idleExpiresAt);
        res.json(response.data);
      } catch (error: unknown) {
        if (!res.destroyed && !res.closed && !res.writableEnded) next(asRequestError(error));
      } finally {
        // Also cleans listeners if validated-context wiring failed before verification started.
        lifecycle.verificationSettled();
      }
    },
  );
  return router;
}
