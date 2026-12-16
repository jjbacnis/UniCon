/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Creates independent private Events and audit records in the caller's Post transaction.
 */
import { Types, type ClientSession, type Connection } from 'mongoose';
import { z } from 'zod';
import Event = require('./events.model');
import EventHistory = require('../event-history/event-history.model');
import { ApplicationError } from '../../shared/errors';

export const publicationEventSchema = z.strictObject({
  title: z.string().trim().min(1).max(150),
  date: z.iso.datetime({ offset: true }),
  durationMinutes: z.number().int().min(1).max(43200),
  location: z.string().trim().min(1).max(250),
  participantLimit: z.number().int().min(1).max(10000).optional(),
  tags: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[\p{L}\p{N}_-]{1,30}$/u),
    )
    .max(10)
    .refine((tags) => new Set(tags).size === tags.length),
  checkInEnabled: z.boolean(),
});
const eventRowSchema = publicationEventSchema.extend({
  _id: z.instanceof(Types.ObjectId),
  date: z.date(),
  status: z.enum(['published', 'cancelled']),
});
export function toOwnEventPreview(row: unknown) {
  const result = eventRowSchema.safeParse(row);
  if (!result.success) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const event = result.data;
  return {
    id: event._id.toHexString(),
    title: event.title,
    date: event.date.toISOString(),
    durationMinutes: event.durationMinutes,
    location: event.location,
    ...(event.participantLimit !== undefined ? { participantLimit: event.participantLimit } : {}),
    tags: event.tags,
    checkInEnabled: event.checkInEnabled,
    status: event.status,
  };
}
export async function createPublicationEvent(options: {
  connection: Connection;
  session: ClientSession;
  identity: { userId: Types.ObjectId; institutionId: Types.ObjectId; now: Date };
  input: z.output<typeof publicationEventSchema>;
  description: string;
}) {
  const { connection, session, identity, input } = options;
  const date = new Date(input.date);
  if (date <= identity.now) throw new ApplicationError('VALIDATION_ERROR');
  const model = connection.models.Event ?? connection.model('Event', Event.schema);
  const event = new model({
    title: input.title,
    description: options.description,
    date,
    location: input.location,
    durationMinutes: input.durationMinutes,
    ...(input.participantLimit !== undefined ? { participantLimit: input.participantLimit } : {}),
    tags: input.tags,
    checkInEnabled: input.checkInEnabled,
    visibility: 'onlyMe',
    institutionId: identity.institutionId,
    createdBy: identity.userId,
    status: 'published',
    createdAt: identity.now,
    updatedAt: identity.now,
  });
  await event.save({ session, timestamps: false });
  const historyModel =
    connection.models.EventHistory ?? connection.model('EventHistory', EventHistory.schema);
  await new historyModel({
    eventId: event._id,
    userId: identity.userId,
    action: 'Event created',
    createdAt: identity.now,
    updatedAt: identity.now,
  }).save({ session, timestamps: false });
  return toOwnEventPreview({
    _id: event._id,
    title: input.title,
    date,
    location: input.location,
    durationMinutes: input.durationMinutes,
    ...(input.participantLimit !== undefined ? { participantLimit: input.participantLimit } : {}),
    tags: input.tags,
    checkInEnabled: input.checkInEnabled,
    status: 'published',
  });
}
export const ownEventProjection = {
  _id: 1,
  title: 1,
  date: 1,
  location: 1,
  durationMinutes: 1,
  participantLimit: 1,
  tags: 1,
  checkInEnabled: 1,
  status: 1,
};
