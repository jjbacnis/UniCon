/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Maps authorized audit records to explicit string identifiers and ISO timestamps.
 */

import type EventHistory = require('./event-history.model');

type HistorySource = Pick<ReturnType<typeof EventHistory.hydrate>, '_id' | 'eventId' | 'userId' | 'action' | 'createdAt'>;

export interface EventHistoryDTO {
    id: string;
    eventId: string;
    userId: string;
    action: string;
    createdAt: string;
}

export function toEventHistoryDTO(history: HistorySource): EventHistoryDTO {
    return {
        id: history._id.toString(),
        eventId: history.eventId.toString(),
        userId: history.userId.toString(),
        action: history.action,
        createdAt: history.createdAt.toISOString()
    };
}
