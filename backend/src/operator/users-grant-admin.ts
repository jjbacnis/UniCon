/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Coordinates an explicit administrator promotion without authentication or provider dependencies.
 */
import { Types, type Connection } from 'mongoose';
import { createTransactionCoordinator } from '../shared/database/transaction-coordinator';
import {
  AdminPromotionDenied,
  promoteUserAdministrator,
} from '../modules/users/users.admin-promotion';

export type AdminPromotionOutcome =
  | { status: 'promoted' | 'noop'; affectedId: string }
  | { status: 'denied' };

export async function applyUserAdministratorPromotion(
  connection: Connection,
  userId: string,
  environment: 'development' | 'test' | 'production',
): Promise<AdminPromotionOutcome> {
  if (!/^[a-fA-F0-9]{24}$/.test(userId)) throw new Error('Invalid User ID');
  const coordinator = createTransactionCoordinator({
    connection,
    settings: { maxTransactionAttempts: 8, maxCommitAttempts: 3, maxTimeMs: 5000 },
  });
  try {
    return await coordinator.withTransaction((session) =>
      promoteUserAdministrator({
        connection,
        session,
        userId: new Types.ObjectId(userId),
        environment,
      }),
    );
  } catch (error: unknown) {
    if (error instanceof AdminPromotionDenied) return { status: 'denied' };
    throw error;
  }
}
