/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Translates Event requests, service outcomes and legacy actor context into HTTP.
 */

import { asRequestError } from '../../shared/errors';
import type { Request, RequestHandler } from 'express';
import type eventsService = require('./events.service');
import type {} from '../../app/types/auth';
import { readValidatedRequest } from '../../middleware/validate-request';
import type { ValidatedLocals } from '../../middleware/validate-request';
import type {
    CreateEventRequest, EventByIdRequest, EventListRequest, UpdateEventRequest
} from './events.validation';

type EventsService = typeof eventsService;
type EventDocument = NonNullable<Awaited<ReturnType<EventsService['getEventById']>>>;
type HistoryDocument = Awaited<ReturnType<EventsService['getEventHistory']>>[number];
type EventResponse =
    | { success: true; events: EventDocument[] }
    | { success: true; event: EventDocument }
    | { success: true; history: HistoryDocument[] }
    | { success: true; message: string }
    | { success: false; message: string };

// Claims remain unknown; missing context is handled lazily by the legacy operation.
function currentAuth(req: Pick<Request, 'auth'>): Parameters<EventsService['createEvent']>[1] {
    return typeof req.auth === 'string' ? {} : req.auth;
}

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
                // Preserve the known missing-detail failure until its separate P3 fix.
                throw new TypeError("Cannot read properties of null (reading 'title')");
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
            const event = await service.createEvent(body, currentAuth(req));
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
            const result = await service.updateEvent(params.id, body, currentAuth(req));
            if (result.kind === 'not-found') {
                return res.status(404).json({ success: false, message: 'Event not found' });
            }
            if (result.kind === 'forbidden') {
                return res.status(403).json({ success: false, message: 'Not authorized' });
            }
            res.json({ success: true, event: result.event });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const deleteEvent: RequestHandler<
        Request['params'], EventResponse, unknown, Request['query'], ValidatedLocals<EventByIdRequest>
    > = async (req, res, next) => {
        try {
            const { params } = readValidatedRequest(res.locals);
            const event = await service.deleteEvent(params.id, currentAuth(req));
            if (!event) {
                return res.status(404).json({ success: false, message: 'Event not found' });
            }
            res.json({ success: true, message: 'Event deleted successfully' });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const getEventHistory: RequestHandler<
        Request['params'], EventResponse, unknown, Request['query'], ValidatedLocals<EventByIdRequest>
    > = async (req, res, next) => {
        try {
            const { params } = readValidatedRequest(res.locals);
            const history = await service.getEventHistory(params.id);
            res.json({ success: true, history });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    return { getEvents, getEventById, createEvent, updateEvent, deleteEvent, getEventHistory };
}

export = createEventsController;
