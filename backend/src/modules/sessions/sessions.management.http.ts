/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Builds unmounted private Session list/name adapters without refresh cookies or browser-context requirements.
 */
import express = require('express');
import { z } from 'zod';
import { ApplicationError, asRequestError } from '../../shared/errors';
import { bodyParserErrorHandler } from '../../middleware/error-handler';
import { validateRequest, readValidatedRequest } from '../../middleware/validate-request';
import { requireAbsentBody } from '../auth/auth.logout.http';
import { readSessionBearer } from './sessions.http-authorization';
import {
  listSessionsRequestSchema,
  renameSessionRequestSchema,
} from './sessions.management.validation';
import type { createSessionManagement } from './sessions.management.service';
export function createSessionManagementRouter(options: {
  service: Pick<ReturnType<typeof createSessionManagement>, 'list' | 'rename'>;
}) {
  const router = express.Router();
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });
  router.get(
    '/',
    requireAbsentBody,
    validateRequest(listSessionsRequestSchema),
    async (req: express.Request, res: express.Response, next: express.NextFunction) => {
      try {
        readValidatedRequest<z.output<typeof listSessionsRequestSchema>>(res.locals);
        const data = await options.service.list(readSessionBearer(req));
        res.json({ success: true, data });
      } catch (error: unknown) {
        next(asRequestError(error));
      }
    },
  );
  router.patch(
    '/:id',
    (req: express.Request, _res: express.Response, next: express.NextFunction) => {
      const count = req.rawHeaders.filter(
        (header, index) => index % 2 === 0 && header.toLowerCase() === 'content-type',
      ).length;
      if (
        count > 1 ||
        req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
      )
        return next(new ApplicationError('UNSUPPORTED_MEDIA_TYPE'));
      next();
    },
    express.json({ limit: 8192 }),
    bodyParserErrorHandler,
    validateRequest(renameSessionRequestSchema),
    async (req: express.Request, res: express.Response, next: express.NextFunction) => {
      try {
        const { body, params } = readValidatedRequest<z.output<typeof renameSessionRequestSchema>>(
          res.locals,
        );
        const data = await options.service.rename({
          accessToken: readSessionBearer(req),
          targetId: params.id,
          name: body.name,
        });
        res.json({ success: true, data });
      } catch (error: unknown) {
        next(asRequestError(error));
      }
    },
  );
  return router;
}
