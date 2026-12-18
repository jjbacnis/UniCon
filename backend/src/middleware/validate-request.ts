/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Parses explicit request sources into typed locals without mutating raw input or exposing Zod errors.
 */

import type { Request, RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { ApplicationError, asRequestError } from '../shared/errors';

export interface ValidatedLocals<ParsedRequest> {
    validated?: ParsedRequest;
}

export function validateRequest<ParsedRequest>(schema: ZodType<ParsedRequest>): RequestHandler<
    Request['params'], unknown, unknown, Request['query'], ValidatedLocals<ParsedRequest>
> {
    return (req, res, next) => {
        delete res.locals.validated;
        try {
            const result = schema.safeParse({ body: req.body, params: req.params, query: req.query });
            if (!result.success) return next(new ApplicationError('VALIDATION_ERROR'));
            res.locals.validated = result.data;
            next();
        } catch (error) {
            next(asRequestError(error));
        }
    };
}

/** Missing validation is a server wiring error, never permission to use the raw body. */
export function readValidatedRequest<ParsedRequest>(locals: ValidatedLocals<ParsedRequest>): ParsedRequest {
    if (locals.validated === undefined) throw new ApplicationError('INTERNAL_ERROR');
    return locals.validated;
}
