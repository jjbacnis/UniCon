/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Preserves initial-credential helpers/vectors over the general unsigned r1 protocol.
 */
import { ApplicationError } from '../../shared/errors';
import { parseRefreshBody, prepareRefresh, type RefreshKeys } from './refresh-credential';
export { deploymentAudience, refreshMacInput, type RefreshKeys } from './refresh-credential';
export function canonicalInitialBody(body: string): string {
  try {
    const parsed = parseRefreshBody(body);
    if (parsed.epoch !== 1 || parsed.generation !== 0) throw new Error();
    return body;
  } catch {
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  }
}
export function prepareInitialRefresh(sessionId: string, keys: RefreshKeys, audience: string) {
  return prepareRefresh(sessionId, 1, 0, keys, audience);
}
