/**
 * @file index.ts (routers)
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Creates API routes mounted under /api with explicitly configured auth.
 *  - Auth: register and login (public).
 *  - Users: all routes need a token; listing all users also needs admin.
 *  - Events: listing and viewing are public; create and update need a
 *    current-account authentication; history also needs admin. Editing is owner-only.
 */

import express = require('express');
import createAuthRouter = require('../../modules/auth/auth.routes');
import createAuthenticate = require('../../middleware/authenticate');
import type { Environment } from '../../config/environment';
import createUsersRouter = require('../../modules/users/users.routes');
import createEventsRouter = require('../../modules/events/events.routes');
import usersService = require('../../modules/users/users.service');

function createRouter(config: Pick<Environment, 'JWT_SECRET'>): express.Router {
    const router = express.Router();
    const validateToken = createAuthenticate(config, accountId => usersService.getAccountFacts(accountId));

    // Routes for authentication and user management
    router.get('/health', (req, res) => res.json({ success: true, status: 'ok' }));
    router.use('/auth', createAuthRouter(config));

    // Routes for user management
    router.use('/users', createUsersRouter(validateToken));

    // Routes for event management
    router.use('/events', createEventsRouter(validateToken));

    return router;
}

export = createRouter;
