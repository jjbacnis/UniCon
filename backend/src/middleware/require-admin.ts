/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Retains the legacy admin-claim gate pending separate authorization hardening.
 */

import type { Request, Response, NextFunction } from 'express';
import { ApplicationError } from '../shared/errors';
import type {} from '../app/types/auth';

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
    if (!req.auth || typeof req.auth === 'string' || !req.auth.admin) {
        return next(new ApplicationError('ADMIN_REQUIRED'));
    }
    next();
}

export = requireAdmin;
