/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Creates server-owned request IDs and monotonic timing context before other middleware.
 */

import { randomUUID } from 'node:crypto';
import { hrtime } from 'node:process';
import type { RequestHandler } from 'express';
import type { ErrorCode } from '../shared/errors';

export interface RequestContext {
    requestId: string;
    startedAt: bigint;
    errorCode?: ErrorCode;
}

declare global {
    namespace Express {
        interface Request {
            requestContext?: RequestContext;
        }
    }
}

export const requestContext: RequestHandler = (req, res, next) => {
    // Ignore incoming request-ID headers: only the server creates correlation IDs.
    req.requestContext = { requestId: randomUUID(), startedAt: hrtime.bigint() };
    res.setHeader('X-Request-ID', req.requestContext.requestId);
    next();
};
