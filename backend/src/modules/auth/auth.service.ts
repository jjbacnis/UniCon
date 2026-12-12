/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Performs legacy password registration/sign-in and JWT issuance without HTTP objects.
 */

import User = require('../users/users.model');
import { ApplicationError } from '../../shared/errors';
import jwt = require('jsonwebtoken');
import type { AuthClaims } from '../../app/types/auth';
import type { Environment } from '../../config/environment';

// Expected inputs only; runtime validation is a subsequent P3 iteration.
interface SignInInput {
    email?: string;
    password?: string;
}

interface RegistrationInput extends SignInInput {
    firstName?: string;
    lastName?: string;
}

interface AuthenticationResult {
    token: string;
    user: ReturnType<typeof User.hydrate>;
}

function createAuthService({ JWT_SECRET }: Pick<Environment, 'JWT_SECRET'>) {
    async function signin(input: SignInInput): Promise<AuthenticationResult> {
        const { email, password } = input;
        if (!email || !password) {
            throw new ApplicationError('CREDENTIALS_REQUIRED');
        }

        const user = await User.findOne({ email: email.toLowerCase(), status: 'active' })
            .select('+hashed_password');
        if (!user || !user.authenticate(password)) {
            throw new ApplicationError('INVALID_CREDENTIALS');
        }

        const payload: AuthClaims = { id: user._id.toString(), email: user.email, admin: user.admin };
        const token = jwt.sign(payload, JWT_SECRET, { algorithm: 'HS256', expiresIn: '20m' });
        return { token, user };
    }

    async function register(input: RegistrationInput): Promise<AuthenticationResult> {
        const { firstName, lastName, email, password } = input;
        if (!email || !password) {
            throw new ApplicationError('CREDENTIALS_REQUIRED');
        }

        const user = new User({ firstName, lastName, email, admin: false });
        user.password = password;
        await user.save();
        const payload: AuthClaims = { id: user._id.toString(), email: user.email, admin: user.admin };
        const token = jwt.sign(payload, JWT_SECRET, { algorithm: 'HS256', expiresIn: '20m' });
        return { token, user };
    }

    return { signin, register };
}

export = createAuthService;
