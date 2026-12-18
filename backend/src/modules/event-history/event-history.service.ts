/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Appends and reads existing Event audit records without invoking Event commands.
 */

import EventHistory = require('./event-history.model');

interface HistoryInput {
    eventId: unknown;
    actorId: unknown;
    action: string;
}

async function appendHistory(input: HistoryInput): Promise<void> {
    // Preserve the legacy Mongoose casting boundary for unvalidated actor IDs.
    const historyData: Record<string, unknown> = {
        eventId: input.eventId,
        userId: input.actorId,
        action: input.action
    };
    await EventHistory.create(historyData);
}

async function getEventHistory(eventId: string): Promise<ReturnType<typeof EventHistory.hydrate>[]> {
    return await EventHistory.find({ eventId });
}

export = { appendHistory, getEventHistory };
