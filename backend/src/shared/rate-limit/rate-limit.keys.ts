/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Builds domain-separated pseudonyms from one normalized mailbox or a trusted canonical IP/ID.
 */
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { normalizeEmail } from '../../modules/users/users.identity';
import { ApplicationError } from '../errors';
export type RateLimitSubject = {
  kind: 'email' | 'ip' | 'user' | 'session' | 'global';
  value: string;
};
export function canonicalIp(value: unknown): string {
  if (typeof value !== 'string' || value.length > 45 || !isIP(value) || value.includes('%'))
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  if (isIP(value) === 4) return value;
  const canonical = new URL(`http://[${value}]/`).hostname.slice(1, -1).toLowerCase();
  const mapped = /^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/.exec(canonical);
  if (mapped) {
    const high = parseInt(mapped[1], 16),
      low = parseInt(mapped[2], 16);
    return [high >> 8, high & 255, low >> 8, low & 255].join('.');
  }
  return canonical;
}
export function createRateLimitKeys(
  secret: string,
  environment: 'development' | 'test' | 'production',
) {
  if (Buffer.byteLength(secret, 'utf8') < 32) throw new ApplicationError('INTERNAL_ERROR');
  const hmac = (fields: readonly string[]) =>
    createHmac('sha256', secret).update(JSON.stringify(fields)).digest('hex');
  return {
    binding: {
      id: `key-binding:v1:${environment}`,
      commitment: hmac(['UniCon/RateLimitKeyBinding/v1', environment]),
    },
    key(policyId: string, subject: RateLimitSubject): string {
      let value: string;
      switch (subject.kind) {
        case 'email':
          value = normalizeEmail(subject.value);
          break;
        case 'ip':
          value = canonicalIp(subject.value);
          break;
        case 'user':
        case 'session':
          if (!/^[a-fA-F0-9]{24}$/.test(subject.value))
            throw new ApplicationError('INTERNAL_ERROR');
          value = subject.value.toLowerCase();
          break;
        case 'global':
          if (subject.value !== 'application') throw new ApplicationError('INTERNAL_ERROR');
          value = subject.value;
          break;
        default:
          throw new ApplicationError('INTERNAL_ERROR');
      }
      return 'rl:v1:' + hmac(['UniCon/RateLimit/v1', environment, policyId, subject.kind, value]);
    },
  };
}
