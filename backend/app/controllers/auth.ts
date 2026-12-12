/**
 * @file auth.ts (controller)
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Handles authentication. Registers new users and signs in existing
 * users, returning a JWT token that expires in 20 minutes. Its factory returns
 * two middleware functions: validateToken (checks the Bearer token and
 * stores its data on req.auth) and requireAdmin (blocks non-admins).
 */

import User = require('../models/users');
import jwt = require('jsonwebtoken');
import type { Request, Response, NextFunction } from 'express';
import type { AuthClaims } from '../types/auth';
import type { Environment } from '../../config/environment';

// Expected client bodies are type contracts, not runtime request validation.
interface SignInBody {
    email?: string;
    password?: string;
}

interface RegistrationBody extends SignInBody {
    firstName?: string;
    lastName?: string;
}

interface AuthenticationResponse {
    success: true;
    message: string;
    token: string;
    user: ReturnType<typeof User.hydrate>;
}

type AuthenticationError = Error & { status?: number };

// Startup supplies validated settings; each controller instance captures only its secret.
function createAuthController({ JWT_SECRET }: Pick<Environment, 'JWT_SECRET'>) {

    // Sign in a user and return a JWT token
    async function signin(
        req: Request<Request['params'], AuthenticationResponse, SignInBody>,
        res: Response<AuthenticationResponse>,
        next: NextFunction
    ): Promise<void> {
        try {
            const { email, password } = req.body;
            if (!email || !password) {
                const err: AuthenticationError = new Error('Email and password are required');
                err.status = 400;
                throw err;
            }

            // Only active users may sign in.
            const user = await User.findOne({ email: email.toLowerCase(), status: 'active' })
                .select('+hashed_password');
            if (!user || !user.authenticate(password)) {
                const err: AuthenticationError = new Error('Email and/or password do not match');
                err.status = 401;
                throw err;
            }

            const payload: AuthClaims = { id: user._id.toString(), email: user.email, admin: user.admin };
            const token = jwt.sign(payload, JWT_SECRET, { algorithm: 'HS256', expiresIn: '20m' });
            res.json({ success: true, message: 'User authenticated successfully', token, user });
            console.log(`User: ${user.email} signed in successfully`);
        } catch (err) {
            next(err);
        }
    }

    // Register a new user and return a JWT token
    async function register(
        req: Request<Request['params'], AuthenticationResponse, RegistrationBody>,
        res: Response<AuthenticationResponse>,
        next: NextFunction
    ): Promise<void> {
        try {
            const { firstName, lastName, email, password } = req.body;
            if (!email || !password) {
                const err: AuthenticationError = new Error('Email and password are required');
                err.status = 400;
                throw err;
            }
            const user = new User({ firstName, lastName, email, admin: false });
            user.password = password;
            await user.save();
            const payload: AuthClaims = { id: user._id.toString(), email: user.email, admin: user.admin };
            const token = jwt.sign(payload, JWT_SECRET, { algorithm: 'HS256', expiresIn: '20m' });
            res.status(201).json({ success: true, message: 'User registered successfully', token, user });

            console.log(`User: ${user.email} registered successfully`);

        } catch (err) {
            if (typeof err === 'object' && err !== null && 'code' in err && err.code === 11000) {
                Object.assign(err, { status: 409 });
            }
            console.log(err);
            next(err);
        }
    }

    // Middleware to validate JWT token and attach user info to request
    function validateToken(req: Request, res: Response, next: NextFunction): void {
        const authorization = req.headers.authorization;
        if (!authorization || !authorization.startsWith('Bearer ')) {
            const err: AuthenticationError = new Error('Authentication required');
            err.status = 401;
            return next(err);
        }
        try {
            req.auth = jwt.verify(authorization.slice(7), JWT_SECRET, { algorithms: ['HS256'] });
            next();
        } catch (err) {
            if (typeof err === 'object' && err !== null) {
                Object.assign(err, { status: 401, message: 'Invalid or expired token' });
            }
            next(err);
        }
    }

    // Middleware to check if the authenticated user has admin privileges
    function requireAdmin(req: Request, res: Response, next: NextFunction): void {
        if (!req.auth || typeof req.auth === 'string' || !req.auth.admin) {
            const err: AuthenticationError = new Error('Administrator access required');
            err.status = 403;
            return next(err);
        }
        next();
    }

    return { signin, register, validateToken, requireAdmin };
}

export = createAuthController;

