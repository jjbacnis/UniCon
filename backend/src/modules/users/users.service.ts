/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Loads narrow account facts and performs actor-scoped account operations without HTTP objects.
 */

import UsersModel = require('./users.model');
import { ApplicationError } from '../../shared/errors';
import type { UpdateProfileInput } from './users.validation';
import type { AccountFacts } from '../../shared/authorization';

type UserDocument = ReturnType<typeof UsersModel.hydrate>;

/** Lean inclusive projection avoids hydration defaults/casting and excludes unrelated profile data. */
async function getAccountFacts(accountId: string): Promise<AccountFacts | null> {
    const account = await UsersModel.findById(accountId, { _id: 1, email: 1, status: 1, admin: 1 }).lean();
    if (account === null) return null;
    return { id: account._id.toString(), email: account.email, status: account.status, admin: account.admin };
}

async function usersList(): Promise<UserDocument[]> {
    return await UsersModel.find({});
}

async function me(actorId: string): Promise<UserDocument> {
    const user = await UsersModel.findById(actorId);
    if (!user || user.status === 'deleted') {
        throw new ApplicationError('USER_NOT_FOUND');
    }
    return user;
}

async function updateMe(actorId: string, input: UpdateProfileInput): Promise<UserDocument> {
    const allowed: Pick<UpdateProfileInput, 'firstName' | 'lastName' | 'email'> = {};
    (['firstName', 'lastName', 'email'] as const).forEach((field) => {
        if (input[field] !== undefined) allowed[field] = input[field];
    });
    if (input.password) {
        const user = await UsersModel.findById(actorId);
        if (!user) {
            throw new ApplicationError('USER_NOT_FOUND');
        }
        user.password = input.password;
        await user.save();
    }
    const user = await UsersModel.findByIdAndUpdate(
        actorId,
        { $set: allowed },
        { new: true, runValidators: true }
    );
    if (!user) {
        throw new ApplicationError('USER_NOT_FOUND');
    }
    return user;
}

async function softDeleteMe(actorId: string): Promise<UserDocument> {
    const user = await UsersModel.findByIdAndUpdate(
        actorId,
        { $set: { status: 'deleted', updated: new Date() } },
        { new: true }
    );
    if (!user) {
        throw new ApplicationError('USER_NOT_FOUND');
    }
    return user;
}

export = { getAccountFacts, usersList, me, updateMe, softDeleteMe };
