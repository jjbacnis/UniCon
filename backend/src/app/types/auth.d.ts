/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Distinguishes issued JWT claims from the unvalidated legacy request context.
 */

export interface AuthClaims {
    id: string;
    email: string;
    admin: boolean;
}

// Signature verification alone does not establish the application claims' shape.
export type AuthContext = string | {
    id?: unknown;
    email?: unknown;
    admin?: unknown;
    [claim: string]: unknown;
};

declare global {
    namespace Express {
        interface Request {
            auth?: AuthContext;
        }
    }
}
