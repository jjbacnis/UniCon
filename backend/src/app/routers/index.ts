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
import createAuthController = require('../controllers/auth');
import type { Environment } from '../../config/environment';
import users = require('../controllers/users');
import eventController = require('../controllers/events');

function createRouter(config: Pick<Environment, 'JWT_SECRET'>): express.Router {
    const router = express.Router();
    const auth = createAuthController(config);

    // Routes for authentication and user management
    router.get('/health', (req, res) => res.json({ success: true, status: 'ok' }));
    router.post('/auth/register', auth.register);
    router.post('/auth/login', auth.signin);

    // Routes for user management
    router.get('/users', auth.validateToken, auth.requireAdmin, users.usersList);
    router.get('/users/me', auth.validateToken, users.me);
    router.patch('/users/me', auth.validateToken, users.updateMe);
    router.put('/users/me', auth.validateToken, users.updateMe);
    router.delete('/users/me', auth.validateToken, users.softDeleteMe);

    // Routes for event management
    router.get('/events', eventController.getEvents);
    router.get('/events/:id', eventController.getEventById);

    router.post(
        '/events',
        auth.validateToken,
        eventController.createEvent
    );

    router.patch(
        '/events/:id',
        auth.validateToken,
        eventController.updateEvent
    );

    router.delete(
        '/events/:id',
        auth.validateToken,
        auth.requireAdmin,
        eventController.deleteEvent
    );

    router.get(
        '/events/:id/history',
        auth.validateToken,
        auth.requireAdmin,
        eventController.getEventHistory
    );


    return router;
}

export = createRouter;
