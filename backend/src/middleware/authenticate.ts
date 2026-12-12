/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies legacy Bearer JWTs and attaches decoded, unvalidated claim context.
 */

import jwt = require('jsonwebtoken');
import { ApplicationError } from '../shared/errors';
import type { Request, Response, NextFunction } from 'express';
import type {} from '../app/types/auth';
import type { Environment } from '../config/environment';

function createAuthenticate({ JWT_SECRET }: Pick<Environment, 'JWT_SECRET'>) {
    return function validateToken(req: Request, res: Response, next: NextFunction): void {
        const authorization = req.headers.authorization;
        if (!authorization || !authorization.startsWith('Bearer ')) {
            return next(new ApplicationError('AUTHENTICATION_REQUIRED'));
        }
        try {
            req.auth = jwt.verify(authorization.slice(7), JWT_SECRET, { algorithms: ['HS256'] });
            next();
        } catch {
            next(new ApplicationError('INVALID_TOKEN'));
        }
    };
}

export = createAuthenticate;
