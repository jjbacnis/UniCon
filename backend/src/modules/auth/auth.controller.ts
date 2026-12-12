/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Translates legacy authentication requests/results into the existing HTTP responses.
 */

import { asRequestError } from '../../shared/errors';
import type { Request, Response, NextFunction } from 'express';
import type createAuthService = require('./auth.service');
import { readValidatedRequest } from '../../middleware/validate-request';
import type { ValidatedLocals } from '../../middleware/validate-request';
import type { SignInRequest, RegistrationRequest } from './auth.validation';
import { toSelfUserDTO } from '../users/users.dto';
import type { SelfUserDTO } from '../users/users.dto';

type AuthService = ReturnType<typeof createAuthService>;
type AuthenticationResponse = { success: true; message: string; token: string; user: SelfUserDTO };

function createAuthController(service: AuthService) {
    async function signin(
        req: Request<Request['params'], AuthenticationResponse, unknown>,
        res: Response<AuthenticationResponse, ValidatedLocals<SignInRequest>>,
        next: NextFunction
    ): Promise<void> {
        try {
            const { body } = readValidatedRequest(res.locals);
            const { token, user } = await service.signin(body);
            res.json({ success: true, message: 'User authenticated successfully', token, user: toSelfUserDTO(user) });
        } catch (err) {
            next(asRequestError(err));
        }
    }

    async function register(
        req: Request<Request['params'], AuthenticationResponse, unknown>,
        res: Response<AuthenticationResponse, ValidatedLocals<RegistrationRequest>>,
        next: NextFunction
    ): Promise<void> {
        try {
            const { body } = readValidatedRequest(res.locals);
            const { token, user } = await service.register(body);
            res.status(201).json({ success: true, message: 'User registered successfully', token, user: toSelfUserDTO(user) });
        } catch (err) {
            next(asRequestError(err));
        }
    }

    return { signin, register };
}

export = createAuthController;
