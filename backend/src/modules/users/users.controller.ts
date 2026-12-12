/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Translates account requests/results using the current authenticated actor.
 */

import { asRequestError } from '../../shared/errors';
import type { Request, Response, NextFunction } from 'express';
import type usersService = require('./users.service');
import type {} from '../../app/types/auth';
import { readValidatedRequest } from '../../middleware/validate-request';
import type { ValidatedLocals } from '../../middleware/validate-request';
import type { UpdateProfileRequest } from './users.validation';
import { readCurrentActor } from '../../shared/authorization';
import { toAdminUserDTO, toSelfUserDTO } from './users.dto';
import type { AdminUserDTO, SelfUserDTO } from './users.dto';

type UsersService = typeof usersService;

interface UserResponse {
    success: true;
    message?: string;
    data: SelfUserDTO;
}

interface UsersListResponse {
    success: true;
    message: string;
    data: AdminUserDTO[];
}

function createUsersController(service: UsersService) {
    async function usersList(req: Request, res: Response<UsersListResponse>, next: NextFunction): Promise<void> {
        try {
            readCurrentActor(req.actor);
            const list = await service.usersList();
            res.json({ success: true, message: 'Users List Retrieved Successfully', data: list.map(toAdminUserDTO) });
        } catch (err) {
            next(asRequestError(err));
        }
    }

    async function me(req: Request, res: Response<UserResponse>, next: NextFunction): Promise<void> {
        try {
            const user = await service.me(readCurrentActor(req.actor).id);
            res.json({ success: true, data: toSelfUserDTO(user) });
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
            const user = await service.updateMe(readCurrentActor(req.actor).id, body);
            res.json({ success: true, message: 'User updated successfully', data: toSelfUserDTO(user) });
        } catch (err) {
            next(asRequestError(err));
        }
    }

    async function softDeleteMe(req: Request, res: Response<UserResponse>, next: NextFunction): Promise<void> {
        try {
            const user = await service.softDeleteMe(readCurrentActor(req.actor).id);
            res.json({ success: true, message: 'User deleted successfully', data: toSelfUserDTO(user) });
        } catch (err) {
            next(asRequestError(err));
        }
    }

    return { usersList, me, updateMe, softDeleteMe };
}

export = createUsersController;
