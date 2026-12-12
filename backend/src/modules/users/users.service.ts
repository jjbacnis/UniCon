/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Performs existing account operations without Express objects or new access rules.
 */

import UsersModel = require('./users.model');

type UserDocument = ReturnType<typeof UsersModel.hydrate>;
type UserError = Error & { status?: number };

// Expected fields only; runtime validation and atomic profile updates come later.
interface UpdateProfileInput {
    firstName?: string;
    lastName?: string;
    email?: string;
    password?: string;
}

async function usersList(): Promise<UserDocument[]> {
    return await UsersModel.find({});
}

// Actor IDs remain unknown until the separately reviewed claims-validation step.
async function me(actorId: unknown): Promise<UserDocument> {
    const user = await UsersModel.findById(actorId);
    if (!user || user.status === 'deleted') {
        const err: UserError = new Error('User not found');
        err.status = 404;
        throw err;
    }
    return user;
}

async function updateMe(actorId: unknown, input: UpdateProfileInput): Promise<UserDocument> {
    const allowed: Pick<UpdateProfileInput, 'firstName' | 'lastName' | 'email'> = {};
    (['firstName', 'lastName', 'email'] as const).forEach((field) => {
        if (input[field] !== undefined) allowed[field] = input[field];
    });
    if (input.password) {
        const user = await UsersModel.findById(actorId);
        if (!user) {
            const err: UserError = new Error('User not found');
            err.status = 404;
            throw err;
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
        const err: UserError = new Error('User not found');
        err.status = 404;
        throw err;
    }
    return user;
}

async function softDeleteMe(actorId: unknown): Promise<UserDocument> {
    const user = await UsersModel.findByIdAndUpdate(
        actorId,
        { $set: { status: 'deleted', updated: new Date() } },
        { new: true }
    );
    if (!user) {
        const err: UserError = new Error('User not found');
        err.status = 404;
        throw err;
    }
    return user;
}

export = { usersList, me, updateMe, softDeleteMe };
