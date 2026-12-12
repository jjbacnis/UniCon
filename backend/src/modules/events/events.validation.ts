/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines strict legacy Event request schemas and schema-derived service inputs.
 */

import { z } from 'zod';

const emptyObjectSchema = z.strictObject({});
const optionalEmptyBodySchema = emptyObjectSchema.optional();
const eventIdParamsSchema = z.strictObject({
    id: z.string().regex(/^[0-9a-fA-F]{24}$/)
});
const eventStatusSchema = z.enum(['published', 'cancelled', 'deleted']);

const eventFields = {
    title: z.string().trim().min(1).max(150),
    description: z.string().trim().min(1).max(2000),
    location: z.string().trim().max(250).optional(),
    date: z.iso.datetime({ offset: true }),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    status: eventStatusSchema.optional()
};

const createEventBodySchema = z.strictObject(eventFields);
const updateEventBodySchema = createEventBodySchema.partial();

export const eventListRequestSchema = z.strictObject({
    body: optionalEmptyBodySchema,
    params: emptyObjectSchema,
    query: emptyObjectSchema
});

/** Shared by Event detail, delete and history requests. */
export const eventByIdRequestSchema = z.strictObject({
    body: optionalEmptyBodySchema,
    params: eventIdParamsSchema,
    query: emptyObjectSchema
});

export const createEventRequestSchema = z.strictObject({
    body: createEventBodySchema,
    params: emptyObjectSchema,
    query: emptyObjectSchema
});

export const updateEventRequestSchema = z.strictObject({
    body: updateEventBodySchema,
    params: eventIdParamsSchema,
    query: emptyObjectSchema
});

export type EventListRequest = z.output<typeof eventListRequestSchema>;
export type EventByIdRequest = z.output<typeof eventByIdRequestSchema>;
export type CreateEventRequest = z.output<typeof createEventRequestSchema>;
export type UpdateEventRequest = z.output<typeof updateEventRequestSchema>;
export type CreateEventInput = CreateEventRequest['body'];
export type UpdateEventInput = UpdateEventRequest['body'];
