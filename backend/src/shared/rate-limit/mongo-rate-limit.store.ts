/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Serializes policy keys with transaction write fences and guarded atomic admission pipelines.
 */
import mongoose = require('mongoose');
import type { ClientSession, Connection } from 'mongoose';
import { createHash } from 'node:crypto';
import { ApplicationError } from '../errors';
import { checkedTime, evaluateGcra, retryAfterSeconds } from './gcra';
import {
  evaluateCooldown,
  evaluateQuota,
  evaluateRolling,
  logicalTime,
  utcPeriod,
} from './rate-limit.algorithms';
import type { RateLimitPolicy, RateLimitOperationalSettings } from './rate-limit.policies';
import {
  quotaCollectionName,
  stateCollectionName,
  type RateLimitState,
  verifyRateLimitIndexes,
} from './rate-limit.model';

export interface PreparedReservation {
  key: string;
  policy: RateLimitPolicy;
  mode?: 'consume' | 'check';
}
export class RateLimitStorageError extends ApplicationError {
  constructor(readonly retryable: boolean) {
    super('AUTHENTICATION_UNAVAILABLE');
  }
}
export function transient(error: unknown): boolean {
  return error instanceof RateLimitStorageError
    ? error.retryable
    : error instanceof mongoose.mongo.MongoError &&
        error.hasErrorLabel('TransientTransactionError');
}
export function unknownCommit(error: unknown): boolean {
  return (
    error instanceof mongoose.mongo.MongoError &&
    error.hasErrorLabel('UnknownTransactionCommitResult')
  );
}
const decimal = (value: bigint) => mongoose.mongo.Decimal128.fromString(value.toString());
const unavailable = () => new ApplicationError('AUTHENTICATION_UNAVAILABLE');
function decimalInteger(value: mongoose.mongo.Decimal128): bigint {
  const match = /^(\d+)(?:\.(\d+))?(?:E([+-]?\d+))?$/i.exec(value.toString());
  if (!match) throw unavailable();
  const scale = Number(match[3] ?? 0) - (match[2]?.length ?? 0);
  if (!Number.isSafeInteger(scale) || Math.abs(scale) > 34) throw unavailable();
  const coefficient = BigInt(match[1] + (match[2] ?? ''));
  if (scale >= 0) return coefficient * 10n ** BigInt(scale);
  const divisor = 10n ** BigInt(-scale);
  if (coefficient % divisor !== 0n) throw unavailable();
  return coefficient / divisor;
}
function dateMs(value: Date | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!(value instanceof Date)) throw unavailable();
  return checkedTime(value.getTime());
}

export class MongoRateLimitStore {
  private readiness?: Promise<void>;
  constructor(
    private readonly connection: Connection,
    private readonly binding: { id: string; commitment: string },
    private readonly settings: RateLimitOperationalSettings,
    environment: 'development' | 'test' | 'production',
    private readonly testClock?: () => Date,
  ) {
    if (testClock && environment !== 'test') throw new ApplicationError('INTERNAL_ERROR');
  }

  async ready(): Promise<void> {
    if (!this.readiness)
      this.readiness = verifyRateLimitIndexes(this.connection).catch(() => {
        this.readiness = undefined;
        throw unavailable();
      });
    return this.readiness;
  }
  private collection(quota = false) {
    if (!this.connection.db || this.connection.readyState !== 1) throw unavailable();
    return this.connection.db.collection<RateLimitState>(
      quota ? quotaCollectionName : stateCollectionName,
    );
  }
  private async verifyBinding(session: ClientSession): Promise<void> {
    const collection = this.collection();
    const existing = await collection.findOne(
      { _id: this.binding.id },
      { session, maxTimeMS: this.settings.maxTimeMs },
    );
    if (existing) {
      if (
        existing.algorithm !== 'binding' ||
        existing.signature !== this.binding.commitment ||
        existing.cleanupAt !== undefined
      )
        throw unavailable();
    } else
      await collection.insertOne(
        {
          _id: this.binding.id,
          algorithm: 'binding',
          signature: this.binding.commitment,
          version: 0,
        },
        { session },
      );
  }

  /** Aborts on rejection/failure; never commits a caller-owned transaction. */
  async reserveInTransaction(
    session: ClientSession,
    requests: readonly PreparedReservation[],
  ): Promise<Date> {
    if (!session.inTransaction()) throw new ApplicationError('INTERNAL_ERROR');
    try {
      await this.ready();
      await this.verifyBinding(session);
      const ordered = [...requests].sort((a, b) => {
        const left = `${a.policy.algorithm === 'quota' ? quotaCollectionName : stateCollectionName}:${a.key}`;
        const right = `${b.policy.algorithm === 'quota' ? quotaCollectionName : stateCollectionName}:${b.key}`;
        return left < right ? -1 : left > right ? 1 : 0;
      });
      let sampledAt: Date | undefined = this.testClock?.();
      // Read-only denial is conservative, never an admission. Avoid contending on already
      // exhausted keys; every candidate admission still acquires and checks the write fences.
      const hints: { request: PreparedReservation; state: RateLimitState }[] = [];
      for (const request of ordered) {
        const rows = await this.collection(request.policy.algorithm === 'quota')
          .aggregate<RateLimitState>(
            [
              { $match: { _id: request.key } },
              { $set: { sampledAt: sampledAt ? { $literal: sampledAt } : '$$NOW' } },
            ],
            { session, maxTimeMS: this.settings.maxTimeMs },
          )
          .toArray();
        if (rows[0]) {
          if (!sampledAt) sampledAt = rows[0].sampledAt;
          hints.push({ request, state: rows[0] });
        }
      }
      if (sampledAt && hints.length) {
        const snapshotTime = logicalTime(
          sampledAt.getTime(),
          hints.map((hint) => dateMs(hint.state.lastObservedAt) ?? 0),
          this.settings.maxClockRollbackMs,
        );
        let delay = 0;
        for (const hint of hints) {
          const signature = createHash('sha256')
            .update(JSON.stringify(hint.request.policy))
            .digest('hex');
          if (
            hint.state.signature !== signature ||
            hint.state.algorithm !== hint.request.policy.algorithm
          )
            continue;
          const decision = this.evaluate(hint.request.policy, hint.state, snapshotTime, false);
          if (!decision.allowed)
            delay = Math.max(delay, decision.retryAfterMs + snapshotTime - sampledAt.getTime());
        }
        if (delay > 0)
          throw new ApplicationError('RATE_LIMIT_EXCEEDED', {
            retryAfterSeconds: retryAfterSeconds(delay),
          });
      }
      const locked: { request: PreparedReservation; state: RateLimitState; signature: string }[] =
        [];
      for (const request of ordered) {
        const signature = createHash('sha256').update(JSON.stringify(request.policy)).digest('hex');
        const time = sampledAt ? { $literal: sampledAt } : '$$NOW';
        const state = await this.collection(request.policy.algorithm === 'quota').findOneAndUpdate(
          { _id: request.key },
          [
            {
              $set: {
                algorithm: { $ifNull: ['$algorithm', request.policy.algorithm] },
                signature: { $ifNull: ['$signature', signature] },
                version: { $add: [{ $ifNull: ['$version', 0] }, 1] },
                sampledAt: time,
                lastObservedAt: { $ifNull: ['$lastObservedAt', time] },
                cleanupAt: {
                  $ifNull: [
                    '$cleanupAt',
                    {
                      $dateAdd: {
                        startDate: time,
                        unit: 'millisecond',
                        amount: this.settings.cleanupGraceMs,
                      },
                    },
                  ],
                },
              },
            },
          ],
          { session, upsert: true, returnDocument: 'after', maxTimeMS: this.settings.maxTimeMs },
        );
        if (!state || !Number.isSafeInteger(state.version) || state.version < 1)
          throw unavailable();
        if (!sampledAt) sampledAt = state.sampledAt;
        if (sampledAt === undefined) throw unavailable();
        dateMs(sampledAt);
        locked.push({ request, state, signature });
      }
      if (!sampledAt) throw unavailable();
      const nowMs = logicalTime(
        sampledAt.getTime(),
        locked.map((item) => dateMs(item.state.lastObservedAt) ?? 0),
        this.settings.maxClockRollbackMs,
      );
      const now = new Date(nowMs);
      let longestDelay = 0;
      for (const item of locked) {
        const { request, signature } = item;
        let state = item.state;
        let fresh = state.version === 1;
        const collection = this.collection(request.policy.algorithm === 'quota');
        if (state.signature !== signature || state.algorithm !== request.policy.algorithm) {
          if ((dateMs(state.cleanupAt) ?? Infinity) > sampledAt.getTime()) throw unavailable();
          const reset = await collection.findOneAndUpdate(
            { _id: state._id, version: state.version },
            [
              { $unset: ['tatUnits', 'arrivals', 'untilAt', 'count', 'periodStart', 'periodEnd'] },
              { $set: { signature, algorithm: request.policy.algorithm } },
            ],
            { session, returnDocument: 'after', maxTimeMS: this.settings.maxTimeMs },
          );
          if (!reset) throw unavailable();
          state = reset;
          fresh = true;
        }
        const decision = this.evaluate(
          request.policy,
          state,
          nowMs,
          fresh,
          request.mode === 'check',
        );
        const sets: mongoose.mongo.Document = {};
        for (const [field, value] of Object.entries(decision.fields))
          sets[field] = { $cond: ['$admitted', { $literal: value }, '$' + field] };
        sets.lastObservedAt =
          request.mode === 'check'
            ? '$lastObservedAt'
            : { $cond: ['$admitted', { $literal: now }, '$lastObservedAt'] };
        sets.cleanupAt = { $cond: ['$admitted', { $literal: decision.cleanupAt }, '$cleanupAt'] };
        const updated = await collection.findOneAndUpdate(
          { _id: state._id, version: state.version, signature },
          [{ $set: { admitted: decision.predicate } }, { $set: sets }],
          { session, returnDocument: 'after', maxTimeMS: this.settings.maxTimeMs },
        );
        if (!updated || updated.admitted !== decision.allowed) throw unavailable();
        if (!decision.allowed)
          longestDelay = Math.max(
            longestDelay,
            decision.retryAfterMs + nowMs - sampledAt.getTime(),
          );
      }
      if (longestDelay > 0)
        throw new ApplicationError('RATE_LIMIT_EXCEEDED', {
          retryAfterSeconds: retryAfterSeconds(longestDelay),
        });
      return now;
    } catch (error: unknown) {
      if (session.inTransaction()) {
        try {
          await session.abortTransaction();
        } catch {
          /* Fail closed; caller cannot claim a commit. */
        }
      }
      if (error instanceof ApplicationError) throw error;
      throw new RateLimitStorageError(
        transient(error) ||
          (error instanceof mongoose.mongo.MongoServerError && error.code === 11000),
      );
    }
  }

  private evaluate(
    policy: RateLimitPolicy,
    state: RateLimitState,
    nowMs: number,
    fresh: boolean,
    checkOnly = false,
  ) {
    const now = new Date(nowMs);
    let allowed: boolean,
      retryAfterMs = 0,
      horizon = nowMs;
    let predicate: mongoose.mongo.Document;
    const fields: mongoose.mongo.Document = {};
    switch (policy.algorithm) {
      case 'gcra': {
        if (
          (!fresh && !state.tatUnits) ||
          (state.tatUnits && !(state.tatUnits instanceof mongoose.mongo.Decimal128))
        )
          throw unavailable();
        const previous = state.tatUnits ? decimalInteger(state.tatUnits) : undefined;
        const decision = evaluateGcra(nowMs, previous, policy);
        const threshold = decimal(
          BigInt(nowMs) * BigInt(policy.requests) +
            BigInt(policy.burst - 1) * BigInt(policy.periodMs),
        );
        predicate = {
          $lte: [
            { $ifNull: ['$tatUnits', decimal(BigInt(nowMs) * BigInt(policy.requests))] },
            threshold,
          ],
        };
        allowed = decision.allowed;
        if (decision.allowed) {
          fields.tatUnits = decimal(decision.nextTatUnits);
          horizon = decision.debtEndsAt;
        } else retryAfterMs = decision.retryAfterMs;
        break;
      }
      case 'rolling': {
        if (
          (!fresh && !state.arrivals) ||
          (state.arrivals &&
            (!Array.isArray(state.arrivals) || state.arrivals.length > policy.limit))
        )
          throw unavailable();
        const arrivals = (state.arrivals ?? []).map((value) => dateMs(value) ?? NaN);
        if (
          arrivals.some(
            (value, index) =>
              !Number.isSafeInteger(value) ||
              value > nowMs ||
              (index > 0 && value < arrivals[index - 1]),
          )
        )
          throw unavailable();
        const decision = evaluateRolling(nowMs, arrivals, policy.limit, policy.windowMs);
        predicate = {
          $lt: [
            {
              $size: {
                $filter: {
                  input: { $ifNull: ['$arrivals', []] },
                  as: 'arrival',
                  cond: { $gt: ['$$arrival', new Date(nowMs - policy.windowMs)] },
                },
              },
            },
            policy.limit,
          ],
        };
        allowed = decision.allowed;
        if (decision.allowed) {
          fields.arrivals = checkOnly
            ? (state.arrivals ?? [])
            : decision.arrivals.map((value) => new Date(value));
          horizon = decision.endsAt;
        } else retryAfterMs = decision.retryAfterMs;
        break;
      }
      case 'cooldown': {
        if (!fresh && !state.untilAt) throw unavailable();
        const decision = evaluateCooldown(nowMs, dateMs(state.untilAt), policy.durationMs);
        predicate = { $gte: [now, { $ifNull: ['$untilAt', new Date(0)] }] };
        allowed = decision.allowed;
        if (decision.allowed) {
          fields.untilAt = new Date(decision.untilMs);
          horizon = decision.untilMs;
        } else retryAfterMs = decision.retryAfterMs;
        break;
      }
      case 'quota': {
        if (
          !fresh &&
          (!Number.isSafeInteger(state.count) ||
            state.count === undefined ||
            state.count < 0 ||
            state.count > policy.limit ||
            !state.periodEnd)
        )
          throw unavailable();
        if (!fresh) {
          const expected = utcPeriod(dateMs(state.lastObservedAt) ?? nowMs, policy.period);
          if (
            dateMs(state.periodStart) !== expected.startMs ||
            dateMs(state.periodEnd) !== expected.endMs
          )
            throw unavailable();
        }
        const decision = evaluateQuota(
          nowMs,
          state.count ?? 0,
          dateMs(state.periodEnd),
          policy.limit,
          policy.period,
        );
        predicate = {
          $lt: [
            {
              $cond: [
                { $lte: [{ $ifNull: ['$periodEnd', new Date(0)] }, now] },
                0,
                { $ifNull: ['$count', 0] },
              ],
            },
            policy.limit,
          ],
        };
        allowed = decision.allowed;
        if (decision.allowed) {
          fields.count = decision.count;
          fields.periodStart = new Date(decision.startMs);
          fields.periodEnd = new Date(decision.endMs);
          horizon = decision.endMs;
        } else retryAfterMs = decision.retryAfterMs;
      }
    }
    return {
      allowed,
      predicate,
      fields,
      retryAfterMs,
      cleanupAt: checkOnly
        ? state.cleanupAt
        : new Date(checkedTime(horizon + this.settings.cleanupGraceMs)),
    };
  }
}
