/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Classifies authenticated sequences using current commitment and complete individually timed grace evidence.
 */
import { ApplicationError } from '../../shared/errors';
import type { SessionRecord } from './sessions.model';
import { sameRefreshDigest } from './refresh-credential';
export type RefreshClassification = 'current' | 'conflict' | 'reuse' | 'invalid';
export function validateRefreshHistory(row: SessionRecord, now: Date): void {
  const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  const at = now.getTime();
  if (
    !Number.isFinite(at) ||
    row.createdAt > now ||
    row.lastActiveAt > now ||
    (row.lastRefreshedAt && row.lastRefreshedAt > now) ||
    (row.lastRotatedAt && row.lastRotatedAt > now)
  )
    throw unavailable();
  if (row.currentGeneration === 0 && row.recentConsumptions.length) throw unavailable();
  if (row.currentGeneration > 0 && (!row.lastRotatedAt || !row.lastRefreshedAt))
    throw unavailable();
  let generation = -1,
    consumed = -1;
  for (const entry of row.recentConsumptions) {
    if (
      (generation >= 0 && entry.generation !== generation + 1) ||
      entry.generation <= generation ||
      entry.consumedAt.getTime() < consumed ||
      entry.consumedAt > now
    )
      throw unavailable();
    generation = entry.generation;
    consumed = entry.consumedAt.getTime();
  }
  const latest = row.recentConsumptions.at(-1);
  if (
    latest &&
    (latest.generation !== row.currentGeneration - 1 ||
      !row.lastRotatedAt ||
      latest.consumedAt.getTime() !== row.lastRotatedAt.getTime())
  )
    throw unavailable();
}
export function classifyRefresh(
  row: SessionRecord,
  input: { epoch: number; generation: number; digest: Buffer; keyId: string },
  now: Date,
  graceMs: number,
): RefreshClassification {
  validateRefreshHistory(row, now);
  if (input.epoch !== row.credentialVersion || input.generation > row.currentGeneration)
    return 'invalid';
  if (input.generation === row.currentGeneration)
    return input.keyId === row.currentRefreshKeyId &&
      sameRefreshDigest(input.digest, row.currentTokenDigest)
      ? 'current'
      : 'invalid';
  const entry = row.recentConsumptions.find((record) => record.generation === input.generation);
  if (entry) {
    if (!sameRefreshDigest(entry.tokenDigest, input.digest)) return 'invalid';
    return now.getTime() <= entry.consumedAt.getTime() + graceMs ? 'conflict' : 'reuse';
  }
  // A missing still-live latest record is detectable corruption, not proof authorizing revocation.
  if (
    !row.recentConsumptions.length &&
    row.lastRotatedAt &&
    now.getTime() <= row.lastRotatedAt.getTime() + graceMs
  )
    throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  return 'reuse';
}
export function liveConsumptions(row: SessionRecord, now: Date, graceMs: number) {
  return row.recentConsumptions.filter(
    (entry) => entry.consumedAt.getTime() + graceMs >= now.getTime(),
  );
}
