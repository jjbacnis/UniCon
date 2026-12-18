/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Shares one-shot internal current-state Access issuance under the original committed-credential timing guard.
 */
import type { createAccessTokens } from '../auth/access-token';
import { ApplicationError } from '../../shared/errors';
import {
  applicableSessionDeadline,
  type createSessionAuthorization,
  type SessionAccessIdentity,
} from './sessions.auth-facts';
const usedGuards = new WeakSet<() => number>();
export async function issueCommittedAccess(
  dependencies: {
    authorization: Pick<ReturnType<typeof createSessionAuthorization>, 'load'>;
    tokens: Pick<ReturnType<typeof createAccessTokens>, 'issue'>;
  },
  expected: SessionAccessIdentity,
  assertIssuanceBound: () => number,
) {
  if (usedGuards.has(assertIssuanceBound)) throw new ApplicationError('INTERNAL_ERROR');
  usedGuards.add(assertIssuanceBound);
  const authorizationStartedAt = assertIssuanceBound();
  const state = await dependencies.authorization.load(expected);
  // Do not adapt issuance to a scope/epoch or owner changed since the winning transaction.
  if (
    state.actor.id !== expected.sub ||
    state.session.id !== expected.sid ||
    state.session.userId !== expected.sub ||
    state.session.scope !== expected.purpose ||
    state.session.credentialVersion !== expected.credentialVersion
  )
    throw new ApplicationError('ACCESS_TOKEN_INVALID');
  const deadline = applicableSessionDeadline(state.session);
  const beforeSigningAgeMs = Math.ceil(assertIssuanceBound() - authorizationStartedAt);
  if (state.now.getTime() + beforeSigningAgeMs >= deadline.getTime())
    throw new ApplicationError('SESSION_EXPIRED');
  const access = dependencies.tokens.issue({
    userId: state.actor.id,
    sessionId: state.session.id,
    purpose: state.session.scope,
    credentialVersion: state.session.credentialVersion,
    now: state.now,
    deadline,
  });
  // Charge the entire read/sign interval; advancing DB-sampled iat could create a future iat.
  const authorizationAgeMs = Math.ceil(assertIssuanceBound() - authorizationStartedAt);
  const expiresIn = access.expiresIn - Math.ceil(authorizationAgeMs / 1000);
  if (state.now.getTime() + authorizationAgeMs >= deadline.getTime() || expiresIn < 1)
    throw new ApplicationError('SESSION_EXPIRED');
  return {
    ...access,
    expiresIn,
    sessionId: state.session.id,
    idleExpiresAt: state.session.idleExpiresAt,
  };
}
