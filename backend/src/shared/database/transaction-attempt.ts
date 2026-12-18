/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Binds internal callbacks to the lifetime of one coordinator work attempt without driver-private state.
 */
import type { ClientSession } from 'mongoose';
import { ApplicationError } from '../errors';
const activeAttempts = new WeakMap<ClientSession, object>();
export async function withTransactionAttempt<T>(
  session: ClientSession,
  work: () => Promise<T>,
): Promise<T> {
  if (!session.inTransaction() || activeAttempts.has(session))
    throw new ApplicationError('INTERNAL_ERROR');
  const token = Object.freeze({});
  activeAttempts.set(session, token);
  try {
    return await work();
  } finally {
    activeAttempts.delete(session);
  }
}
export function captureTransactionAttempt(session: ClientSession) {
  const token = activeAttempts.get(session);
  if (!token || !session.inTransaction()) throw new ApplicationError('INTERNAL_ERROR');
  const isCurrent = () => session.inTransaction() && activeAttempts.get(session) === token;
  return Object.freeze({
    isCurrent,
    assert(supplied: ClientSession) {
      if (supplied !== session || !isCurrent()) throw new ApplicationError('INTERNAL_ERROR');
    },
  });
}
