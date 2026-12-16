/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Joins response completion and settled verification before bounded best-effort Security delivery.
 */
import type { Response } from 'express';
import type { createEmailService } from '../../shared/email/email.service';
import type { SecurityEventIntent } from '../sessions/credential-commit';
// Shared by all verification composition instances in this process; never a queue.
const maxInFlight = 4;
let inFlight = 0;
export function createVerificationDispatch(
  email: Pick<ReturnType<typeof createEmailService>, 'sendSecurityEvent'>,
) {
  return {
    watch(
      response: Pick<Response, 'once' | 'off' | 'closed' | 'writableFinished'>,
      intent: SecurityEventIntent,
    ) {
      let settled = false,
        completed = response.closed || response.writableFinished,
        handled = false;
      const cleanup = () => {
        response.off('finish', onComplete);
        response.off('close', onComplete);
      };
      const dispatch = () => {
        if (handled || !settled || !completed) return;
        handled = true;
        cleanup();
        const id = intent.eventId;
        if (!id || !/^[a-f0-9]{24}$/.test(id) || inFlight >= maxInFlight) return;
        inFlight++;
        // No caller/provider code runs in the response callback. A pending operation keeps its
        // slot until actual settlement; observing a timeout would not cancel its underlying work.
        void Promise.resolve()
          .then(() => email.sendSecurityEvent(id))
          .catch(() => undefined)
          .finally(() => {
            inFlight--;
          });
      };
      function onComplete() {
        completed = true;
        cleanup();
        dispatch();
      }
      if (!completed) {
        response.once('finish', onComplete);
        response.once('close', onComplete);
      }
      return {
        verificationSettled() {
          if (settled) return;
          settled = true;
          // No future intent can appear once verification has settled.
          if (intent.eventId === undefined) {
            handled = true;
            cleanup();
            return;
          }
          dispatch();
        },
      };
    },
  };
}
