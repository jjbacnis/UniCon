/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Requires explicit P5 current scope/cooldown context, never legacy token or frontend flags.
 */
import type { Request, RequestHandler } from 'express';
import type {} from '../app/types/auth';
import { ApplicationError } from '../shared/errors';
import { readCurrentActor } from '../shared/authorization';
import { canManageOtherSessions } from '../modules/sessions/sessions.policy';
function readSessionContext(req: Request) {
  const actor = readCurrentActor(req.actor),
    claims = req.accessAuth,
    session = req.authSession;
  if (
    !claims ||
    !session ||
    claims.sub !== actor.id ||
    claims.sub !== session.userId ||
    claims.sid !== session.id ||
    claims.purpose !== session.scope ||
    claims.credentialVersion !== session.credentialVersion
  )
    throw new ApplicationError('INTERNAL_ERROR');
  return session;
}
export const requireFullSession: RequestHandler = (req, _res, next) => {
  try {
    if (readSessionContext(req).scope !== 'full') throw new ApplicationError('ONBOARDING_REQUIRED');
    next();
  } catch (error: unknown) {
    next(error);
  }
};
export const requireOtherSessionManagement: RequestHandler = (req, _res, next) => {
  try {
    const session = readSessionContext(req);
    if (!canManageOtherSessions(session, session.observedAt))
      throw new ApplicationError('SESSION_MANAGEMENT_RESTRICTED');
    next();
  } catch (error: unknown) {
    next(error);
  }
};
