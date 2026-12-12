/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Translates Event requests, service outcomes and legacy actor context into HTTP.
 */

import { asRequestError } from '../../shared/errors';
import type { Request, RequestHandler } from 'express';
import type eventsService = require('./events.service');
import type {} from '../../app/types/auth';

type EventsService = typeof eventsService;
type EventDocument = NonNullable<Awaited<ReturnType<EventsService['getEventById']>>>;
type HistoryDocument = Awaited<ReturnType<EventsService['getEventHistory']>>[number];
type EventInput = Parameters<EventsService['createEvent']>[0];
type EventResponse =
    | { success: true; events: EventDocument[] }
    | { success: true; event: EventDocument }
    | { success: true; history: HistoryDocument[] }
    | { success: true; message: string }
    | { success: false; message: string };

interface EventParams {
    id: string;
}

// Claims remain unknown; missing context is handled lazily by the legacy operation.
function currentAuth(req: Pick<Request, 'auth'>): Parameters<EventsService['createEvent']>[1] {
    return typeof req.auth === 'string' ? {} : req.auth;
}

function createEventsController(service: EventsService) {
    const getEvents: RequestHandler<Request['params'], EventResponse> = async (req, res, next) => {
        try {
            const events = await service.getEvents();
            res.json({ success: true, events });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const getEventById: RequestHandler<EventParams, EventResponse> = async (req, res, next) => {
        try {
            const event = await service.getEventById(req.params.id);
            if (event === null) {
                // Preserve the known missing-detail failure until its separate P3 fix.
                throw new TypeError("Cannot read properties of null (reading 'title')");
            }
            res.json({ success: true, event });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const createEvent: RequestHandler<Request['params'], EventResponse, EventInput> = async (req, res, next) => {
        try {
            const event = await service.createEvent(req.body, currentAuth(req));
            res.status(201).json({ success: true, event });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const updateEvent: RequestHandler<EventParams, EventResponse, EventInput> = async (req, res, next) => {
        try {
            const result = await service.updateEvent(req.params.id, req.body, currentAuth(req));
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

    const deleteEvent: RequestHandler<EventParams, EventResponse> = async (req, res, next) => {
        try {
            const event = await service.deleteEvent(req.params.id, currentAuth(req));
            if (!event) {
                return res.status(404).json({ success: false, message: 'Event not found' });
            }
            res.json({ success: true, message: 'Event deleted successfully' });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const getEventHistory: RequestHandler<EventParams, EventResponse> = async (req, res, next) => {
        try {
            const history = await service.getEventHistory(req.params.id);
            res.json({ success: true, history });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    return { getEvents, getEventById, createEvent, updateEvent, deleteEvent, getEventHistory };
}

export = createEventsController;
