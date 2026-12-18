/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Implements canonical authenticated refresh bodies, bounded key verification and unsigned candidates only.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AuthenticationSettings } from '../../config/authentication';
import { ApplicationError } from '../../shared/errors';
export type RefreshKeys = AuthenticationSettings['refreshKeys'];
const invalid = () => new ApplicationError('REFRESH_TOKEN_INVALID');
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
function assertAudience(audience: string) {
  if (!/^(development|test|production):[\x21-\x7e]{1,128}$/.test(audience))
    throw new ApplicationError('INTERNAL_ERROR');
}
export function decodeRefreshBytes(value: string): Buffer {
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) throw invalid();
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== 32 || bytes.toString('base64url') !== value) throw invalid();
  return bytes;
}
export function parseRefreshBody(body: string) {
  const fields = body.split('.');
  if (
    Buffer.byteLength(body, 'utf8') + 44 > 256 ||
    fields.length !== 6 ||
    fields[0] !== 'r1' ||
    !/^[a-z0-9_-]{1,16}$/.test(fields[1]) ||
    !/^[a-f0-9]{24}$/.test(fields[2]) ||
    !/^[1-9]\d{0,9}$/.test(fields[3]) ||
    !/^(0|[1-9]\d{0,9})$/.test(fields[4])
  )
    throw invalid();
  const epoch = Number(fields[3]),
    generation = Number(fields[4]);
  if (epoch > 0xffffffff || generation > 0xffffffff) throw invalid();
  decodeRefreshBytes(fields[5]);
  return { body, keyId: fields[1], sessionId: fields[2], epoch, generation };
}
export function parseRefreshCredential(raw: unknown) {
  if (
    typeof raw !== 'string' ||
    Buffer.byteLength(raw, 'utf8') > 256 ||
    !/^[\x21-\x7e]+$/.test(raw)
  )
    throw invalid();
  const fields = raw.split('.');
  if (fields.length !== 7) throw invalid();
  return { ...parseRefreshBody(fields.slice(0, 6).join('.')), mac: decodeRefreshBytes(fields[6]) };
}
export function refreshMacInput(body: string, audience: string): string {
  assertAudience(audience);
  parseRefreshBody(body);
  return `UniCon/refresh/r1\0${audience}\0${body}`;
}
export function refreshCommitment(body: string, audience: string): Buffer {
  assertAudience(audience);
  parseRefreshBody(body);
  return createHash('sha256').update(`UniCon/refresh-commitment/r1\0${audience}\0${body}`).digest();
}
export function sameRefreshDigest(left: Buffer, right: Buffer): boolean {
  return left.length === 32 && right.length === 32 && timingSafeEqual(left, right);
}
export function verificationKey(keys: RefreshKeys, id: string, now: Date) {
  if (!Number.isFinite(now.getTime()) || now.getTime() < 0)
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const key = keys.keys.find((entry) => entry.id === id);
  if (!key || Buffer.byteLength(key.secret, 'utf8') < 32) throw invalid();
  if (key.id !== keys.activeKeyId && !key.staged) {
    const cutoff = key.lastSignedAt ? Date.parse(key.lastSignedAt) : NaN;
    if (!Number.isFinite(cutoff) || now.getTime() > cutoff + 35 * 86400000) throw invalid();
  }
  return key;
}
export function authenticateRefresh(
  parsed: ReturnType<typeof parseRefreshCredential>,
  keys: RefreshKeys,
  audience: string,
  now: Date,
) {
  const key = verificationKey(keys, parsed.keyId, now);
  const expected = createHmac('sha256', key.secret)
    .update(refreshMacInput(parsed.body, audience))
    .digest();
  if (!sameRefreshDigest(parsed.mac, expected)) throw invalid();
  return { ...parsed, digest: refreshCommitment(parsed.body, audience) };
}
export function prepareRefresh(
  sessionId: string,
  epoch: number,
  generation: number,
  keys: RefreshKeys,
  audience: string,
) {
  const key = keys.keys.find((entry) => entry.id === keys.activeKeyId);
  if (
    !key ||
    key.staged ||
    key.lastSignedAt !== undefined ||
    Buffer.byteLength(key.secret, 'utf8') < 32
  )
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const body = `r1.${key.id}.${sessionId}.${epoch}.${generation}.${randomBytes(32).toString('base64url')}`;
  parseRefreshBody(body);
  return {
    body,
    digest: refreshCommitment(body, audience),
    keyId: key.id,
    sessionId,
    epoch,
    generation,
  };
}
export type PendingRefresh = ReturnType<typeof prepareRefresh>;
