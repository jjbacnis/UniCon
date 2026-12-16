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

type EventActorContext = Pick<CurrentActor, 'id'>;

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
    // Private composer Events are available only through the owner-scoped publication read model.
    return await Event.find({ visibility: { $exists: false } });
}

async function getEventById(eventId: string): Promise<EventDocument | null> {
    const event = await Event.findById(eventId);
    return event && event.visibility !== undefined ? null : event;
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
    if (!event || event.visibility !== undefined) return { kind: 'not-found' };

    if (!canUpdateEvent(actor, event.createdBy?.toString())) {
        return { kind: 'forbidden' };
    }

    Object.assign(event, allowedEventFields(input));
    await event.save();
    await historyService.appendHistory({
        eventId: event._id, actorId: actor.id, action: 'Event updated'
    });
    return { kind: 'updated', event };
}

async function getEventHistory(eventId: string) {
    return await historyService.getEventHistory(eventId);
}

export = { getEvents, getEventById, createEvent, updateEvent, getEventHistory };
