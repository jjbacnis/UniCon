/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Separates issued/verified token claims from the current database-backed actor.
 */

import type { VerifiedAuthClaims } from '../../modules/auth/auth-claims.validation';
import type { CurrentActor } from '../../shared/authorization';

export interface AuthClaims {
    id: string;
    email: string;
    admin: boolean;
}

declare global {
    namespace Express {
        interface Request {
            auth?: VerifiedAuthClaims;
            actor?: CurrentActor;
        }
    }
}
