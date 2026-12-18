/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Mounts P5 transport ahead of resource parsers and keeps current-state/full-scope authorization on resources.
 */
import express = require('express');
import { createAuthentication, type ApplicationSettings } from '../authentication';
import createUsersRouter = require('../../modules/users/users.routes');
import createEventsRouters = require('../../modules/events/events.routes');
import { createPostsService } from '../../modules/posts/posts.service';
import { createFeedRouter } from '../../modules/feed/feed.http';
import { createPostsRouter } from '../../modules/posts/posts.http';
import { requireFullSession } from '../../middleware/session-scope';
import { bodyParserErrorHandler } from '../../middleware/error-handler';
function createRouter(config: ApplicationSettings) {
  const router = express.Router(),
    auth = createAuthentication(config);
  router.get('/health', (_req, res) => res.json({ success: true, status: 'ok' }));
  router.use('/auth', auth.authRouter);
  router.use('/sessions', auth.sessionRouter);
  router.use('/users', auth.onboardingRouter);
  router.use('/users', auth.profileRouter);
  router.use('/users', createUsersRouter(auth.authenticate));
  router.use(express.json({ limit: 102400 }));
  router.use(express.urlencoded({ extended: false, limit: 102400 }));
  router.use(bodyParserErrorHandler);
  const full: express.RequestHandler[] = [auth.authenticate, requireFullSession];
  const posts = createPostsService(auth.resourceServices);
  router.use(createPostsRouter({ full, service: posts }));
  router.use(createFeedRouter({ full, posts }));
  const events = createEventsRouters(full);
  router.use('/public/events', events.publicRouter);
  router.use('/events', events.authenticatedRouter);
  return router;
}
export = createRouter;
