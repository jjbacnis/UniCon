/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Observes existing transaction calls in the disposable load worker without changing retries or propagating private data.
 */
const { performance } = require('node:perf_hooks');
function observeTransactions(connection, now = () => performance.now()) {
  const counters = {
    logicalTransactions: 0,
    workAttempts: 0,
    workRetries: 0,
    commitCalls: 0,
    commitRetries: 0,
    commitErrors: 0,
    abortCalls: 0,
    completedSessions: 0,
    retryWaitMs: 0,
  };
  const byRetries = {};
  const originalStart = connection.startSession;
  connection.startSession = async function (...args) {
    const session = await originalStart.apply(this, args);
    let attempts = 0,
      commits = 0,
      startedAt,
      abortedAt,
      finished = false;
    const start = session.startTransaction,
      commit = session.commitTransaction,
      abort = session.abortTransaction,
      end = session.endSession;
    session.startTransaction = function (...values) {
      const value = start.apply(this, values);
      const at = now();
      if (attempts === 0) {
        counters.logicalTransactions++;
        startedAt = at;
      } else {
        counters.workRetries++;
        if (abortedAt !== undefined) counters.retryWaitMs += at - abortedAt;
      }
      attempts++;
      commits = 0;
      counters.workAttempts++;
      return value;
    };
    session.commitTransaction = async function (...values) {
      counters.commitCalls++;
      if (commits++ > 0) counters.commitRetries++;
      try {
        return await commit.apply(this, values);
      } catch (error) {
        counters.commitErrors++;
        throw error;
      }
    };
    session.abortTransaction = async function (...values) {
      counters.abortCalls++;
      try {
        return await abort.apply(this, values);
      } finally {
        abortedAt = now();
      }
    };
    session.endSession = async function (...values) {
      try {
        return await end.apply(this, values);
      } finally {
        if (!finished && attempts > 0) {
          finished = true;
          counters.completedSessions++;
          const retries = String(Math.min(attempts - 1, 31));
          const group = (byRetries[retries] ??= { sessions: 0, totalMs: 0, maxMs: 0 });
          const elapsed = now() - startedAt;
          group.sessions++;
          group.totalMs += elapsed;
          group.maxMs = Math.max(group.maxMs, elapsed);
        }
      }
    };
    return session;
  };
  return {
    snapshot: () => ({
      ...counters,
      byRetries: Object.fromEntries(
        Object.entries(byRetries).map(([key, value]) => [key, { ...value }]),
      ),
    }),
  };
}
module.exports = { observeTransactions };
