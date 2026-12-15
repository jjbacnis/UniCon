/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Reads one strict Bearer field for unmounted Session HTTP operations without browser or cookie authority.
 */
import type { Request } from 'express';
import { ApplicationError } from '../../shared/errors';
export function readSessionBearer(req: Request): string {
  const value = req.headers.authorization;
  if (!value) throw new ApplicationError('AUTHENTICATION_REQUIRED');
  const count = req.rawHeaders.filter(
    (header, index) => index % 2 === 0 && header.toLowerCase() === 'authorization',
  ).length;
  if (count > 1 || !/^Bearer [^\s]+$/.test(value))
    throw new ApplicationError('ACCESS_TOKEN_MALFORMED');
  return value.slice(7);
}
