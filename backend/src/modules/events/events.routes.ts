/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Composes existing public Event reads and protected mutation/history routes.
 */

import express = require('express');
import type { RequestHandler } from 'express';
import createEventsController = require('./events.controller');
import eventsService = require('./events.service');
import requireAdmin = require('../../middleware/require-admin');

function createEventsRouter(validateToken: RequestHandler): express.Router {
    const router = express.Router();
    const controller = createEventsController(eventsService);
    router.get('/', controller.getEvents);
    router.get('/:id', controller.getEventById);
    router.post('/', validateToken, controller.createEvent);
    router.patch('/:id', validateToken, controller.updateEvent);
    router.delete('/:id', validateToken, requireAdmin, controller.deleteEvent);
    router.get('/:id/history', validateToken, requireAdmin, controller.getEventHistory);
    return router;
}

export = createEventsRouter;
