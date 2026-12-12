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
import { validateRequest } from '../../middleware/validate-request';
import {
    createEventRequestSchema, eventByIdRequestSchema, eventListRequestSchema, updateEventRequestSchema
} from './events.validation';

function createEventsRouter(validateToken: RequestHandler): express.Router {
    const router = express.Router();
    const controller = createEventsController(eventsService);
    router.get('/', validateRequest(eventListRequestSchema), controller.getEvents);
    router.get('/:id', validateRequest(eventByIdRequestSchema), controller.getEventById);
    router.post('/', validateToken, validateRequest(createEventRequestSchema), controller.createEvent);
    router.patch('/:id', validateToken, validateRequest(updateEventRequestSchema), controller.updateEvent);
    router.delete(
        '/:id', validateToken, requireAdmin, validateRequest(eventByIdRequestSchema), controller.deleteEvent
    );
    router.get(
        '/:id/history', validateToken, requireAdmin, validateRequest(eventByIdRequestSchema), controller.getEventHistory
    );
    return router;
}

export = createEventsRouter;
