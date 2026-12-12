/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Prevents storage of credential-bearing or personalized responses, including route errors.
 */

import type { RequestHandler } from 'express';

const privateResponse: RequestHandler = (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
};

export = privateResponse;
