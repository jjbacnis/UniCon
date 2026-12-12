/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Retains the legacy admin-claim gate pending separate authorization hardening.
 */

import type { Request, Response, NextFunction } from 'express';
import type {} from '../app/types/auth';

type AuthorizationError = Error & { status?: number };

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
    if (!req.auth || typeof req.auth === 'string' || !req.auth.admin) {
        const err: AuthorizationError = new Error('Administrator access required');
        err.status = 403;
        return next(err);
    }
    next();
}

export = requireAdmin;
