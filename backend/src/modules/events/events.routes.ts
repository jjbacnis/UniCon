/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Separates public Event representations from current-account reads and commands.
 */

import express = require('express');
import type { RequestHandler } from 'express';
import createEventsController = require('./events.controller');
import eventsService = require('./events.service');
import requireAdmin = require('../../middleware/require-admin');
import privateResponse = require('../../middleware/private-response');
import { validateRequest } from '../../middleware/validate-request';
import {
  createEventRequestSchema,
  eventByIdRequestSchema,
  eventListRequestSchema,
  updateEventRequestSchema,
} from './events.validation';

function createEventsRouters(validateToken: RequestHandler | RequestHandler[]) {
  const authenticatedRouter = express.Router();
  const publicRouter = express.Router();
  const controller = createEventsController(eventsService);
  publicRouter.get('/', validateRequest(eventListRequestSchema), controller.getPublicEvents);
  publicRouter.get('/:id', validateRequest(eventByIdRequestSchema), controller.getPublicEventById);
  authenticatedRouter.get(
    '/',
    privateResponse,
    validateToken,
    validateRequest(eventListRequestSchema),
    controller.getEvents,
  );
  authenticatedRouter.get(
    '/:id',
    privateResponse,
    validateToken,
    validateRequest(eventByIdRequestSchema),
    controller.getEventById,
  );
  authenticatedRouter.post(
    '/',
    privateResponse,
    validateToken,
    validateRequest(createEventRequestSchema),
    controller.createEvent,
  );
  authenticatedRouter.patch(
    '/:id',
    privateResponse,
    validateToken,
    validateRequest(updateEventRequestSchema),
    controller.updateEvent,
  );
  authenticatedRouter.get(
    '/:id/history',
    privateResponse,
    validateToken,
    requireAdmin,
    validateRequest(eventByIdRequestSchema),
    controller.getEventHistory,
  );
  return { publicRouter, authenticatedRouter };
}

export = createEventsRouters;
