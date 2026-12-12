/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Composes the public legacy password authentication routes with explicit settings.
 */

import express = require('express');
import createAuthController = require('./auth.controller');
import createAuthService = require('./auth.service');
import type { Environment } from '../../config/environment';

function createAuthRouter(config: Pick<Environment, 'JWT_SECRET'>): express.Router {
    const router = express.Router();
    const controller = createAuthController(createAuthService(config));
    router.post('/register', controller.register);
    router.post('/login', controller.signin);
    return router;
}

export = createAuthRouter;
