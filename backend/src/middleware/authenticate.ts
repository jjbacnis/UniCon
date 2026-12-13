/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies JWT claims and resolves current account facts once per protected request.
 */

import jwt = require('jsonwebtoken');
import { ApplicationError, asRequestError } from '../shared/errors';
import type { Request, Response, NextFunction } from 'express';
import type {} from '../app/types/auth';
import type { Environment } from '../config/environment';
import type usersService = require('../modules/users/users.service');
import { authClaimsSchema } from '../modules/auth/auth-claims.validation';
import { requireActiveAccount } from '../shared/authorization';

function createAuthenticate(
    { JWT_SECRET }: Pick<Environment, 'JWT_SECRET'>,
    loadAccount: typeof usersService.getAccountFacts
) {
    return async function validateToken(req: Request, res: Response, next: NextFunction): Promise<void> {
        delete req.auth;
        delete req.actor;
        const authorization = req.headers.authorization;
        if (!authorization || !authorization.startsWith('Bearer ')) {
            return next(new ApplicationError('AUTHENTICATION_REQUIRED'));
        }
        const token = authorization.slice(7);
        // Decode is only a bounded syntax check; it never supplies authenticated request context.
        try {
            if (token.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
                || jwt.decode(token, { complete: true }) === null) {
                return next(new ApplicationError('ACCESS_TOKEN_MALFORMED'));
            }
        } catch { return next(new ApplicationError('ACCESS_TOKEN_MALFORMED')); }
        let decoded: unknown;
        let expired = false;
        try {
            decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
        } catch (error) {
            if (!(error instanceof jwt.TokenExpiredError)) {
                return next(new ApplicationError('ACCESS_TOKEN_INVALID'));
            }
            // Expired classification requires the genuine signature/algorithm and valid claims.
            try {
                decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'], ignoreExpiration: true });
                expired = true;
            } catch { return next(new ApplicationError('ACCESS_TOKEN_INVALID')); }
        }
        const parsed = authClaimsSchema.safeParse(decoded);
        if (!parsed.success) return next(new ApplicationError('ACCESS_TOKEN_MALFORMED'));
        if (expired) return next(new ApplicationError('ACCESS_TOKEN_EXPIRED'));
        req.auth = parsed.data;
        try {
            req.actor = requireActiveAccount(await loadAccount(parsed.data.id));
        } catch (error) {
            return next(asRequestError(error));
        }
        next();
    };
}

export = createAuthenticate;
