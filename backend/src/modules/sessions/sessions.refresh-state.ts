/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Prepares unsigned generation-zero bodies and commitments; this module never emits a MAC.
 */
import { randomBytes, createHash } from 'node:crypto';
import type { AuthenticationSettings } from '../../config/authentication';
import { ApplicationError } from '../../shared/errors';
export type RefreshKeys = AuthenticationSettings['refreshKeys'];
export function deploymentAudience(
  environment: 'development' | 'test' | 'production',
  audience: string,
): string {
  if (
    !['development', 'test', 'production'].includes(environment) ||
    !/^[\x21-\x7e]{1,128}$/.test(audience)
  )
    throw new ApplicationError('INTERNAL_ERROR');
  return `${environment}:${audience}`;
}
export function canonicalInitialBody(body: string): string {
  const fields = body.split('.');
  if (
    Buffer.byteLength(body, 'utf8') + 44 > 256 ||
    fields.length !== 6 ||
    fields[0] !== 'r1' ||
    !/^[a-z0-9_-]{1,16}$/.test(fields[1]) ||
    !/^[a-f0-9]{24}$/.test(fields[2]) ||
    fields[3] !== '1' ||
    fields[4] !== '0' ||
    !/^[A-Za-z0-9_-]{43}$/.test(fields[5]) ||
    Buffer.from(fields[5], 'base64url').length !== 32 ||
    Buffer.from(fields[5], 'base64url').toString('base64url') !== fields[5]
  )
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  return body;
}
function assertAudience(audience: string): void {
  if (!/^(development|test|production):[\x21-\x7e]{1,128}$/.test(audience))
    throw new ApplicationError('INTERNAL_ERROR');
}
export function refreshMacInput(body: string, audience: string): string {
  assertAudience(audience);
  return `UniCon/refresh/r1\0${audience}\0${canonicalInitialBody(body)}`;
}
export function prepareInitialRefresh(sessionId: string, keys: RefreshKeys, audience: string) {
  assertAudience(audience);
  const key = keys.keys.find((entry) => entry.id === keys.activeKeyId);
  if (!key || key.lastSignedAt !== undefined || Buffer.byteLength(key.secret, 'utf8') < 32)
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const body = canonicalInitialBody(
    `r1.${key.id}.${sessionId}.1.0.${randomBytes(32).toString('base64url')}`,
  );
  const digest = createHash('sha256')
    .update(`UniCon/refresh-commitment/r1\0${audience}\0${body}`)
    .digest();
  return { body, digest, keyId: key.id };
}
