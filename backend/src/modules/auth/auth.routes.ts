/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Composes the public legacy password authentication routes with explicit settings.
 */

import express = require('express');
import createAuthController = require('./auth.controller');
import createAuthService = require('./auth.service');
import type { Environment } from '../../config/environment';
import { validateRequest } from '../../middleware/validate-request';
import { signInRequestSchema, registrationRequestSchema } from './auth.validation';
import privateResponse = require('../../middleware/private-response');

function createAuthRouter(config: Pick<Environment, 'JWT_SECRET'>): express.Router {
    const router = express.Router();
    const controller = createAuthController(createAuthService(config));
    router.post('/register', privateResponse, validateRequest(registrationRequestSchema), controller.register);
    router.post('/login', privateResponse, validateRequest(signInRequestSchema), controller.signin);
    return router;
}

export = createAuthRouter;
