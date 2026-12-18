/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Bounds synthetic in-memory capture without eviction; production cannot select this adapter.
 */
import type { EmailAdapter, EmailMessage, DeliveryOutcome } from './email-adapter';
import { ApplicationError } from '../errors';
export function createFakeEmailAdapter(
  environment: 'development' | 'test' | 'production',
  options: { maxMessages?: number; maxTotalBytes?: number } = {},
) {
  const maxMessages = options.maxMessages ?? 100;
  const maxTotalBytes = options.maxTotalBytes ?? 4 * 1024 * 1024;
  if (
    environment === 'production' ||
    !Number.isSafeInteger(maxMessages) ||
    maxMessages < 1 ||
    maxMessages > 100000 ||
    !Number.isSafeInteger(maxTotalBytes) ||
    maxTotalBytes < 1 ||
    maxTotalBytes > 64 * 1024 * 1024
  )
    throw new ApplicationError('INTERNAL_ERROR');
  const messages = new Map<string, Readonly<EmailMessage>>();
  const pending = new Map<string, { serialized: string; outcome: Promise<DeliveryOutcome> }>();
  let retainedBytes = 0;
  const failed = (): DeliveryOutcome => ({ status: 'failed', reason: 'admission' });
  const adapter: EmailAdapter = {
    kind: 'fake',
    async send(message, id, beforeAttempt): Promise<DeliveryOutcome> {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return { status: 'failed', reason: 'provider' };
      const captured = Object.freeze({
        from: message.from,
        to: message.to,
        subject: message.subject,
        html: message.html,
        text: message.text,
      });
      if (Object.values(captured).some((value) => typeof value !== 'string'))
        return { status: 'failed', reason: 'provider' };
      if (
        Object.values(captured).reduce((length, value) => length + value.length, 0) > maxTotalBytes
      )
        return failed();
      const serialized = JSON.stringify(captured);
      const previous = messages.get(id);
      if (previous)
        return JSON.stringify(previous) === serialized
          ? { status: 'accepted', providerId: `fake-${id}` }
          : { status: 'failed', reason: 'provider' };
      const active = pending.get(id);
      if (active)
        return active.serialized === serialized
          ? active.outcome
          : { status: 'failed', reason: 'provider' };
      const size = Buffer.byteLength(serialized, 'utf8');
      if (messages.size + pending.size >= maxMessages || retainedBytes + size > maxTotalBytes)
        return failed();
      // Reserve capture capacity synchronously before awaiting admission, including in-flight messages.
      retainedBytes += size;
      const outcome = (async (): Promise<DeliveryOutcome> => {
        await Promise.resolve();
        try {
          if (!(await beforeAttempt())) {
            retainedBytes -= size;
            return failed();
          }
          messages.set(id, captured);
          return { status: 'accepted', providerId: `fake-${id}` };
        } catch {
          retainedBytes -= size;
          return failed();
        } finally {
          pending.delete(id);
        }
      })();
      pending.set(id, { serialized, outcome });
      return outcome;
    },
  };
  return {
    adapter,
    get messages(): ReadonlyMap<string, Readonly<EmailMessage>> {
      return new Map(messages);
    },
    clear() {
      if (pending.size) throw new ApplicationError('INTERNAL_ERROR');
      messages.clear();
      retainedBytes = 0;
    },
  };
}
