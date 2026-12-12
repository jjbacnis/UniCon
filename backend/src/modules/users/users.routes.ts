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

function createUsersRouter(validateToken: RequestHandler): express.Router {
    const router = express.Router();
    const controller = createUsersController(usersService);
    router.get('/', validateToken, requireAdmin, controller.usersList);
    router.get('/me', validateToken, controller.me);
    router.patch('/me', validateToken, controller.updateMe);
    router.put('/me', validateToken, controller.updateMe);
    router.delete('/me', validateToken, controller.softDeleteMe);
    return router;
}

export = createUsersRouter;
