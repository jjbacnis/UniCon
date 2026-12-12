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
import { toAuthenticatedEventDTO, toPublicEventDTO } from './events.dto';
import type { AuthenticatedEventDTO, PublicEventDTO } from './events.dto';
import { toEventHistoryDTO } from '../event-history/event-history.dto';
import type { EventHistoryDTO } from '../event-history/event-history.dto';

type EventsService = typeof eventsService;
type EventResponse =
    | { success: true; events: PublicEventDTO[] | AuthenticatedEventDTO[] }
    | { success: true; event: PublicEventDTO | AuthenticatedEventDTO }
    | { success: true; history: EventHistoryDTO[] };

function createEventsController(service: EventsService) {
    const getEvents: RequestHandler<
        Request['params'], EventResponse, unknown, Request['query'], ValidatedLocals<EventListRequest>
    > = async (req, res, next) => {
        try {
            readValidatedRequest(res.locals);
            const actor = readCurrentActor(req.actor);
            const events = await service.getEvents();
            res.json({ success: true, events: events.map(event => toAuthenticatedEventDTO(event, actor)) });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const getEventById: RequestHandler<
        Request['params'], EventResponse, unknown, Request['query'], ValidatedLocals<EventByIdRequest>
    > = async (req, res, next) => {
        try {
            const { params } = readValidatedRequest(res.locals);
            const actor = readCurrentActor(req.actor);
            const event = await service.getEventById(params.id);
            if (event === null) {
                throw new ApplicationError('EVENT_NOT_FOUND');
            }
            res.json({ success: true, event: toAuthenticatedEventDTO(event, actor) });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const createEvent: RequestHandler<
        Request['params'], EventResponse, unknown, Request['query'], ValidatedLocals<CreateEventRequest>
    > = async (req, res, next) => {
        try {
            const { body } = readValidatedRequest(res.locals);
            const actor = readCurrentActor(req.actor);
            const event = await service.createEvent(body, actor);
            res.status(201).json({ success: true, event: toAuthenticatedEventDTO(event, actor) });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const updateEvent: RequestHandler<
        Request['params'], EventResponse, unknown, Request['query'], ValidatedLocals<UpdateEventRequest>
    > = async (req, res, next) => {
        try {
            const { body, params } = readValidatedRequest(res.locals);
            const actor = readCurrentActor(req.actor);
            const result = await service.updateEvent(params.id, body, actor);
            if (result.kind === 'not-found') {
                throw new ApplicationError('EVENT_NOT_FOUND');
            }
            if (result.kind === 'forbidden') {
                throw new ApplicationError('EVENT_FORBIDDEN');
            }
            res.json({ success: true, event: toAuthenticatedEventDTO(result.event, actor) });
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
            res.json({ success: true, history: history.map(toEventHistoryDTO) });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const getPublicEvents: RequestHandler<
        Request['params'], EventResponse, unknown, Request['query'], ValidatedLocals<EventListRequest>
    > = async (req, res, next) => {
        try {
            readValidatedRequest(res.locals);
            const events = await service.getEvents();
            res.json({ success: true, events: events.map(toPublicEventDTO) });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    const getPublicEventById: RequestHandler<
        Request['params'], EventResponse, unknown, Request['query'], ValidatedLocals<EventByIdRequest>
    > = async (req, res, next) => {
        try {
            const { params } = readValidatedRequest(res.locals);
            const event = await service.getEventById(params.id);
            if (event === null) throw new ApplicationError('EVENT_NOT_FOUND');
            res.json({ success: true, event: toPublicEventDTO(event) });
        } catch (err) {
            next(asRequestError(err));
        }
    };

    return { getEvents, getEventById, createEvent, updateEvent, getEventHistory, getPublicEvents, getPublicEventById };
}

export = createEventsController;
