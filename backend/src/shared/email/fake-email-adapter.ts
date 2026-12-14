/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Captures synthetic test mail only in memory, with same-attempt deduplication.
 */
import type { EmailAdapter, EmailMessage, DeliveryOutcome } from './email-adapter';
import { ApplicationError } from '../errors';
export function createFakeEmailAdapter(environment: 'development' | 'test' | 'production') {
  if (environment === 'production') throw new ApplicationError('INTERNAL_ERROR');
  const messages = new Map<string, Readonly<EmailMessage>>();
  const adapter: EmailAdapter = {
    kind: 'fake',
    async send(message, id, beforeAttempt): Promise<DeliveryOutcome> {
      const previous = messages.get(id);
      if (previous && JSON.stringify(previous) !== JSON.stringify(message))
        return { status: 'failed', reason: 'provider' };
      if (!previous) {
        if (!(await beforeAttempt())) return { status: 'failed', reason: 'admission' };
        messages.set(id, Object.freeze({ ...message }));
      }
      return { status: 'accepted', providerId: `fake-${id}` };
    },
  };
  return { adapter, messages };
}
