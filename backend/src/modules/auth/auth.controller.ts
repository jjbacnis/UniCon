/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Translates legacy authentication requests/results into the existing HTTP responses.
 */

import type { Request, Response, NextFunction } from 'express';
import type createAuthService = require('./auth.service');

type AuthService = ReturnType<typeof createAuthService>;
type AuthenticationResult = Awaited<ReturnType<AuthService['signin']>>;
type AuthenticationResponse = AuthenticationResult & { success: true; message: string };

function createAuthController(service: AuthService) {
    async function signin(
        req: Request<Request['params'], AuthenticationResponse, Parameters<AuthService['signin']>[0]>,
        res: Response<AuthenticationResponse>,
        next: NextFunction
    ): Promise<void> {
        try {
            const { token, user } = await service.signin(req.body);
            res.json({ success: true, message: 'User authenticated successfully', token, user });
            console.log(`User: ${user.email} signed in successfully`);
        } catch (err) {
            next(err);
        }
    }

    async function register(
        req: Request<Request['params'], AuthenticationResponse, Parameters<AuthService['register']>[0]>,
        res: Response<AuthenticationResponse>,
        next: NextFunction
    ): Promise<void> {
        try {
            const { token, user } = await service.register(req.body);
            res.status(201).json({ success: true, message: 'User registered successfully', token, user });
            console.log(`User: ${user.email} registered successfully`);
        } catch (err) {
            // Preserve legacy HTTP metadata/logging until the centralized-error iteration.
            if (typeof err === 'object' && err !== null && 'code' in err && err.code === 11000) {
                Object.assign(err, { status: 409 });
            }
            console.log(err);
            next(err);
        }
    }

    return { signin, register };
}

export = createAuthController;
