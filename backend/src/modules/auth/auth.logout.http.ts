/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Builds unmounted logout HTTP handling with strict absent-body and bounded duplicate-safe cookie reading.
 */
import express = require('express');
import type { Request, RequestHandler } from 'express';
import type { AuthenticationSettings } from '../../config/authentication';
import { ApplicationError, asRequestError } from '../../shared/errors';
import { createBrowserAuthenticationGuard } from '../../middleware/browser-security';
import { readValidatedRequest, validateRequest } from '../../middleware/validate-request';
import { cookieAuthenticationRequestSchema } from './otp-auth.validation';
import { requestRefreshCookie } from './auth.cookies';
import type { createLogoutService } from './auth.logout.service';

export function readLogoutCredential(
  req: Pick<Request, 'headers' | 'rawHeaders'>,
  name: string,
): string | undefined {
  const values: string[] = [];
  for (let index = 0; index < req.rawHeaders.length; index += 2)
    if (req.rawHeaders[index]?.toLowerCase() === 'cookie') values.push(req.rawHeaders[index + 1]);
  if (!values.length && typeof req.headers.cookie === 'string') values.push(req.headers.cookie);
  if (values.reduce((total, value) => total + Buffer.byteLength(value, 'utf8'), 0) > 16384)
    return undefined;
  let matches = 0,
    credential: string | undefined;
  for (const header of values)
    for (const field of header.split(';')) {
      const separator = field.indexOf('='),
        key = (separator < 0 ? field : field.slice(0, separator)).trim();
      if (key !== name) continue;
      matches++;
      credential = separator < 0 ? undefined : field.slice(separator + 1).trim();
    }
  return matches === 1 && credential && credential.length <= 256 ? credential : undefined;
}

// Check the actual stream too: parsers skip unsupported Content-Type and leave req.body undefined.
export const requireAbsentBody: RequestHandler = (req, _res, next) => {
  const lengths = req.rawHeaders.filter(
    (_value, index) => index % 2 === 0 && req.rawHeaders[index].toLowerCase() === 'content-length',
  ).length;
  if (
    req.body !== undefined ||
    lengths > 1 ||
    req.headers['transfer-encoding'] !== undefined ||
    (req.headers['content-length'] !== undefined && req.headers['content-length'] !== '0')
  ) {
    next(new ApplicationError('VALIDATION_ERROR'));
    return;
  }
  if (req.readableEnded) return next();
  if (req.destroyed) return next(new ApplicationError('REQUEST_ABORTED'));
  const cleanup = () => {
    req.off('data', onData);
    req.off('end', onEnd);
    req.off('aborted', onAbort);
    req.off('error', onAbort);
  };
  const onData = () => {
    cleanup();
    req.resume();
    next(new ApplicationError('VALIDATION_ERROR'));
  };
  const onEnd = () => {
    cleanup();
    next();
  };
  const onAbort = () => {
    cleanup();
    next(new ApplicationError('REQUEST_ABORTED'));
  };
  req.once('data', onData);
  req.once('end', onEnd);
  req.once('aborted', onAbort);
  req.once('error', onAbort);
  req.resume();
};

export function createLogoutRouter(options: {
  service: Pick<ReturnType<typeof createLogoutService>, 'logout'>;
  environment: 'development' | 'test' | 'production';
  browser: AuthenticationSettings['browser'];
}) {
  const router = express.Router();

  router.post(
    '/logout',
    createBrowserAuthenticationGuard(options.browser, false),
    requireAbsentBody,
    validateRequest(cookieAuthenticationRequestSchema),
    async (req, res, next) => {
      try {
        const cookie = requestRefreshCookie(
          {
            NODE_ENV: options.environment,
            apiOrigin: options.browser.apiOrigin,
          },
          req,
        );
        readValidatedRequest(res.locals);
        await options.service.logout(readLogoutCredential(req, cookie.name));
        cookie.clear(res);
        res.status(204).end();
      } catch (error: unknown) {
        next(asRequestError(error));
      }
    },
  );
  return router;
}
