/**
 * @file users.ts (controller)
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Handles user management. Lists all users (admin only, enforced in the
 * router), and lets the logged-in user view, update or soft delete their
 * own account. Soft delete sets status to 'deleted' instead of removing
 * the record.
 */

import UsersModel = require('../models/users');
import type { Request, Response, NextFunction } from 'express';
import type {} from '../types/auth';

type UserDocument = ReturnType<typeof UsersModel.hydrate>;
type UserError = Error & { status?: number };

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

// Expected inputs only; runtime request validation remains a separate phase.
interface UpdateProfileBody {
    firstName?: string;
    lastName?: string;
    email?: string;
    password?: string;
}

// Preserve legacy ID handling without pretending signature verification validates claims.
function currentUserId(req: Request): unknown {
    const context = req.auth;
    if (typeof context === 'string') return undefined;
    if (context === undefined) {
        throw new TypeError("Cannot read properties of undefined (reading 'id')");
    }
    return context.id;
}

// List all users
async function usersList(req: Request, res: Response<UsersListResponse>, next: NextFunction): Promise<void> {
    try {
        let list = await UsersModel.find({});

        res.json(
            {
                success: true,
                message: "Users List Retrieved Successfully",
                data: list
            }
        );
    } catch (err) {
        console.log(err);
        next(err);
    }
}

// Get the authenticated user's information
async function me(req: Request, res: Response<UserResponse>, next: NextFunction): Promise<void> {
    try {
        const user = await UsersModel.findById(currentUserId(req));
        if (!user || user.status === 'deleted') {
            const err: UserError = new Error('User not found');
            err.status = 404;
            throw err;
        }
        res.json({ success: true, data: user });
    } catch (err) {
        next(err);
    }
}

// Update the authenticated user's information
async function updateMe(
    req: Request<Request['params'], UserResponse, UpdateProfileBody>,
    res: Response<UserResponse>,
    next: NextFunction
): Promise<void> {
    try {
        const allowed: Pick<UpdateProfileBody, 'firstName' | 'lastName' | 'email'> = {};
        (['firstName', 'lastName', 'email'] as const).forEach((field) => {
            if (req.body[field] !== undefined) allowed[field] = req.body[field];
        });
        if (req.body.password) {
            const user = await UsersModel.findById(currentUserId(req));
            if (!user) {
                const err: UserError = new Error('User not found');
                err.status = 404;
                throw err;
            }
            user.password = req.body.password;
            await user.save();
        }
        const user = await UsersModel.findByIdAndUpdate(
            currentUserId(req),
            { $set: allowed },
            { new: true, runValidators: true }
        );
        if (!user) {
            const err: UserError = new Error('User not found');
            err.status = 404;
            throw err;
        }
        res.json({ success: true, message: 'User updated successfully', data: user });
    } catch (err) {
        next(err);
    }
}

// Soft delete the authenticated user's account
async function softDeleteMe(req: Request, res: Response<UserResponse>, next: NextFunction): Promise<void> {
    try {
        const user = await UsersModel.findByIdAndUpdate(
            currentUserId(req),
            { $set: { status: 'deleted', updated: new Date() } },
            { new: true }
        );
        if (!user) {
            const err: UserError = new Error('User not found');
            err.status = 404;
            throw err;
        }
        res.json({ success: true, message: 'User deleted successfully', data: user });
    } catch (err) {
        next(err);
    }
}

export = { usersList, me, updateMe, softDeleteMe };
