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
        let decoded: unknown;
        try {
            decoded = jwt.verify(authorization.slice(7), JWT_SECRET, { algorithms: ['HS256'] });
        } catch {
            return next(new ApplicationError('INVALID_TOKEN'));
        }
        const parsed = authClaimsSchema.safeParse(decoded);
        if (!parsed.success) return next(new ApplicationError('INVALID_TOKEN'));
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
