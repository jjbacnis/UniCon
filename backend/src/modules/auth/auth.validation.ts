/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines strict legacy password-auth request schemas and their parsed input types.
 */

import { z } from 'zod';

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());

const signInBodySchema = z.strictObject({
    email: emailSchema,
    password: z.string().min(1),
    // The current frontend submits both names in login mode; they grant no sign-in input.
    firstName: z.string().optional(),
    lastName: z.string().optional()
}).transform(({ email, password }) => ({ email, password }));

const registrationBodySchema = z.strictObject({
    email: emailSchema,
    password: z.string().min(6),
    firstName: z.string().optional(),
    lastName: z.string().optional()
});

export const signInRequestSchema = z.strictObject({
    body: signInBodySchema,
    params: z.strictObject({}),
    query: z.strictObject({})
});

export const registrationRequestSchema = z.strictObject({
    body: registrationBodySchema,
    params: z.strictObject({}),
    query: z.strictObject({})
});

export type SignInRequest = z.output<typeof signInRequestSchema>;
export type RegistrationRequest = z.output<typeof registrationRequestSchema>;
export type SignInInput = SignInRequest['body'];
export type RegistrationInput = RegistrationRequest['body'];
