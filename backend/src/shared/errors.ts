/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines fixed application errors and safe mappings for known persistence failures.
 */

import mongoose = require('mongoose');

const errorDetails = {
    CREDENTIALS_REQUIRED: { status: 400, message: 'Email and password are required' },
    INVALID_CREDENTIALS: { status: 401, message: 'Email and/or password do not match' },
    AUTHENTICATION_REQUIRED: { status: 401, message: 'Authentication required' },
    INVALID_TOKEN: { status: 401, message: 'Invalid or expired token' },
    ACCOUNT_UNAVAILABLE: { status: 401, message: 'Authentication required' },
    ACCOUNT_INACTIVE: { status: 403, message: 'Account access denied' },
    ADMIN_REQUIRED: { status: 403, message: 'Administrator access required' },
    USER_NOT_FOUND: { status: 404, message: 'User not found' },
    EVENT_NOT_FOUND: { status: 404, message: 'Event not found' },
    EVENT_FORBIDDEN: { status: 403, message: 'Not authorized' },
    ROUTE_NOT_FOUND: { status: 404, message: 'Not Found' },
    INVALID_INPUT: { status: 400, message: 'Invalid request data' },
    DUPLICATE_RESOURCE: { status: 409, message: 'Resource already exists' },
    INVALID_JSON: { status: 400, message: 'Invalid JSON body' },
    PAYLOAD_TOO_LARGE: { status: 413, message: 'Request body too large' },
    UNSUPPORTED_BODY_ENCODING: { status: 415, message: 'Unsupported request body encoding' },
    REQUEST_ABORTED: { status: 400, message: 'Request aborted' },
    INTERNAL_ERROR: { status: 500, message: 'Internal server error' }
} as const;

export type ErrorCode = keyof typeof errorDetails;

export interface SafeError {
    status: number;
    message: string;
    errorCode: ErrorCode;
}

/** Only catalog entries can supply public status/messages; raw causes are not retained. */
export class ApplicationError extends Error {
    readonly status: number;
    readonly errorCode: ErrorCode;

    constructor(errorCode: ErrorCode) {
        super(errorDetails[errorCode].message);
        this.name = 'ApplicationError';
        this.status = errorDetails[errorCode].status;
        this.errorCode = errorCode;
    }
}

function describeError(errorCode: ErrorCode): SafeError {
    return { ...errorDetails[errorCode], errorCode };
}

/** Recognize actual library instances, never arbitrary names, statuses or messages. */
export function normalizeError(error: unknown): SafeError {
    if (error instanceof ApplicationError && Object.hasOwn(errorDetails, error.errorCode)) {
        return describeError(error.errorCode);
    }
    if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
        return describeError('INVALID_INPUT');
    }
    if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
        return describeError('DUPLICATE_RESOURCE');
    }
    return describeError('INTERNAL_ERROR');
}

/** Falsy rejections and Express control strings must not become next()/next('route'). */
export function asRequestError(error: unknown): Error {
    return error instanceof Error ? error : new ApplicationError('INTERNAL_ERROR');
}
