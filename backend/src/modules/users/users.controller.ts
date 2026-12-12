/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Translates existing account requests/results and narrows legacy auth context.
 */

import { asRequestError } from '../../shared/errors';
import type { Request, Response, NextFunction } from 'express';
import type usersService = require('./users.service');
import type {} from '../../app/types/auth';
import { readValidatedRequest } from '../../middleware/validate-request';
import type { ValidatedLocals } from '../../middleware/validate-request';
import type { UpdateProfileRequest } from './users.validation';

type UsersService = typeof usersService;
type UserDocument = Awaited<ReturnType<UsersService['me']>>;

interface UserResponse {
    success: true;
    message?: string;
    data: UserDocument;
}

interface UsersListResponse {
    success: true;
    message: string;
    data: UserDocument[];
}

// Preserve legacy handling; signature verification does not validate application claims.
function currentUserId(req: Request): unknown {
    const context = req.auth;
    if (typeof context === 'string') return undefined;
    if (context === undefined) {
        throw new TypeError("Cannot read properties of undefined (reading 'id')");
    }
    return context.id;
}

function createUsersController(service: UsersService) {
    async function usersList(req: Request, res: Response<UsersListResponse>, next: NextFunction): Promise<void> {
        try {
            const list = await service.usersList();
            res.json({ success: true, message: 'Users List Retrieved Successfully', data: list });
        } catch (err) {
            next(asRequestError(err));
        }
    }

    async function me(req: Request, res: Response<UserResponse>, next: NextFunction): Promise<void> {
        try {
            const user = await service.me(currentUserId(req));
            res.json({ success: true, data: user });
        } catch (err) {
            next(asRequestError(err));
        }
    }

    async function updateMe(
        req: Request<Request['params'], UserResponse, unknown>,
        res: Response<UserResponse, ValidatedLocals<UpdateProfileRequest>>,
        next: NextFunction
    ): Promise<void> {
        try {
            const { body } = readValidatedRequest(res.locals);
            const user = await service.updateMe(currentUserId(req), body);
            res.json({ success: true, message: 'User updated successfully', data: user });
        } catch (err) {
            next(asRequestError(err));
        }
    }

    async function softDeleteMe(req: Request, res: Response<UserResponse>, next: NextFunction): Promise<void> {
        try {
            const user = await service.softDeleteMe(currentUserId(req));
            res.json({ success: true, message: 'User deleted successfully', data: user });
        } catch (err) {
            next(asRequestError(err));
        }
    }

    return { usersList, me, updateMe, softDeleteMe };
}

export = createUsersController;
