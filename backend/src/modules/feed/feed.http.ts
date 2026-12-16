/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Composes eligible self-only Post read models without owning Post commands or storage.
 */

import express = require('express');
import { z } from 'zod';
import { asRequestError } from '../../shared/errors';
import privateResponse = require('../../middleware/private-response');
import { validateRequest } from '../../middleware/validate-request';
import { readSessionBearer } from '../sessions/sessions.http-authorization';
import type { createPostsService } from '../posts/posts.service';
const empty = z.strictObject({});
const feedRequestSchema = z.strictObject({ body: empty.optional(), params: empty, query: empty });
export function createFeedRouter(options: {
  posts: Pick<ReturnType<typeof createPostsService>, 'listOwn'>;
  full: express.RequestHandler[];
}) {
  const router = express.Router();
  router.get(
    '/feed',
    privateResponse,
    options.full,
    validateRequest(feedRequestSchema),
    async (req: express.Request, res: express.Response, next: express.NextFunction) => {
      try {
        const data = await options.posts.listOwn(readSessionBearer(req));
        if (!res.destroyed && !res.writableEnded) res.json({ success: true, data });
      } catch (error: unknown) {
        next(asRequestError(error));
      }
    },
  );
  return router;
}
