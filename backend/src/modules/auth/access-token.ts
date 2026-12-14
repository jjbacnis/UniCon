/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Signs bounded P5 access claims and separates cryptographic verification from trusted DB-time validation.
 */
import jwt = require('jsonwebtoken');
import { z } from 'zod';
import { ApplicationError } from '../../shared/errors';
const id = z.string().regex(/^[a-f0-9]{24}$/);
const numericDate = z.number().int().min(0).max(8640000000000);
export const accessClaimsSchema = z.strictObject({
  sub: id,
  sid: id,
  purpose: z.enum(['onboarding', 'full']),
  credentialVersion: z.number().int().min(1).max(0xffffffff),
  iss: z.string().min(1).max(128),
  aud: z.string().min(1).max(128),
  iat: numericDate,
  exp: numericDate,
});
export type AccessClaims = z.output<typeof accessClaimsSchema>;
export function createAccessTokens(options: {
  secret: string;
  issuer: string;
  audience: string;
  lifetimeSeconds: number;
}) {
  if (
    Buffer.byteLength(options.secret, 'utf8') < 32 ||
    !/^[\x21-\x7e]{1,128}$/.test(options.issuer) ||
    !/^[\x21-\x7e]{1,128}$/.test(options.audience) ||
    !Number.isInteger(options.lifetimeSeconds) ||
    options.lifetimeSeconds < 1 ||
    options.lifetimeSeconds > 900
  )
    throw new ApplicationError('INTERNAL_ERROR');
  const invalid = () => new ApplicationError('ACCESS_TOKEN_INVALID');
  function verify(token: unknown): AccessClaims {
    if (
      typeof token !== 'string' ||
      Buffer.byteLength(token) > 8192 ||
      !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
    )
      throw new ApplicationError('ACCESS_TOKEN_MALFORMED');
    let header: unknown;
    try {
      const fields = token.split('.');
      for (const field of fields)
        if (Buffer.from(field, 'base64url').toString('base64url') !== field) throw new Error();
      header = JSON.parse(Buffer.from(fields[0], 'base64url').toString('utf8'));
      JSON.parse(Buffer.from(fields[1], 'base64url').toString('utf8'));
    } catch {
      throw new ApplicationError('ACCESS_TOKEN_MALFORMED');
    }
    if (
      !z.strictObject({ alg: z.literal('HS256'), typ: z.literal('JWT') }).safeParse(header).success
    )
      throw invalid();
    let decoded: unknown;
    try {
      decoded = jwt.verify(token, options.secret, {
        algorithms: ['HS256'],
        issuer: options.issuer,
        audience: options.audience,
        ignoreExpiration: true,
        ignoreNotBefore: true,
      });
    } catch (error: unknown) {
      if (error instanceof jwt.JsonWebTokenError) throw invalid();
      throw new ApplicationError('INTERNAL_ERROR');
    }
    const parsed = accessClaimsSchema.safeParse(decoded);
    if (!parsed.success) throw new ApplicationError('ACCESS_TOKEN_MALFORMED');
    if (
      parsed.data.iss !== options.issuer ||
      parsed.data.aud !== options.audience ||
      parsed.data.exp <= parsed.data.iat ||
      parsed.data.exp - parsed.data.iat > options.lifetimeSeconds
    )
      throw invalid();
    return parsed.data;
  }
  function assertTime(claims: AccessClaims, now: Date): void {
    if (!(now instanceof Date) || !Number.isFinite(now.getTime()) || now.getTime() < 0)
      throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
    const seconds = Math.floor(now.getTime() / 1000);
    if (claims.iat > seconds) throw invalid();
    if (claims.exp <= seconds) throw new ApplicationError('ACCESS_TOKEN_EXPIRED');
  }
  function issue(input: {
    userId: string;
    sessionId: string;
    purpose: 'onboarding' | 'full';
    credentialVersion: number;
    now: Date;
    deadline: Date;
  }) {
    if (
      !(input.now instanceof Date) ||
      !(input.deadline instanceof Date) ||
      !Number.isFinite(input.now.getTime()) ||
      !Number.isFinite(input.deadline.getTime())
    )
      throw new ApplicationError('INTERNAL_ERROR');
    const iat = Math.floor(input.now.getTime() / 1000),
      exp = Math.min(iat + options.lifetimeSeconds, Math.floor(input.deadline.getTime() / 1000));
    const expiresIn = Math.floor((exp * 1000 - input.now.getTime()) / 1000);
    if (exp <= iat || expiresIn < 1) throw new ApplicationError('SESSION_EXPIRED');
    const parsed = accessClaimsSchema.safeParse({
      sub: input.userId,
      sid: input.sessionId,
      purpose: input.purpose,
      credentialVersion: input.credentialVersion,
      iss: options.issuer,
      aud: options.audience,
      iat,
      exp,
    });
    if (!parsed.success) throw new ApplicationError('INTERNAL_ERROR');
    try {
      return {
        accessToken: jwt.sign(JSON.stringify(parsed.data), options.secret, {
          algorithm: 'HS256',
          header: { alg: 'HS256', typ: 'JWT' },
        }),
        expiresIn,
        scope: input.purpose,
      };
    } catch {
      throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
    }
  }
  return { verify, assertTime, issue };
}
