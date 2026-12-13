/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Binds an independently reviewed target registry to credential-free connection identity before I/O.
 */
import { createHash } from 'node:crypto';
import { ConnectionString } from 'mongodb-connection-string-url';
import { z } from 'zod';
import type { DatabaseSettings } from '../config/database-settings';
import { OperatorError } from './operator-error';

export const fingerprintSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const registrySchema = z.strictObject({
  development: fingerprintSchema.optional(),
  test: fingerprintSchema.optional(),
  production: fingerprintSchema.optional(),
});
const booleanOptions = new Set(['directconnection', 'tls', 'retrywrites', 'loadbalanced']);
const identityOptions = new Set(['authsource', 'replicaset', ...booleanOptions, 'w']);

/** Offline only. No DNS lookup; credentials are deliberately excluded from the hash. */
export function targetFingerprint(settings: DatabaseSettings): string {
  try {
    if (settings.MONGODB_URI.length > 4096 || /[\x00-\x20\x7f]/.test(settings.MONGODB_URI))
      throw new Error();
    const uri = new ConnectionString(settings.MONGODB_URI);
    const options = new Map<string, string>();
    for (const [rawName, value] of uri.searchParams) {
      const name = rawName.toLowerCase() === 'ssl' ? 'tls' : rawName.toLowerCase();
      if (
        !identityOptions.has(name) ||
        options.has(name) ||
        !/^[A-Za-z0-9_$.-]{1,100}$/.test(value)
      )
        throw new Error();
      if (booleanOptions.has(name) && value !== 'true' && value !== 'false') throw new Error();
      if (name === 'w' && value !== 'majority') throw new Error();
      options.set(name, value);
    }
    if (!options.has('tls')) options.set('tls', uri.isSRV ? 'true' : 'false');
    if (settings.NODE_ENV === 'production' && options.get('tls') !== 'true') throw new Error();
    if (uri.isSRV && options.get('directconnection') === 'true') throw new Error();
    if (
      options.get('loadbalanced') === 'true' &&
      (options.has('replicaset') || options.get('directconnection') === 'true')
    )
      throw new Error();
    const hosts = uri.hosts
      .map((host) => {
        const endpoint = new URL(`mongodb://${host}`);
        if (
          !endpoint.hostname ||
          endpoint.pathname ||
          endpoint.search ||
          endpoint.hash ||
          endpoint.username ||
          endpoint.password ||
          endpoint.hostname.endsWith('.') ||
          endpoint.port === '0' ||
          !/^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])$/i.test(endpoint.hostname)
        )
          throw new Error();
        return `${endpoint.hostname.toLowerCase()}${uri.isSRV ? '' : ':' + (endpoint.port || '27017')}`;
      })
      .sort();
    if (new Set(hosts).size !== hosts.length) throw new Error();
    const canonical = JSON.stringify([
      'UniCon/operator-target/v1',
      settings.NODE_ENV,
      uri.protocol,
      hosts,
      settings.MONGODB_DATABASE_NAME,
      [...options.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ]);
    return `sha256:${createHash('sha256').update(canonical).digest('hex')}`;
  } catch {
    throw new OperatorError('OPERATOR_TARGET_DENIED');
  }
}

export function verifyTargetRegistry(
  settings: DatabaseSettings,
  rawRegistry: unknown,
  expected: string,
): string {
  try {
    if (typeof rawRegistry !== 'string' || rawRegistry.length > 2048) throw new Error();
    const registry = registrySchema.parse(JSON.parse(rawRegistry));
    const fingerprint = targetFingerprint(settings);
    if (registry[settings.NODE_ENV] !== fingerprint || expected !== fingerprint) throw new Error();
    return fingerprint;
  } catch {
    throw new OperatorError('OPERATOR_TARGET_DENIED');
  }
}
