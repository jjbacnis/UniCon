/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Builds unmounted browser-auth OTP request/resend adapters without credentials, cookies or public routing.
 */
import express = require('express');
import type { z } from 'zod';
import {
  createBrowserAuthenticationGuard,
  type BrowserSettings,
} from '../../middleware/browser-security';
import { bodyParserErrorHandler } from '../../middleware/error-handler';
import { validateRequest, readValidatedRequest } from '../../middleware/validate-request';
import { asRequestError } from '../../shared/errors';
import type { ChallengeDTO } from './auth.dto';
import { requestCodeRequestSchema, resendCodeRequestSchema } from './otp-auth.validation';
import type { createOtpRequestService } from './otp-request.service';
function challengeData(value: ChallengeDTO): ChallengeDTO {
  return {
    challengeId: value.challengeId,
    expiresAt: value.expiresAt,
    resendAvailableAt: value.resendAvailableAt,
  };
}
export function createOtpRequestRouter(options: {
  service: Pick<ReturnType<typeof createOtpRequestService>, 'requestCode' | 'resendCode'>;
  browser: BrowserSettings;
}) {
  const router = express.Router();
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });
  // Parent composition owns CORS/preflight and explicit trust proxy; mount before broader body parsers.
  router.post(
    '/request-code',
    createBrowserAuthenticationGuard(options.browser, true),
    express.json({ limit: 8192 }),
    bodyParserErrorHandler,
    validateRequest(requestCodeRequestSchema),
    async (req: express.Request, res: express.Response, next: express.NextFunction) => {
      try {
        const { body } = readValidatedRequest<z.output<typeof requestCodeRequestSchema>>(
          res.locals,
        );
        const data = await options.service.requestCode(body, req.ip);
        res.json({ success: true, data: challengeData(data) });
      } catch (error: unknown) {
        next(asRequestError(error));
      }
    },
  );
  router.post(
    '/resend-code',
    createBrowserAuthenticationGuard(options.browser, true),
    express.json({ limit: 8192 }),
    bodyParserErrorHandler,
    validateRequest(resendCodeRequestSchema),
    async (req: express.Request, res: express.Response, next: express.NextFunction) => {
      try {
        const { body } = readValidatedRequest<z.output<typeof resendCodeRequestSchema>>(res.locals);
        const data = await options.service.resendCode(body, req.ip);
        res.json({ success: true, data: challengeData(data) });
      } catch (error: unknown) {
        next(asRequestError(error));
      }
    },
  );
  return router;
}
