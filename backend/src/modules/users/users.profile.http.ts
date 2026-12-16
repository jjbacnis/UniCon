/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Mounts bounded Bearer-only self-profile updates; never reads or mutates refresh cookies.
 */
import express = require('express');
import type { z } from 'zod';
import { ApplicationError, asRequestError } from '../../shared/errors';
import privateResponse = require('../../middleware/private-response');
import { bodyParserErrorHandler } from '../../middleware/error-handler';
import { readValidatedRequest, validateRequest } from '../../middleware/validate-request';
import { readSessionBearer } from '../sessions/sessions.http-authorization';
import { patchSelfProfileRequestSchema } from './users.profile.validation';
import type { createProfileManagement } from './users.profile.service';
export function createProfileRouter(options: {
  service: Pick<ReturnType<typeof createProfileManagement>, 'patch'>;
}) {
  const router = express.Router();
  router.patch(
    '/me',
    privateResponse,
    (req: express.Request, _res: express.Response, next: express.NextFunction) => {
      const count = req.rawHeaders.filter(
        (value, index) => index % 2 === 0 && value.toLowerCase() === 'content-type',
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
    validateRequest(patchSelfProfileRequestSchema),
    async (req: express.Request, res: express.Response, next: express.NextFunction) => {
      try {
        const { body } = readValidatedRequest<z.output<typeof patchSelfProfileRequestSchema>>(
          res.locals,
        );
        const data = await options.service.patch(body, readSessionBearer(req));
        if (!res.destroyed && !res.closed && !res.writableEnded) res.json({ success: true, data });
      } catch (error: unknown) {
        if (!res.destroyed && !res.closed && !res.writableEnded) next(asRequestError(error));
      }
    },
  );
  return router;
}
