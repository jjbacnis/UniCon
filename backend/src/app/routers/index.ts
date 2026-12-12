/**
 * @file index.ts (routers)
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Creates API routes mounted under /api with explicitly configured auth.
 *  - Auth: register and login (public).
 *  - Users: all routes need a token; listing all users also needs admin.
 *  - Events: listing and viewing are public; create and update need a
 *    token; delete needs a token and admin.
 */

import express = require('express');
import createAuthRouter = require('../../modules/auth/auth.routes');
import createAuthenticate = require('../../middleware/authenticate');
import requireAdmin = require('../../middleware/require-admin');
import type { Environment } from '../../config/environment';
import createUsersRouter = require('../../modules/users/users.routes');
import eventController = require('../controllers/events');

function createRouter(config: Pick<Environment, 'JWT_SECRET'>): express.Router {
    const router = express.Router();
    const validateToken = createAuthenticate(config);

    // Routes for authentication and user management
    router.get('/health', (req, res) => res.json({ success: true, status: 'ok' }));
    router.use('/auth', createAuthRouter(config));

    // Routes for user management
    router.use('/users', createUsersRouter(validateToken));

    // Routes for event management
    router.get('/events', eventController.getEvents);
    router.get('/events/:id', eventController.getEventById);

    router.post(
        '/events',
        validateToken,
        eventController.createEvent
    );

    router.patch(
        '/events/:id',
        validateToken,
        eventController.updateEvent
    );

    router.delete(
        '/events/:id',
        validateToken,
        requireAdmin,
        eventController.deleteEvent
    );

    router.get(
        '/events/:id/history',
        validateToken,
        requireAdmin,
        eventController.getEventHistory
    );


    return router;
}

export = createRouter;
