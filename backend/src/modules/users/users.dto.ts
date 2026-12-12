/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Maps account documents to explicit self and administrator response allowlists.
 */

import type User = require('./users.model');

type UserSource = Pick<ReturnType<typeof User.hydrate>, '_id' | 'email' | 'firstName' | 'lastName' | 'admin' | 'status'>;

export interface SelfUserDTO {
    id: string;
    email: string;
    firstName?: string;
    lastName?: string;
    fullName: string;
}

export interface AdminUserDTO extends SelfUserDTO {
    status: UserSource['status'];
    admin: boolean;
}

export function toSelfUserDTO(user: Pick<UserSource, '_id' | 'email' | 'firstName' | 'lastName'>): SelfUserDTO {
    const dto: SelfUserDTO = {
        id: user._id.toString(),
        email: user.email,
        fullName: [user.firstName, user.lastName].filter(Boolean).join(' ')
    };
    if (user.firstName !== undefined) dto.firstName = user.firstName;
    if (user.lastName !== undefined) dto.lastName = user.lastName;
    return dto;
}

export function toAdminUserDTO(user: UserSource): AdminUserDTO {
    return { ...toSelfUserDTO(user), status: user.status, admin: user.admin };
}
