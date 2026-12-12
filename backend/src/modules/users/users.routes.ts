/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Composes account routes with the existing token/admin gates before each handler.
 */

import express = require('express');
import type { RequestHandler } from 'express';
import createUsersController = require('./users.controller');
import usersService = require('./users.service');
import requireAdmin = require('../../middleware/require-admin');
import { validateRequest } from '../../middleware/validate-request';
import { bodylessUserRequestSchema, updateProfileRequestSchema } from './users.validation';
import privateResponse = require('../../middleware/private-response');

function createUsersRouter(validateToken: RequestHandler): express.Router {
    const router = express.Router();
    const controller = createUsersController(usersService);
    router.get('/', privateResponse, validateToken, requireAdmin, validateRequest(bodylessUserRequestSchema), controller.usersList);
    router.get('/me', privateResponse, validateToken, validateRequest(bodylessUserRequestSchema), controller.me);
    router.patch('/me', privateResponse, validateToken, validateRequest(updateProfileRequestSchema), controller.updateMe);
    router.put('/me', privateResponse, validateToken, validateRequest(updateProfileRequestSchema), controller.updateMe);
    router.delete('/me', privateResponse, validateToken, validateRequest(bodylessUserRequestSchema), controller.softDeleteMe);
    return router;
}

export = createUsersRouter;
