/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Translates Event requests and service outcomes using the current account actor.
 */

import { ApplicationError, asRequestError } from '../../shared/errors';
import type { Request, RequestHandler } from 'express';
import type eventsService = require('./events.service');
import type {} from '../../app/types/auth';
import { readValidatedRequest } from '../../middleware/validate-request';
import type { ValidatedLocals } from '../../middleware/validate-request';
import type {
    CreateEventRequest, EventByIdRequest, EventListRequest, UpdateEventRequest
} from './events.validation';
import { readCurrentActor } from '../../shared/authorization';

type EventsService = typeof eventsService;
type EventDocument = NonNullable<Awaited<ReturnType<EventsService['getEventById']>>>;
type HistoryDocument = Awaited<ReturnType<EventsService['getEventHistory']>>[number];
type EventResponse =
    | { success: true; events: EventDocument[] }
    | { success: true; event: EventDocument }
    | { success: true; history: HistoryDocument[] };

function createEventsController(service: EventsService) {
    const getEvents: RequestHandler<
        Request['params'], EventResponse, unknown, Request['query'], ValidatedLocals<EventListRequest>
    > = async (req, res, next) => {
        try {
            readValidatedRequest(res.locals);
            const events = await service.getEvents();
            res.json({ success: true, events });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const getEventById: RequestHandler<
        Request['params'], EventResponse, unknown, Request['query'], ValidatedLocals<EventByIdRequest>
    > = async (req, res, next) => {
        try {
            const { params } = readValidatedRequest(res.locals);
            const event = await service.getEventById(params.id);
            if (event === null) {
                throw new ApplicationError('EVENT_NOT_FOUND');
            }
            res.json({ success: true, event });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const createEvent: RequestHandler<
        Request['params'], EventResponse, unknown, Request['query'], ValidatedLocals<CreateEventRequest>
    > = async (req, res, next) => {
        try {
            const { body } = readValidatedRequest(res.locals);
            const event = await service.createEvent(body, readCurrentActor(req.actor));
            res.status(201).json({ success: true, event });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const updateEvent: RequestHandler<
        Request['params'], EventResponse, unknown, Request['query'], ValidatedLocals<UpdateEventRequest>
    > = async (req, res, next) => {
        try {
            const { body, params } = readValidatedRequest(res.locals);
            const result = await service.updateEvent(params.id, body, readCurrentActor(req.actor));
            if (result.kind === 'not-found') {
                throw new ApplicationError('EVENT_NOT_FOUND');
            }
            if (result.kind === 'forbidden') {
                throw new ApplicationError('EVENT_FORBIDDEN');
            }
            res.json({ success: true, event: result.event });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const getEventHistory: RequestHandler<
        Request['params'], EventResponse, unknown, Request['query'], ValidatedLocals<EventByIdRequest>
    > = async (req, res, next) => {
        try {
            const { params } = readValidatedRequest(res.locals);
            readCurrentActor(req.actor);
            const history = await service.getEventHistory(params.id);
            res.json({ success: true, history });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    return { getEvents, getEventById, createEvent, updateEvent, getEventHistory };
}

export = createEventsController;
