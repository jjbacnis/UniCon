/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Exposes unmounted strict Bearer command adapters; browser context can permit clearing only.
 */
import express = require('express');
import { z } from 'zod';
import type { AuthenticationSettings } from '../../config/authentication';
import { asRequestError } from '../../shared/errors';
import { readValidatedRequest, validateRequest } from '../../middleware/validate-request';
import { isBrowserAuthenticationContext } from '../../middleware/browser-security';
import { requestRefreshCookie } from '../auth/auth.cookies';
import { requireAbsentBody, readLogoutCredential } from '../auth/auth.logout.http';
import { readSessionBearer } from './sessions.http-authorization';
import { sessionTargetIdSchema, type createSessionCommands } from './session-commands.service';
const empty = z.strictObject({});
export const revokeSessionRequestSchema = z.strictObject({
  body: z.undefined(),
  params: z.strictObject({ id: sessionTargetIdSchema }),
  query: empty,
});
export const revokeOthersRequestSchema = z.strictObject({
  body: z.undefined(),
  params: empty,
  query: empty,
});
export function createSessionCommandsRouter(options: {
  service: Pick<ReturnType<typeof createSessionCommands>, 'revoke' | 'revokeOthers'>;
  environment: 'development' | 'test' | 'production';
  browser: AuthenticationSettings['browser'];
}) {
  const router = express.Router();

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });
  router.delete(
    '/:id',
    requireAbsentBody,
    validateRequest(revokeSessionRequestSchema),
    async (req, res, next) => {
      try {
        const cookie = requestRefreshCookie(
          {
            NODE_ENV: options.environment,
            apiOrigin: options.browser.apiOrigin,
          },
          req,
        );
        const { params } = readValidatedRequest<z.output<typeof revokeSessionRequestSchema>>(
          res.locals,
        );
        const browserContext = isBrowserAuthenticationContext(req, options.browser);
        const result = await options.service.revoke({
          accessToken: readSessionBearer(req),
          targetId: params.id,
          readSelfCookie: browserContext ? () => readLogoutCredential(req, cookie.name) : undefined,
        });
        if (browserContext && result.clearCookie) cookie.clear(res);
        res.status(204).end();
      } catch (error: unknown) {
        next(asRequestError(error));
      }
    },
  );
  router.post(
    '/revoke-others',
    requireAbsentBody,
    validateRequest(revokeOthersRequestSchema),
    async (req, res, next) => {
      try {
        readValidatedRequest<z.output<typeof revokeOthersRequestSchema>>(res.locals);
        await options.service.revokeOthers(readSessionBearer(req));
        res.status(204).end();
      } catch (error: unknown) {
        next(asRequestError(error));
      }
    },
  );
  return router;
}
