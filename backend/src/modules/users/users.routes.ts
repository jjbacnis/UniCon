/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Exposes self reads for both scopes and administrator listing for full sessions only.
 */
import express = require('express');
import type { RequestHandler } from 'express';
import createUsersController = require('./users.controller');
import service = require('./users.service');
import requireAdmin = require('../../middleware/require-admin');
import privateResponse = require('../../middleware/private-response');
import { requireFullSession } from '../../middleware/session-scope';
import { validateRequest } from '../../middleware/validate-request';
import { requireAbsentBody } from '../auth/auth.logout.http';
import { bodylessUserRequestSchema } from './users.validation';
function createUsersRouter(authenticate: RequestHandler) {
  const router = express.Router(),
    controller = createUsersController(service);
  router.get(
    '/me',
    privateResponse,
    authenticate,
    requireAbsentBody,
    validateRequest(bodylessUserRequestSchema),
    controller.me,
  );
  router.get(
    '/',
    privateResponse,
    authenticate,
    requireFullSession,
    requireAdmin,
    requireAbsentBody,
    validateRequest(bodylessUserRequestSchema),
    controller.usersList,
  );
  return router;
}
export = createUsersRouter;
