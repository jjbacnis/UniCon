/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Mounts full-Session Post creation with strict validation and private responses.
 */

import express = require('express');
import type { z } from 'zod';
import { ApplicationError, asRequestError } from '../../shared/errors';
import privateResponse = require('../../middleware/private-response');
import { readValidatedRequest, validateRequest } from '../../middleware/validate-request';
import { readSessionBearer } from '../sessions/sessions.http-authorization';
import { createPostRequestSchema } from './posts.validation';
import type { createPostsService } from './posts.service';
export function createPostsRouter(options: {
  service: ReturnType<typeof createPostsService>;
  full: express.RequestHandler[];
}) {
  const router = express.Router();
  router.post(
    '/posts',
    privateResponse,
    options.full,
    (req: express.Request, _res: express.Response, next: express.NextFunction) => {
      if (req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json')
        return next(new ApplicationError('UNSUPPORTED_MEDIA_TYPE'));
      next();
    },
    validateRequest(createPostRequestSchema),
    async (req: express.Request, res: express.Response, next: express.NextFunction) => {
      try {
        const { body } = readValidatedRequest<z.output<typeof createPostRequestSchema>>(res.locals);
        const data = await options.service.create(body, readSessionBearer(req));
        if (!res.destroyed && !res.writableEnded) res.status(201).json({ success: true, data });
      } catch (error: unknown) {
        next(asRequestError(error));
      }
    },
  );
  return router;
}
