/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Exposes unmounted strict Bearer command adapters; browser context can permit clearing only.
 */
import express = require('express');
import type { Request } from 'express';
import { z } from 'zod';
import type { AuthenticationSettings } from '../../config/authentication';
import { ApplicationError, asRequestError } from '../../shared/errors';
import { readValidatedRequest, validateRequest } from '../../middleware/validate-request';
import { isBrowserAuthenticationContext } from '../../middleware/browser-security';
import { createRefreshCookie } from '../auth/auth.cookies';
import { requireAbsentBody, readLogoutCredential } from '../auth/auth.logout.http';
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
function bearer(req: Request): string {
  const value = req.headers.authorization;
  if (!value) throw new ApplicationError('AUTHENTICATION_REQUIRED');
  const count = req.rawHeaders.filter(
    (header, index) => index % 2 === 0 && header.toLowerCase() === 'authorization',
  ).length;
  if (count > 1 || !/^Bearer [^\s]+$/.test(value))
    throw new ApplicationError('ACCESS_TOKEN_MALFORMED');
  return value.slice(7);
}
export function createSessionCommandsRouter(options: {
  service: Pick<ReturnType<typeof createSessionCommands>, 'revoke' | 'revokeOthers'>;
  environment: 'development' | 'test' | 'production';
  browser: AuthenticationSettings['browser'];
}) {
  const router = express.Router();
  const cookie = createRefreshCookie({
    NODE_ENV: options.environment,
    apiOrigin: options.browser.apiOrigin,
  });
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
        const { params } = readValidatedRequest<z.output<typeof revokeSessionRequestSchema>>(
          res.locals,
        );
        const browserContext = isBrowserAuthenticationContext(req, options.browser);
        const result = await options.service.revoke({
          accessToken: bearer(req),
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
        await options.service.revokeOthers(bearer(req));
        res.status(204).end();
      } catch (error: unknown) {
        next(asRequestError(error));
      }
    },
  );
  return router;
}
