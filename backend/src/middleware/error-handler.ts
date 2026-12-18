/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Maps parser failures at their boundary and emits safe API errors without raw logging.
 */

import type { ErrorRequestHandler } from 'express';
import { ApplicationError, normalizeError, type ApiErrorDTO } from '../shared/errors';
import type {} from './request-context';

/** Installed immediately after body parsers, before routes can supply lookalike errors. */
export const bodyParserErrorHandler: ErrorRequestHandler = (error: unknown, req, res, next) => {
    if (error instanceof Error && 'type' in error) {
        switch (error.type) {
            case 'entity.parse.failed':
                return next(new ApplicationError(error instanceof SyntaxError ? 'INVALID_JSON' : 'VALIDATION_ERROR'));
            case 'entity.too.large':
            case 'parameters.too.many':
                return next(new ApplicationError('PAYLOAD_TOO_LARGE'));
            case 'charset.unsupported':
            case 'encoding.unsupported':
                return next(new ApplicationError('UNSUPPORTED_BODY_ENCODING'));
            case 'request.aborted':
                return next(new ApplicationError('REQUEST_ABORTED'));
            case 'request.size.invalid':
            case 'querystring.parse.rangeError':
                return next(new ApplicationError('VALIDATION_ERROR'));
        }
    }
    next(error);
};

export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
    const safeError = normalizeError(error);
    if (req.requestContext) req.requestContext.errorCode = safeError.errorCode;
    if (res.headersSent || res.destroyed || req.aborted) {
        // End a partial response without a second write or Express's default stack logger.
        res.destroy();
        return;
    }
    if (safeError.retryAfterSeconds !== undefined) {
        res.setHeader('Retry-After', String(safeError.retryAfterSeconds));
    }
    const body: ApiErrorDTO = { success: false, code: safeError.errorCode, message: safeError.message };
    res.status(safeError.status).json(body);
};
