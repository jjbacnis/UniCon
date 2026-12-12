/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Applies the administrator policy to the current account rather than token claims.
 */

import type { Request, Response, NextFunction } from 'express';
import { asRequestError } from '../shared/errors';
import { readCurrentActor, requireAdministrator } from '../shared/authorization';
import type {} from '../app/types/auth';

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
    try {
        requireAdministrator(readCurrentActor(req.actor));
    } catch (error) {
        return next(asRequestError(error));
    }
    next();
}

export = requireAdmin;
