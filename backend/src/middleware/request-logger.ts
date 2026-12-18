/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Emits one allowlisted JSON log per completed or aborted request without raw URLs/data.
 */

import { hrtime } from 'node:process';
import type { RequestHandler } from 'express';
import { ApplicationError } from '../shared/errors';
import type {} from './request-context';

const httpMethods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'CONNECT', 'TRACE']);

export const requestLogger: RequestHandler = (req, res, next) => {
    const context = req.requestContext;
    if (!context) return next(new ApplicationError('INTERNAL_ERROR'));
    const activeContext = context;
    let logged = false;

    function record(outcome: 'completed' | 'aborted'): void {
        if (logged) return;
        logged = true;
        res.removeListener('finish', onFinish);
        res.removeListener('close', onClose);
        req.removeListener('aborted', onAborted);
        const errorCode = activeContext.errorCode ?? (outcome === 'aborted' ? 'REQUEST_ABORTED' : undefined);
        console.info(JSON.stringify({
            event: 'http_request',
            requestId: activeContext.requestId,
            method: httpMethods.has(req.method) ? req.method : 'OTHER',
            statusCode: outcome === 'completed' || res.headersSent ? res.statusCode : null,
            outcome,
            durationMs: Math.round(Number(hrtime.bigint() - activeContext.startedAt) / 1000) / 1000,
            ...(errorCode ? { errorCode } : {})
        }));
    }

    function onFinish(): void { record('completed'); }
    function onClose(): void { record(res.writableFinished ? 'completed' : 'aborted'); }
    function onAborted(): void { record('aborted'); }

    res.once('finish', onFinish);
    res.once('close', onClose);
    req.once('aborted', onAborted);
    next();
};
