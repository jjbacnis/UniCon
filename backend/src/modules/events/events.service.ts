/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Performs existing Event operations and sequential audit writes without HTTP objects.
 */

import Event = require('./events.model');
import historyService = require('../event-history/event-history.service');

type EventDocument = ReturnType<typeof Event.hydrate>;

interface EventInput {
    title?: string;
    description?: string;
    location?: string;
    date?: string;
    lat?: number;
    lng?: number;
    status?: 'published' | 'cancelled' | 'deleted';
    [field: string]: unknown;
}

interface EventActorContext {
    id?: unknown;
    admin?: unknown;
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

async function createEvent(input: EventInput, actor: EventActorContext | undefined): Promise<EventDocument> {
    const eventData: Record<string, unknown> = { ...input, createdBy: currentActor(actor).id };
    const event = await Event.create(eventData);
    await historyService.appendHistory({
        eventId: event._id, actorId: currentActor(actor).id, action: 'Event created'
    });
    return event;
}

async function updateEvent(
    eventId: string, input: EventInput, actor: EventActorContext | undefined
): Promise<UpdateResult> {
    const event = await Event.findById(eventId);
    if (!event) return { kind: 'not-found' };

    if (event.createdBy && event.createdBy.toString() !== currentActor(actor).id && !currentActor(actor).admin) {
        return { kind: 'forbidden' };
    }

    // Broad assignment and the admin override remain legacy behavior until scoped fixes.
    Object.assign(event, input);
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
