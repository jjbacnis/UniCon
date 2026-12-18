/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Maps Events to public allowlists and owner-aware authenticated representations.
 */

import { ApplicationError } from '../../shared/errors';
import type Event = require('./events.model');
import { canUpdateEvent } from '../../shared/authorization';
import type { CurrentActor } from '../../shared/authorization';

type EventSource = Pick<ReturnType<typeof Event.hydrate>,
    '_id' | 'title' | 'description' | 'location' | 'date' | 'lat' | 'lng' | 'status' | 'createdBy'>;

export interface PublicEventDTO {
    id: string;
    title: string;
    description: string;
    location?: string;
    date: string;
    lat: number;
    lng: number;
    status: EventSource['status'];
}

export interface AuthenticatedEventDTO extends PublicEventDTO {
    canEdit: boolean;
}

export function toPublicEventDTO(event: EventSource): PublicEventDTO {
    if (event.lat == null || event.lng == null) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
    const dto: PublicEventDTO = {
        id: event._id.toString(),
        title: event.title,
        description: event.description,
        date: event.date.toISOString(),
        lat: event.lat,
        lng: event.lng,
        status: event.status
    };
    if (event.location != null) dto.location = event.location;
    return dto;
}

export function toAuthenticatedEventDTO(event: EventSource, actor: Pick<CurrentActor, 'id'>): AuthenticatedEventDTO {
    return { ...toPublicEventDTO(event), canEdit: canUpdateEvent(actor, event.createdBy?.toString()) };
}
