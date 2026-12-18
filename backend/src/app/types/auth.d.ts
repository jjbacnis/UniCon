/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Separates issued/verified token claims from the current database-backed actor.
 */

import type { AccessClaims } from '../../modules/auth/access-token';
import type { AuthSession } from '../../modules/sessions/sessions.auth-facts';
import type { CurrentActor } from '../../shared/authorization';

declare global {
  namespace Express {
    interface Request {
      accessAuth?: AccessClaims;
      authSession?: AuthSession;
      actor?: CurrentActor;
    }
  }
}
