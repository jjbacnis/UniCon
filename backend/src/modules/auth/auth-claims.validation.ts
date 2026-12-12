/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Validates verified legacy JWT payloads without coercing identity or NumericDate claims.
 */

import { z } from 'zod';

export const authClaimsSchema = z.object({
    id: z.string().regex(/^[0-9a-fA-F]{24}$/),
    email: z.email(),
    admin: z.boolean(),
    iat: z.number().finite().int(),
    exp: z.number().finite().int()
}).refine(claims => claims.exp > claims.iat);

export type VerifiedAuthClaims = z.output<typeof authClaimsSchema>;
