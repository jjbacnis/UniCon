/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies legacy Bearer JWTs and attaches decoded, unvalidated claim context.
 */

import jwt = require('jsonwebtoken');
import type { Request, Response, NextFunction } from 'express';
import type {} from '../app/types/auth';
import type { Environment } from '../config/environment';

type AuthenticationError = Error & { status?: number };

function createAuthenticate({ JWT_SECRET }: Pick<Environment, 'JWT_SECRET'>) {
    return function validateToken(req: Request, res: Response, next: NextFunction): void {
        const authorization = req.headers.authorization;
        if (!authorization || !authorization.startsWith('Bearer ')) {
            const err: AuthenticationError = new Error('Authentication required');
            err.status = 401;
            return next(err);
        }
        try {
            req.auth = jwt.verify(authorization.slice(7), JWT_SECRET, { algorithms: ['HS256'] });
            next();
        } catch (err) {
            if (typeof err === 'object' && err !== null) {
                Object.assign(err, { status: 401, message: 'Invalid or expired token' });
            }
            next(err);
        }
    };
}

export = createAuthenticate;
