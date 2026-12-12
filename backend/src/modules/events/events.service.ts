/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Performs existing Event operations and sequential audit writes without HTTP objects.
 */

import Event = require('./events.model');
import historyService = require('../event-history/event-history.service');
import type { CreateEventInput, UpdateEventInput } from './events.validation';
import { canUpdateEvent } from '../../shared/authorization';
import type { CurrentActor } from '../../shared/authorization';

type EventDocument = ReturnType<typeof Event.hydrate>;

type EventActorContext = Pick<CurrentActor, 'id' | 'admin'>;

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

async function getEvents(): Promise<EventDocument[]> {
    return await Event.find();
}

async function getEventById(eventId: string): Promise<EventDocument | null> {
    return await Event.findById(eventId);
}

async function createEvent(input: CreateEventInput, actor: EventActorContext): Promise<EventDocument> {
    const eventData: Record<string, unknown> = {
        ...allowedEventFields(input), createdBy: actor.id
    };
    const event = await Event.create(eventData);
    await historyService.appendHistory({
        eventId: event._id, actorId: actor.id, action: 'Event created'
    });
    return event;
}

async function updateEvent(
    eventId: string, input: UpdateEventInput, actor: EventActorContext
): Promise<UpdateResult> {
    const event = await Event.findById(eventId);
    if (!event) return { kind: 'not-found' };

    if (!canUpdateEvent(actor, event.createdBy?.toString())) {
        return { kind: 'forbidden' };
    }

    // The owner-or-admin rule remains until the separately reviewed 04J change.
    Object.assign(event, allowedEventFields(input));
    await event.save();
    await historyService.appendHistory({
        eventId: event._id, actorId: actor.id, action: 'Event updated'
    });
    return { kind: 'updated', event };
}

async function deleteEvent(eventId: string, actor: EventActorContext): Promise<EventDocument | null> {
    // Physical deletion remains only for parity; removal is a separate reviewed fix.
    const event = await Event.findByIdAndDelete(eventId);
    if (!event) return null;
    await historyService.appendHistory({
        eventId: event._id, actorId: actor.id, action: 'Event deleted'
    });
    return event;
}

async function getEventHistory(eventId: string) {
    return await historyService.getEventHistory(eventId);
}

export = { getEvents, getEventById, createEvent, updateEvent, deleteEvent, getEventHistory };
