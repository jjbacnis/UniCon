/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Applies current-account and role policies to narrow facts, independent of HTTP and JWTs.
 */

import { ApplicationError } from './errors';

export interface AccountFacts {
    id: string;
    email: string;
    status: unknown;
    admin: unknown;
}

export interface CurrentActor {
    id: string;
    email: string;
    status: 'active';
    admin: boolean;
}

export function requireActiveAccount(account: AccountFacts | null): CurrentActor {
    if (account === null || account.status === 'deleted') {
        throw new ApplicationError('ACCOUNT_UNAVAILABLE');
    }
    if (account.status !== 'active' || typeof account.admin !== 'boolean') {
        throw new ApplicationError('ACCOUNT_INACTIVE');
    }
    return { id: account.id, email: account.email, status: 'active', admin: account.admin };
}

export function hasAdminRole(actor: Pick<CurrentActor, 'admin'>): boolean {
    return actor.admin === true;
}

export function requireAdministrator(actor: Pick<CurrentActor, 'admin'>): void {
    if (!hasAdminRole(actor)) throw new ApplicationError('ADMIN_REQUIRED');
}

/** Absent middleware context is a wiring error, never permission to trust token claims. */
export function readCurrentActor(actor: CurrentActor | undefined): CurrentActor {
    if (actor === undefined) throw new ApplicationError('INTERNAL_ERROR');
    return actor;
}

/** Administrative roles never grant permission to edit another owner's Event. */
export function canUpdateEvent(actor: Pick<CurrentActor, 'id'>, ownerId: string | undefined): boolean {
    return typeof ownerId === 'string' && /^[0-9a-fA-F]{24}$/.test(ownerId) && ownerId === actor.id;
}
