/**
 * @file events.ts (controller)
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Handles event CRUD: list all events, get one by ID, create, update and
 * delete. New events are stamped with the logged-in user as createdBy.
 * Only the creator or an admin can update an event. Errors are passed to
 * the central error handler with next(err).
 */

import Event = require('../models/events');
import EventHistory = require('../models/eventHistory');
import type { Request, RequestHandler } from 'express';
import type {} from '../types/auth';

type EventDocument = ReturnType<typeof Event.hydrate>;
type HistoryDocument = ReturnType<typeof EventHistory.hydrate>;
type EventResponse =
    | { success: true; events: EventDocument[] }
    | { success: true; event: EventDocument }
    | { success: true; history: HistoryDocument[] }
    | { success: true; message: string }
    | { success: false; message: string };

interface EventParams {
    id: string;
}

// Expected client fields only; preserve legacy body spreading/assignment until P3.
interface EventBody {
    title?: string;
    description?: string;
    location?: string;
    date?: string;
    lat?: number;
    lng?: number;
    status?: 'published' | 'cancelled' | 'deleted';
    [field: string]: unknown;
}

// Do not upgrade the legacy decoded JWT context to validated application claims.
function currentAuth(req: Pick<Request, 'auth'>): { id?: unknown; admin?: unknown } {
    const context = req.auth;
    if (typeof context === 'string') return {};
    if (context === undefined) {
        throw new TypeError("Cannot read properties of undefined (reading 'id')");
    }
    return context;
}

// Get all events
const getEvents: RequestHandler<Request['params'], EventResponse> = async (req, res, next) => {
    try {
        const events = await Event.find();

        res.json({
            success: true,
            events
        });
    } catch (err) {
        next(err);
    }
};

// Get one event by ID
const getEventById: RequestHandler<EventParams, EventResponse> = async (req, res, next) => {
    try {
        const event = await Event.findById(req.params.id);
        if (event === null) {
            // Preserve the existing null-read failure; correcting it is a separate P3 fix.
            throw new TypeError("Cannot read properties of null (reading 'title')");
        }
        console.log(`Event: ${event.title} found`);

        res.json({
            success: true,
            event
        });
    } catch (err) {
        next(err);
    }
};

// Create an event
const createEvent: RequestHandler<Request['params'], EventResponse, EventBody> = async (req, res, next) => {
    try {
        // Raw legacy input is still cast/validated by Mongoose, not by JWT typing.
        const eventData: Record<string, unknown> = {
            ...req.body,
            createdBy: currentAuth(req).id
        };
        const event = await Event.create(eventData);

        const historyData: Record<string, unknown> = {
            eventId: event._id,
            userId: currentAuth(req).id,
            action: 'Event created'
        };
        await EventHistory.create(historyData);

        res.status(201).json({
            success: true,
            event
        });
    } catch (err) {
        next(err);
    }
};

// Update an event
const updateEvent: RequestHandler<EventParams, EventResponse, EventBody> = async (req, res, next) => {
    try {
        const event = await Event.findById(req.params.id);

        if (!event) {
            return res.status(404).json({
                success: false,
                message: 'Event not found'
            });
        }

        if (
            event.createdBy &&
            event.createdBy.toString() !== currentAuth(req).id &&
            !currentAuth(req).admin
        ) {
            return res.status(403).json({
                success: false,
                message: 'Not authorized'
            });
        }

        Object.assign(event, req.body);
        await event.save();

        const historyData: Record<string, unknown> = {
            eventId: event._id,
            userId: currentAuth(req).id,
            action: 'Event updated'
        };
        await EventHistory.create(historyData);

        res.json({
            success: true,
            event
        });
    } catch (err) {
        next(err);
    }
};

// Delete an event
const deleteEvent: RequestHandler<EventParams, EventResponse> = async (req, res, next) => {
    try {
        const event = await Event.findByIdAndDelete(req.params.id);

        if (!event) {
            return res.status(404).json({
                success: false,
                message: 'Event not found'
            });
        }

        const historyData: Record<string, unknown> = {
            eventId: event._id,
            userId: currentAuth(req).id,
            action: 'Event deleted'
        };
        await EventHistory.create(historyData);

        res.json({
            success: true,
            message: 'Event deleted successfully'
        });
    } catch (err) {
        next(err);
    }
};

const getEventHistory: RequestHandler<EventParams, EventResponse> = async (req, res, next) => {
    try {
        const history = await EventHistory.find({
            eventId: req.params.id
        });

        res.json({
            success: true,
            history
        });
    } catch (err) {
        next(err);
    }
};

export = { getEvents, getEventById, createEvent, updateEvent, deleteEvent, getEventHistory };
