/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines exact-origin CORS and the reusable, separately mounted browser-auth boundary.
 */

import cors = require('cors');
import type { Request, RequestHandler } from 'express';
import type { AuthenticationSettings } from '../config/authentication';
import { ApplicationError } from '../shared/errors';

export type BrowserSettings = AuthenticationSettings['browser'];
const allowedMethods = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const allowedHeaders = ['Content-Type', 'Authorization', 'X-UniCon-Client', 'X-UniCon-Context'];

// Node normally joins duplicate fields. Check raw headers too, so identical duplicates fail closed.
function singleHeader(req: Request, name: string): string | undefined {
  let count = 0;
  for (let index = 0; index < req.rawHeaders.length; index += 2) {
    if (req.rawHeaders[index]?.toLowerCase() === name) count += 1;
  }
  const value = req.headers[name];
  return count <= 1 && typeof value === 'string' ? value : undefined;
}

function originIsTrusted(req: Request, origins: ReadonlySet<string>): boolean {
  const origin = singleHeader(req, 'origin');
  // Configuration contains canonical serialized origins; literal comparison also rejects null,
  // lists, whitespace, paths and noncanonical spellings without reflecting untrusted input.
  return origin !== undefined && origins.has(origin);
}

/** Cookie-clearing permission only; never an authorization gate for Bearer commands. */
export function isBrowserAuthenticationContext(req: Request, settings: BrowserSettings): boolean {
  return (
    originIsTrusted(req, new Set(settings.origins)) &&
    singleHeader(req, 'x-unicon-client') === 'web'
  );
}

export function createBrowserCors(settings: BrowserSettings): RequestHandler {
  const origins = new Set(settings.origins);
  const headers = new Set(allowedHeaders.map((header) => header.toLowerCase()));
  const middleware = cors({
    origin: [...origins],
    credentials: true,
    methods: allowedMethods,
    allowedHeaders,
    exposedHeaders: ['Retry-After', 'X-Request-ID'],
    optionsSuccessStatus: 204,
  });
  return (req, res, next) => {
    res.vary('Origin');
    if (req.method === 'OPTIONS' && req.headers['access-control-request-method'] !== undefined) {
      if (!originIsTrusted(req, origins))
        return next(new ApplicationError('AUTH_ORIGIN_FORBIDDEN'));
      const method = singleHeader(req, 'access-control-request-method');
      const requestedHeaders = singleHeader(req, 'access-control-request-headers');
      if (
        !method ||
        !allowedMethods.includes(method) ||
        (req.headers['access-control-request-headers'] !== undefined &&
          (requestedHeaders === undefined ||
            requestedHeaders
              .split(',')
              .some((header) => !headers.has(header.trim().toLowerCase()))))
      )
        return next(new ApplicationError('VALIDATION_ERROR'));
      return middleware(req, res, next);
    }
    // CORS is browser response policy, not authorization for ordinary Bearer endpoints.
    // Do not let cors's string/array matcher accept a duplicated raw Origin header.
    if (!originIsTrusted(req, origins)) return next();
    return middleware(req, res, next);
  };
}

/** Mount before parsing bodies on future OTP/cookie operations, never as Bearer authorization. */
export function createBrowserAuthenticationGuard(
  settings: BrowserSettings,
  bodyRequired: boolean,
): RequestHandler {
  const origins = new Set(settings.origins);
  return (req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    if (!originIsTrusted(req, origins)) return next(new ApplicationError('AUTH_ORIGIN_FORBIDDEN'));
    if (singleHeader(req, 'x-unicon-client') !== 'web') {
      return next(new ApplicationError('AUTH_CLIENT_REQUIRED'));
    }
    if (
      bodyRequired &&
      singleHeader(req, 'content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
    ) {
      return next(new ApplicationError('UNSUPPORTED_MEDIA_TYPE'));
    }
    next();
  };
}
