/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines strict legacy User request schemas and their parsed update input type.
 */

import { z } from 'zod';

const emptyObjectSchema = z.strictObject({});
const optionalEmptyBodySchema = emptyObjectSchema.optional();
const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

const updateProfileBodySchema = z.strictObject({
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    email: emailSchema.optional(),
    password: z.string().min(6).optional()
});

/** Shared by User list, self-profile read and soft-delete requests. */
export const bodylessUserRequestSchema = z.strictObject({
    body: optionalEmptyBodySchema,
    params: emptyObjectSchema,
    query: emptyObjectSchema
});

export const updateProfileRequestSchema = z.strictObject({
    body: updateProfileBodySchema,
    params: emptyObjectSchema,
    query: emptyObjectSchema
});

export type BodylessUserRequest = z.output<typeof bodylessUserRequestSchema>;
export type UpdateProfileRequest = z.output<typeof updateProfileRequestSchema>;
export type UpdateProfileInput = UpdateProfileRequest['body'];
