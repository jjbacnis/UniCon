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
    ACCESS_TOKEN_MALFORMED: { status: 401, message: 'Malformed access token' },
    ACCESS_TOKEN_INVALID: { status: 401, message: 'Invalid access token' },
    ACCESS_TOKEN_EXPIRED: { status: 401, message: 'Access token expired' },
    ACCOUNT_UNAVAILABLE: { status: 401, message: 'Authentication required' },
    ACCOUNT_INACTIVE: { status: 403, message: 'Account access denied' },
    ADMIN_REQUIRED: { status: 403, message: 'Administrator access required' },
    USER_NOT_FOUND: { status: 404, message: 'User not found' },
    EVENT_NOT_FOUND: { status: 404, message: 'Event not found' },
    EVENT_FORBIDDEN: { status: 403, message: 'Not authorized' },
    ROUTE_NOT_FOUND: { status: 404, message: 'Not Found' },
    VALIDATION_ERROR: { status: 400, message: 'Invalid request data' },
    DUPLICATE_RESOURCE: { status: 409, message: 'Resource already exists' },
    INVALID_JSON: { status: 400, message: 'Invalid JSON body' },
    PAYLOAD_TOO_LARGE: { status: 413, message: 'Request body too large' },
    UNSUPPORTED_BODY_ENCODING: { status: 415, message: 'Unsupported request body encoding' },
    REQUEST_ABORTED: { status: 400, message: 'Request aborted' },
    UNSUPPORTED_EMAIL_DOMAIN: { status: 400, message: 'Email domain is not supported' },
    OTP_INVALID: { status: 400, message: 'Invalid verification code or challenge' },
    OTP_EXPIRED: { status: 410, message: 'Verification challenge expired' },
    OTP_CHALLENGE_LOCKED: { status: 429, message: 'Verification challenge is locked' },
    RATE_LIMIT_EXCEEDED: { status: 429, message: 'Too many requests' },
    ONBOARDING_REQUIRED: { status: 403, message: 'Complete your profile to continue' },
    REGISTRATION_UNAVAILABLE: { status: 403, message: 'New account registration is unavailable' },
    SESSION_LIMIT_REACHED: { status: 409, message: 'Active session limit reached' },
    SESSION_MANAGEMENT_RESTRICTED: { status: 403, message: 'Session management is temporarily restricted' },
    SESSION_NOT_FOUND: { status: 404, message: 'Session not found' },
    SESSION_EXPIRED: { status: 401, message: 'Session expired' },
    SESSION_REVOKED: { status: 401, message: 'Session revoked' },
    REFRESH_CONFLICT: { status: 409, message: 'Refresh credential was recently consumed' },
    REFRESH_TOKEN_INVALID: { status: 401, message: 'Invalid refresh credential' },
    EMAIL_DELIVERY_UNAVAILABLE: { status: 503, message: 'Email delivery is unavailable' },
    AUTHENTICATION_UNAVAILABLE: { status: 503, message: 'Authentication is temporarily unavailable' },
    AUTH_ORIGIN_FORBIDDEN: { status: 403, message: 'Authentication origin is not allowed' },
    AUTH_CLIENT_REQUIRED: { status: 403, message: 'Authentication client header is required' },
    UNSUPPORTED_MEDIA_TYPE: { status: 415, message: 'JSON content type is required' },
    INTERNAL_ERROR: { status: 500, message: 'Internal server error' }
} as const;

export type ErrorCode = keyof typeof errorDetails;

export interface SafeError {
    status: number;
    message: string;
    errorCode: ErrorCode;
    retryAfterSeconds?: number;
}

export interface ApiErrorDTO {
    success: false;
    code: ErrorCode;
    message: string;
}

/** Only catalog entries can supply public status/messages; raw causes are not retained. */
export class ApplicationError extends Error {
    readonly status: number;
    readonly errorCode: ErrorCode;

    readonly retryAfterSeconds?: number;

    constructor(errorCode: ErrorCode, options: { retryAfterSeconds?: number } = {}) {
        const code = Object.hasOwn(errorDetails, errorCode) ? errorCode : 'INTERNAL_ERROR';
        super(errorDetails[code].message);
        this.name = 'ApplicationError';
        this.status = errorDetails[code].status;
        this.errorCode = code;
        const retry = options.retryAfterSeconds;
        if ((this.status === 429 || this.status === 503) && typeof retry === 'number'
            && Number.isSafeInteger(retry) && retry > 0 && retry <= 31 * 86400) {
            this.retryAfterSeconds = retry;
        }
    }
}

function describeError(errorCode: ErrorCode): SafeError {
    return { ...errorDetails[errorCode], errorCode };
}

/** Recognize actual library instances, never arbitrary names, statuses or messages. */
export function normalizeError(error: unknown): SafeError {
    if (error instanceof ApplicationError && Object.hasOwn(errorDetails, error.errorCode)) {
        const safe = describeError(error.errorCode);
        const retry = error.retryAfterSeconds;
        if ((safe.status === 429 || safe.status === 503) && typeof retry === 'number'
            && Number.isSafeInteger(retry) && retry > 0 && retry <= 31 * 86400) {
            safe.retryAfterSeconds = retry;
        }
        return safe;
    }
    if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
        return describeError('VALIDATION_ERROR');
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
