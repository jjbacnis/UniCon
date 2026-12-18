/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Describes one current institutional OTP slot per pseudonymous email identity, with cleanup-only TTL.
 */
import mongoose = require('mongoose');
import type { Connection } from 'mongoose';
import { otpPurpose } from './otp-code';
export interface OtpChallenge {
  _id: string;
  challengeId: string;
  email: string;
  institutionId: mongoose.Types.ObjectId;
  keyId: string;
  purpose: typeof otpPurpose;
  state: 'ACTIVE' | 'CONSUMED' | 'LOCKED' | 'EXPIRED';
  createdAt: Date;
  expiresAt: Date;
  resendAvailableAt: Date;
  resendCount: number;
  failedAttempts: number;
  lockedUntil?: Date;
  consumedAt?: Date;
  version: number;
  lastObservedAt: Date;
  cleanupAt: Date;
}
export const otpCollectionName = 'otpChallenges';
export const terminalSlotRetentionMs = 86400000;
export async function verifyOtpIndexes(connection: Connection): Promise<void> {
  if (!connection.db || connection.readyState !== 1) throw new Error('OTP database unavailable');
  const indexes = await connection.db.collection(otpCollectionName).listIndexes().toArray();
  const handle = indexes.find((index) => index.name === 'otp_challenge_id_unique');
  const cleanup = indexes.find((index) => index.name === 'otp_slot_cleanup');
  if (
    !indexes.some((index) => index.name === '_id_' && index.key._id === 1) ||
    !handle ||
    handle.unique !== true ||
    handle.key.challengeId !== 1 ||
    Object.keys(handle.key).length !== 1 ||
    handle.sparse ||
    handle.partialFilterExpression ||
    !cleanup ||
    cleanup.key.cleanupAt !== 1 ||
    Object.keys(cleanup.key).length !== 1 ||
    cleanup.expireAfterSeconds !== 0 ||
    cleanup.partialFilterExpression
  ) {
    throw new Error('Required OTP indexes unavailable');
  }
}
export async function ensureOtpIndexes(connection: Connection): Promise<void> {
  const name = 'OtpChallenge';
  let model: mongoose.Model<OtpChallenge>;
  if (connection.modelNames().includes(name)) model = connection.model<OtpChallenge>(name);
  else {
    const schema = new mongoose.Schema<OtpChallenge>(
      {
        _id: { type: String, required: true },
        challengeId: { type: String, required: true },
        email: { type: String, required: true },
        institutionId: { type: mongoose.Schema.Types.ObjectId, required: true },
        keyId: { type: String, required: true },
        purpose: { type: String, enum: [otpPurpose], required: true },
        state: { type: String, enum: ['ACTIVE', 'CONSUMED', 'LOCKED', 'EXPIRED'], required: true },
        createdAt: { type: Date, required: true },
        expiresAt: { type: Date, required: true },
        resendAvailableAt: { type: Date, required: true },
        resendCount: { type: Number, required: true },
        failedAttempts: { type: Number, required: true },
        lockedUntil: Date,
        consumedAt: Date,
        version: { type: Number, required: true },
        lastObservedAt: { type: Date, required: true },
        cleanupAt: { type: Date, required: true },
      },
      {
        collection: otpCollectionName,
        autoCreate: false,
        autoIndex: false,
        versionKey: false,
        strict: 'throw',
      },
    );
    schema.index({ challengeId: 1 }, { unique: true, name: 'otp_challenge_id_unique' });
    schema.index({ cleanupAt: 1 }, { expireAfterSeconds: 0, name: 'otp_slot_cleanup' });
    model = connection.model<OtpChallenge>(name, schema);
  }
  await model.createCollection();
  await model.createIndexes({ maxTimeMS: 5000 });
  await verifyOtpIndexes(connection);
}
