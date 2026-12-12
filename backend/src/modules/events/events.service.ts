/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Performs existing Event operations and sequential audit writes without HTTP objects.
 */

import Event = require('./events.model');
import historyService = require('../event-history/event-history.service');
import type { CreateEventInput, UpdateEventInput } from './events.validation';

type EventDocument = ReturnType<typeof Event.hydrate>;

interface EventActorContext {
    id?: unknown;
    admin?: unknown;
}

// Keep the command boundary defensive even when the service is called outside HTTP routing.
function allowedEventFields(input: UpdateEventInput): Record<string, unknown> {
    const fields: Record<string, unknown> = {};
    if (input.title !== undefined) fields.title = input.title;
    if (input.description !== undefined) fields.description = input.description;
    if (input.location !== undefined) fields.location = input.location;
    if (input.date !== undefined) fields.date = input.date;
    if (input.lat !== undefined) fields.lat = input.lat;
    if (input.lng !== undefined) fields.lng = input.lng;
    if (input.status !== undefined) fields.status = input.status;
    return fields;
}

type UpdateResult =
    | { kind: 'updated'; event: EventDocument }
    | { kind: 'not-found' }
    | { kind: 'forbidden' };

// Access the optional legacy context at the same operation stage as before extraction.
function currentActor(context: EventActorContext | undefined): EventActorContext {
    if (context === undefined) {
        throw new TypeError("Cannot read properties of undefined (reading 'id')");
    }
    return context;
}

async function getEvents(): Promise<EventDocument[]> {
    return await Event.find();
}

async function getEventById(eventId: string): Promise<EventDocument | null> {
    return await Event.findById(eventId);
}

async function createEvent(input: CreateEventInput, actor: EventActorContext | undefined): Promise<EventDocument> {
    const eventData: Record<string, unknown> = {
        ...allowedEventFields(input), createdBy: currentActor(actor).id
    };
    const event = await Event.create(eventData);
    await historyService.appendHistory({
        eventId: event._id, actorId: currentActor(actor).id, action: 'Event created'
    });
    return event;
}

async function updateEvent(
    eventId: string, input: UpdateEventInput, actor: EventActorContext | undefined
): Promise<UpdateResult> {
    const event = await Event.findById(eventId);
    if (!event) return { kind: 'not-found' };

    if (event.createdBy && event.createdBy.toString() !== currentActor(actor).id && !currentActor(actor).admin) {
        return { kind: 'forbidden' };
    }

    // The legacy admin override remains unchanged until authorization hardening.
    Object.assign(event, allowedEventFields(input));
    await event.save();
    await historyService.appendHistory({
        eventId: event._id, actorId: currentActor(actor).id, action: 'Event updated'
    });
    return { kind: 'updated', event };
}

async function deleteEvent(eventId: string, actor: EventActorContext | undefined): Promise<EventDocument | null> {
    // Physical deletion remains only for parity; removal is a separate reviewed fix.
    const event = await Event.findByIdAndDelete(eventId);
    if (!event) return null;
    await historyService.appendHistory({
        eventId: event._id, actorId: currentActor(actor).id, action: 'Event deleted'
    });
    return event;
}

async function getEventHistory(eventId: string) {
    return await historyService.getEventHistory(eventId);
}

export = { getEvents, getEventById, createEvent, updateEvent, deleteEvent, getEventHistory };
