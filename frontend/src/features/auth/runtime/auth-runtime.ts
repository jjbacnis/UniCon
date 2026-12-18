/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Owns memory-only Access, fenced Session operations and private server-state publication.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import type { z } from 'zod';
import { ApiError, coordinationFailure, safeFailure, staleFailure } from '../../../api/api-error';
import type { RequestOptions, Transport } from '../../../api/transport';
import {
  accessResponseSchema,
  challengeResponseSchema,
  emptyResponseSchema,
} from '../api/auth.contracts';
import {
  selfResponseSchema,
  completionSchema,
  type SelfProfile,
} from '../../profile/api/profile.contracts';
import {
  BrowserCoordinator,
  sameFence,
  type CredentialKind,
  type Fence,
  type MemoryAccess,
} from './browser-coordinator';
import { sessionsResponseSchema } from '../../sessions/api/sessions.contracts';

export type AuthSnapshot = {
  status: 'bootstrapping' | 'guest' | 'onboarding' | 'full' | 'temporarilyUnavailable';
  generation: number;
  logout: 'none' | 'localAbsent' | 'cleanupAcknowledged' | 'uncertain' | 'confirmedRevoked';
  scope?: 'onboarding' | 'full';
  userId?: string;
  profileComplete?: boolean;
  credentialOperation?: CredentialKind;
  failure?: { kind: string; code: string; retryAt: number | undefined };
};
const terminal = new Set([
  'REFRESH_TOKEN_INVALID',
  'SESSION_EXPIRED',
  'SESSION_REVOKED',
  'ACCOUNT_UNAVAILABLE',
  'ACCOUNT_INACTIVE',
]);
// These responses occur without credential replacement. 503/protocol/network never enter this set.
const unchanged = new Set([
  'VALIDATION_ERROR',
  'INVALID_JSON',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'AUTH_ORIGIN_FORBIDDEN',
  'AUTH_CLIENT_REQUIRED',
  'RATE_LIMIT_EXCEEDED',
  'OTP_INVALID',
  'OTP_EXPIRED',
  'OTP_CHALLENGE_LOCKED',
  'SESSION_LIMIT_REACHED',
  'REGISTRATION_UNAVAILABLE',
  'ACCESS_TOKEN_EXPIRED',
  'ACCESS_TOKEN_INVALID',
  'ACCESS_TOKEN_MALFORMED',
]);

export class AuthRuntime {
  private snapshot: AuthSnapshot = { status: 'bootstrapping', generation: 0, logout: 'none' };
  private listeners = new Set<() => void>();
  private reads = new Set<AbortController>();
  private memory: MemoryAccess | undefined;
  private selfKey: QueryKey | undefined;
  private flight: Promise<void> | undefined;
  private logoutIntent = false;
  private logoutFence: Fence | undefined;
  private started = false;
  private closed = false;
  private suspended = false;
  readonly coordinator: BrowserCoordinator;
  constructor(
    private readonly transport: Transport,
    readonly queries: QueryClient,
  ) {
    this.coordinator = new BrowserCoordinator(transport.base);
  }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private publish(next: Omit<AuthSnapshot, 'generation'>) {
    this.snapshot = { ...next, generation: this.snapshot.generation };
    for (const listener of this.listeners) listener();
  }
  private clear(dropAccess = true) {
    for (const controller of this.reads) controller.abort();
    this.reads.clear();
    if (dropAccess) this.memory = undefined;
    this.selfKey = undefined;
    this.queries.clear();
    this.snapshot = {
      status: 'temporarilyUnavailable',
      generation: this.snapshot.generation + 1,
      logout: this.snapshot.logout,
    };
  }
  private unavailable(error: unknown, logout = this.snapshot.logout) {
    const failure = safeFailure(error);
    this.publish({
      status: 'temporarilyUnavailable',
      logout,
      ...(this.snapshot.credentialOperation
        ? { credentialOperation: this.snapshot.credentialOperation }
        : {}),
      failure: { kind: failure.kind, code: failure.code, retryAt: failure.retryAt },
    });
  }
  start() {
    if (this.started) return;
    if (this.closed) throw coordinationFailure('RUNTIME_CLOSED');
    this.coordinator.start(() => (this.logoutIntent ? undefined : this.memory), this.reconcileHint);
    window.addEventListener('pagehide', this.suspend);
    window.addEventListener('pageshow', this.resume);
    document.addEventListener('visibilitychange', this.visibility);
    document.addEventListener('freeze', this.suspend);
    this.started = true;
  }
  private reconcileHint = () => {
    if (this.closed) return;
    try {
      // Hints may hide private state immediately, but only lock()/IndexedDB may restore it.
      const record = this.coordinator.read();
      if (
        this.usable(record) &&
        (this.snapshot.status === 'full' || this.snapshot.status === 'onboarding')
      )
        return;
      const sameLifecycle =
        this.memory?.fence.lineageId === record.lineageId &&
        this.memory.fence.lifecycleId === record.lifecycleId;
      if (!sameLifecycle || record.phase === 'conflict') {
        this.clear();
        this.unavailable(coordinationFailure('AUTH_STATE_CHANGED'));
      }
    } catch (error) {
      this.clear();
      this.unavailable(error);
    }
    // The existing single flight waits for the writer, reads committed state and adopts its Access.
    if (!this.suspended) void this.bootstrap().catch(() => {});
  };
  private suspend = () => {
    this.suspended = true;
    this.coordinator.setSharing(false);
    // Keep a settled Access privately for resume, but invalidate callbacks/cache and sharing now.
    this.clear(false);
    this.unavailable(coordinationFailure('PAGE_SUSPENDED'));
  };
  private resume = () => {
    this.suspended = false;
    this.coordinator.setSharing(true);
    // A suspended read may still be unwinding. Reconcile after that single flight settles.
    void (this.flight ?? Promise.resolve()).then(this.reconcileHint, this.reconcileHint);
  };
  private visibility = () => {
    // A hidden tab is still live and can share Access. Only pagehide/freeze suspend it.
    if (document.visibilityState === 'visible' && !this.suspended) this.reconcileHint();
  };

  /** Explicit caller precondition: a newly isolated cookie context, never inferred from missing metadata. */
  async initializeFreshContext() {
    this.start();
    await this.coordinator.lock(() => this.coordinator.initializeIsolatedContext());
  }
  private async checkedRecord(): Promise<Fence> {
    let record: Fence;
    try {
      record = this.coordinator.read();
    } catch (error) {
      if (
        !['COORDINATION_RECORD_MISSING', 'COORDINATION_RECORD_INVALID'].includes(
          safeFailure(error).code,
        )
      )
        throw error;
      this.clear();
      return this.coordinator.recover();
    }
    if (record.phase === 'pending' || record.phase === 'uncertain') {
      this.clear();
      return this.coordinator.recover('invalidate');
    }
    return record;
  }
  private usable(record: Fence) {
    return this.memory &&
      sameFence(record, this.memory.fence) &&
      this.memory.deadline > performance.now() + 1000
      ? this.memory
      : undefined;
  }
  bootstrap = (): Promise<void> => this.ensure(false);
  refresh = (): Promise<void> => this.ensure(true);
  private ensure(force: boolean): Promise<void> {
    if (this.flight) return this.flight;
    const original = this.memory?.fence;
    this.flight = (async () => {
      try {
        this.start();
        let conflict: Fence | undefined;
        await this.coordinator.lock(async () => {
          const record = await this.checkedRecord();
          if (record.phase === 'signedOut') {
            this.clear();
            this.publish({ status: 'guest', logout: 'localAbsent' });
            return;
          }
          // A confirmed later explicit sign-in is a new lifecycle, not a replay of logout's Access.
          if (
            this.logoutIntent &&
            this.logoutFence &&
            record.phase === 'ready' &&
            (record.lineageId !== this.logoutFence.lineageId ||
              (record.lifecycleId !== this.logoutFence.lifecycleId &&
                record.revision > this.logoutFence.revision))
          )
            this.logoutIntent = false;
          // Even a locally logged-out tab must reconcile a newer peer logout boundary.
          if (this.logoutIntent) throw coordinationFailure('LOGOUT_PENDING');
          if (record.phase === 'conflict') {
            conflict = record;
            return;
          }
          const mayReuse = !force || !original || !sameFence(original, record);
          let candidate = mayReuse ? this.usable(record) : undefined;
          if (!candidate && mayReuse) candidate = await this.coordinator.peer(record);
          if (candidate) this.memory = candidate;
          else {
            if (record.retryAt !== undefined && record.retryAt > Date.now())
              throw new ApiError('http', 'RATE_LIMIT_EXCEEDED', 429, record.retryAt);
            conflict = await this.credential(record, 'refresh');
          }
        });
        if (conflict) await this.conflictRecovery(conflict);
        if (this.memory && !this.logoutIntent) await this.loadSelf();
      } catch (error) {
        const failure = safeFailure(error);
        if (failure.kind !== 'stale' && this.snapshot.status !== 'guest') {
          if (
            failure.kind === 'coordination' &&
            !['COORDINATION_LOCK_TIMEOUT', 'LOGOUT_PENDING'].includes(failure.code)
          )
            this.clear();
          // A read failure preserves the settled memory Access and ready metadata.
          this.unavailable(failure);
        }
        throw failure;
      }
    })().finally(() => {
      this.flight = undefined;
    });
    return this.flight;
  }
  private async conflictRecovery(conflict: Fence, scope?: 'full'): Promise<void> {
    this.clear();
    this.unavailable(coordinationFailure('REFRESH_CONFLICT'));
    // Shared marker prevents bootstrap from rotating/resetting while we wait outside the lock.
    // Clamp wall-clock anomalies; even a returning tab never starts an unbounded wait.
    const wait = Math.max(0, Math.min(2000, (conflict.retryAt ?? 0) - Date.now()));
    await new Promise<void>((resolve) => window.setTimeout(resolve, wait));
    await this.coordinator.lock(async () => {
      const current = this.coordinator.read();
      if (this.closed || this.suspended || this.logoutIntent) throw staleFailure();
      const sameLifecycle =
        current.lineageId === conflict.lineageId && current.lifecycleId === conflict.lifecycleId;
      if (current.phase === 'ready' && sameLifecycle && current.revision > conflict.revision) {
        const peer = await this.coordinator.peer(current);
        if (peer && (!scope || peer.access.scope === scope)) {
          this.memory = peer;
          return;
        }
        // There is no deliverable result. Never replay the consumed proof to manufacture one.
        await this.isolate(current);
      } else if (sameFence(current, conflict)) {
        await this.isolate(current);
      } else {
        // Logout or a new explicit operation supersedes this attempt; never reset its namespace.
        void (this.flight ?? Promise.resolve()).then(this.reconcileHint, this.reconcileHint);
        throw staleFailure();
      }
      throw new ApiError('http', 'REFRESH_CONFLICT', 409);
    });
  }
  private async isolate(record: Fence) {
    await this.coordinator.finish(record, 'uncertain');
    this.clear();
    await this.coordinator.recover('invalidate');
    this.publish({
      status: 'guest',
      logout: 'localAbsent',
      failure: { kind: 'coordination', code: 'CREDENTIAL_OUTCOME_UNCERTAIN', retryAt: undefined },
    });
  }
  private async credential(
    record: Fence,
    kind: CredentialKind,
    json?: unknown,
    path?: string,
  ): Promise<Fence | undefined> {
    const previous = this.usable(record);
    const pending = await this.coordinator.begin(record, kind);
    this.memory = undefined;
    if (kind !== 'refresh') {
      this.clear();
      this.publish({ status: 'bootstrapping', logout: 'none', credentialOperation: kind });
    }
    const started = performance.now();
    try {
      const response = await this.transport.request(
        path ?? `/auth/${kind === 'verify' ? 'verify-code' : kind}`,
        accessResponseSchema,
        {
          method: 'POST',
          browser: true,
          context: pending.lineageId.replaceAll('-', ''),
          ...(json === undefined ? {} : { json }),
          ...(kind === 'complete' && previous ? { bearer: previous.access.accessToken } : {}),
        },
      );
      if (kind === 'complete' && response.data.scope !== 'full')
        throw new ApiError('protocol', 'UNEXPECTED_SCOPE');
      const deadline = started + response.data.expiresIn * 1000 - 1000;
      const ready = await this.coordinator.finish(pending, 'ready');
      // UI closure does not cancel a mutation; logout/page suspension fences local continuation only.
      if (this.logoutIntent) return;
      this.memory = { access: response.data, fence: ready, deadline };
    } catch (error) {
      const failure = safeFailure(error);
      if (failure.kind === 'stale') throw failure;
      if (
        (kind === 'refresh' || kind === 'complete') &&
        failure.kind === 'http' &&
        failure.status === 409 &&
        failure.code === 'REFRESH_CONFLICT'
      ) {
        return this.coordinator.finish(pending, 'conflict');
      } else if (failure.kind === 'http' && terminal.has(failure.code)) {
        await this.coordinator.finish(pending, 'signedOut');
        this.clear();
        this.publish({
          status: 'guest',
          logout: failure.code === 'SESSION_REVOKED' ? 'confirmedRevoked' : 'localAbsent',
        });
      } else if (failure.kind === 'http' && unchanged.has(failure.code)) {
        const after = await this.coordinator.finish(
          pending,
          previous ? 'ready' : record.phase === 'signedOut' ? 'signedOut' : 'restoreAllowed',
          failure.retryAt ?? Date.now() + 1000,
        );
        if (previous && !this.logoutIntent) this.memory = { ...previous, fence: after };
      } else {
        await this.isolate(pending);
      }
      throw failure;
    }
  }
  private async loadSelf(signal?: AbortSignal, allowRefresh = false) {
    const response = await this.read(
      '/users/me',
      selfResponseSchema,
      signal,
      (result, fence) => {
        if (this.logoutIntent) throw staleFailure();
        if (this.memory?.access.scope === 'full' && result.data.onboardingState !== 'complete')
          throw new ApiError('protocol', 'INCONSISTENT_PROFILE_SCOPE');
        this.selfKey = ['private', fence.lifecycleId, result.data.id, 'self'];
        this.queries.setQueryData(this.selfKey, result.data);
        const scope = this.memory?.access.scope;
        if (!scope) throw staleFailure();
        this.publish({
          status: scope,
          logout: 'none',
          scope,
          userId: result.data.id,
          profileComplete: result.data.onboardingState === 'complete',
        });
      },
      allowRefresh,
    );
    return response.data;
  }
  async readSelf(signal?: AbortSignal) {
    if (!this.memory) await this.ensure(false);
    return this.loadSelf(signal, true);
  }
  getSelf(): SelfProfile | undefined {
    if (this.snapshot.status !== 'full' && this.snapshot.status !== 'onboarding') return undefined;
    return this.selfKey ? this.queries.getQueryData<SelfProfile>(this.selfKey) : undefined;
  }
  private async adoptSameLifecycle(previous: Fence): Promise<boolean> {
    return this.coordinator.lock(async () => {
      const current = await this.checkedRecord();
      if (
        this.logoutIntent ||
        this.suspended ||
        current.phase !== 'ready' ||
        current.lineageId !== previous.lineageId ||
        current.lifecycleId !== previous.lifecycleId ||
        sameFence(current, previous)
      )
        return false;
      const memory = this.usable(current) ?? (await this.coordinator.peer(current));
      if (!memory) return false;
      this.memory = memory;
      return true;
    });
  }
  async read<T>(
    path: string,
    schema: z.ZodType<T>,
    signal?: AbortSignal,
    publish?: (data: T, fence: Fence) => void,
    allowRefresh = true,
    readRetries = 1,
    resyncRetries = 1,
  ): Promise<T> {
    if (!this.memory) throw coordinationFailure('ACCESS_UNAVAILABLE');
    if (allowRefresh && this.memory.deadline <= performance.now() + 1000) await this.ensure(false);
    const startingFence = this.memory.fence;
    const capture = async () => {
      const record = await this.checkedRecord();
      const memory = this.usable(record);
      if (!memory || this.logoutIntent || this.suspended) throw staleFailure();
      return { memory, generation: this.snapshot.generation };
    };
    const captured = await this.coordinator.lock(capture).catch(async (error: unknown) => {
      if (resyncRetries > 0 && safeFailure(error).kind === 'stale' && !signal?.aborted) {
        if (await this.adoptSameLifecycle(startingFence)) {
          resyncRetries--;
          return this.coordinator.lock(capture);
        }
      }
      throw error;
    });
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal?.aborted) cancel();
    signal?.addEventListener('abort', cancel, { once: true });
    this.reads.add(controller);
    try {
      const result = await this.transport.request(path, schema, {
        bearer: captured.memory.access.accessToken,
        signal: controller.signal,
      });
      return await this.coordinator.lock(() => {
        this.coordinator.assert(captured.memory.fence);
        if (
          captured.generation !== this.snapshot.generation ||
          this.logoutIntent ||
          this.suspended ||
          signal?.aborted
        )
          throw staleFailure();
        publish?.(result, captured.memory.fence);
        return result;
      });
    } catch (error) {
      const failure = safeFailure(error);
      const current = await this.coordinator.lock(async () => {
        const latest = this.coordinator.read();
        if (
          !sameFence(latest, captured.memory.fence) &&
          resyncRetries > 0 &&
          (failure.code === 'ACCESS_TOKEN_EXPIRED' ||
            failure.kind === 'stale' ||
            failure.kind === 'cancelled') &&
          latest.phase === 'ready' &&
          latest.lineageId === captured.memory.fence.lineageId &&
          latest.lifecycleId === captured.memory.fence.lifecycleId &&
          !this.logoutIntent &&
          !this.suspended &&
          !signal?.aborted
        )
          return 'newer' as const;
        this.coordinator.assert(captured.memory.fence);
        if (captured.generation !== this.snapshot.generation || this.logoutIntent)
          throw staleFailure();
        if (failure.kind === 'http' && terminal.has(failure.code)) {
          await this.coordinator.finish(captured.memory.fence, 'signedOut');
          this.clear();
          this.publish({
            status: 'guest',
            logout: failure.code === 'SESSION_REVOKED' ? 'confirmedRevoked' : 'localAbsent',
          });
        }
        return 'same' as const;
      });
      if (current === 'newer') {
        if (!(await this.adoptSameLifecycle(captured.memory.fence))) throw staleFailure();
        return this.read(path, schema, signal, publish, false, readRetries, resyncRetries - 1);
      }
      if (current && allowRefresh && failure.code === 'ACCESS_TOKEN_EXPIRED') {
        await this.ensure(true);
        return this.read(path, schema, signal, publish, false);
      }
      if (
        readRetries > 0 &&
        (failure.kind === 'network' || (failure.kind === 'http' && failure.status === 503)) &&
        !signal?.aborted
      ) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 150));
        return this.read(
          path,
          schema,
          signal,
          publish,
          allowRefresh,
          readRetries - 1,
          resyncRetries,
        );
      }
      throw failure;
    } finally {
      this.reads.delete(controller);
      signal?.removeEventListener('abort', cancel);
    }
  }
  async cacheRead<T>(key: string, path: string, schema: z.ZodType<T>, signal?: AbortSignal) {
    return this.read(path, schema, signal, (data, fence) => {
      this.queries.setQueryData(['private', fence.lifecycleId, this.snapshot.userId, key], data);
    });
  }
  async write<T>(path: string, schema: z.ZodType<T>, options: RequestOptions): Promise<T> {
    await this.ensure(false);
    return this.coordinator.lock(async () => {
      const record = await this.checkedRecord(),
        memory = this.usable(record);
      if (!memory || this.logoutIntent) throw coordinationFailure('ACCESS_UNAVAILABLE');
      // Ordinary Bearer writes never rotate credentials or enter Query mutation caches.
      const data = await this.transport.request(path, schema, {
        ...options,
        bearer: memory.access.accessToken,
      });
      this.coordinator.assert(record);
      await this.queries.invalidateQueries({
        queryKey: ['private', record.lifecycleId],
        refetchType: 'none',
      });
      return data;
    });
  }
  async requestCode(email: string) {
    this.start();
    await this.coordinator.lock(async () => await this.checkedRecord());
    return (
      await this.transport.request('/auth/request-code', challengeResponseSchema, {
        method: 'POST',
        browser: true,
        json: { email: email.trim().toLowerCase() },
      })
    ).data;
  }
  async resendCode(challengeId: string) {
    return (
      await this.transport.request('/auth/resend-code', challengeResponseSchema, {
        method: 'POST',
        browser: true,
        json: { challengeId },
      })
    ).data;
  }
  async verify(challengeId: string, code: string) {
    this.start();
    // If issuance succeeded but GET self failed, retry the read rather than consume OTP again.
    if (
      this.memory?.fence.kind === 'verify' &&
      this.snapshot.status === 'temporarilyUnavailable' &&
      this.snapshot.failure?.kind !== 'coordination'
    ) {
      await this.loadSelf();
      return;
    }
    this.logoutIntent = false;
    try {
      const intentFence = this.coordinator.read();
      await this.coordinator.lock(async () => {
        this.coordinator.assert(intentFence);
        if (this.logoutIntent) throw staleFailure();
        const record = await this.checkedRecord();
        await this.credential(record, 'verify', { challengeId, code });
      });
      await this.loadSelf();
    } catch (error) {
      if (safeFailure(error).kind !== 'stale' && this.snapshot.status !== 'guest')
        this.unavailable(error);
      throw error;
    }
  }
  async complete(input: { firstName?: string; lastName?: string | null } = {}) {
    await this.ensure(false);
    let conflict: Fence | undefined;
    await this.coordinator
      .lock(async () => {
        const record = await this.checkedRecord(),
          memory = this.usable(record),
          profile = this.getSelf();
        if (!memory || memory.access.scope !== 'onboarding' || !profile)
          throw coordinationFailure('ONBOARDING_SESSION_REQUIRED');
        const body = completionSchema.parse(profile.onboardingState === 'complete' ? {} : input);
        if (profile.onboardingState === 'incomplete' && !body.firstName)
          throw new ApiError('protocol', 'FIRST_NAME_REQUIRED');
        conflict = await this.credential(record, 'complete', body, '/users/me/complete-onboarding');
      })
      .then(async () => {
        if (conflict) await this.conflictRecovery(conflict, 'full');
      })
      .catch((error: unknown) => {
        if (safeFailure(error).kind !== 'stale' && this.snapshot.status !== 'guest')
          this.unavailable(error);
        throw error;
      });
    await this.loadSelf().catch((error: unknown) => {
      if (safeFailure(error).kind !== 'stale' && this.snapshot.status !== 'guest')
        this.unavailable(error);
      throw error;
    });
  }
  async logout() {
    this.logoutIntent = true;
    this.logoutFence = undefined;
    this.clear();
    this.publish({ status: 'temporarilyUnavailable', logout: 'uncertain' });
    try {
      this.start();
      await this.coordinator.lock(async () => {
        const record = await this.checkedRecord();
        const pending = await this.coordinator.begin(record, 'logout');
        this.logoutFence = pending;
        try {
          await this.transport.request('/auth/logout', emptyResponseSchema, {
            method: 'POST',
            browser: true,
            context: pending.lineageId.replaceAll('-', ''),
          });
          this.logoutFence = await this.coordinator.finish(pending, 'signedOut');
          this.publish({ status: 'guest', logout: 'cleanupAcknowledged' });
        } catch (error) {
          await this.coordinator.finish(pending, 'uncertain');
          throw error;
        }
      });
    } catch (error) {
      this.unavailable(error, 'uncertain');
      throw error;
    }
  }
  async selfRevoke() {
    await this.ensure(false);
    await this.coordinator.lock(async () => {
      const record = await this.checkedRecord(),
        memory = this.usable(record);
      if (!memory) throw coordinationFailure('ACCESS_UNAVAILABLE');
      const list = await this.transport.request('/sessions', sessionsResponseSchema, {
        bearer: memory.access.accessToken,
      });
      const id = list.data.currentSessionId;
      const pending = await this.coordinator.begin(record, 'selfRevoke');
      this.logoutIntent = true;
      this.logoutFence = pending;
      this.clear();
      try {
        await this.transport.request(`/sessions/${id}`, emptyResponseSchema, {
          method: 'DELETE',
          bearer: memory.access.accessToken,
          browser: true,
          context: pending.lineageId.replaceAll('-', ''),
        });
        this.logoutFence = await this.coordinator.finish(pending, 'signedOut');
        this.publish({ status: 'guest', logout: 'confirmedRevoked' });
      } catch (error) {
        await this.coordinator.finish(pending, 'uncertain');
        this.unavailable(error, 'uncertain');
        throw error;
      }
    });
  }
  async revokeOtherSession(id: string) {
    await this.ensure(false);
    await this.coordinator.lock(async () => {
      const record = await this.checkedRecord(),
        memory = this.usable(record);
      if (!memory || this.logoutIntent) throw coordinationFailure('ACCESS_UNAVAILABLE');
      const list = await this.transport.request('/sessions', sessionsResponseSchema, {
        bearer: memory.access.accessToken,
      });
      if (id === list.data.currentSessionId) throw coordinationFailure('USE_SELF_REVOKE');
      await this.transport.request(`/sessions/${id}`, emptyResponseSchema, {
        method: 'DELETE',
        bearer: memory.access.accessToken,
      });
      this.coordinator.assert(record);
      this.queries.removeQueries({
        predicate: (query) => query.queryKey[0] === 'private' && query.queryKey[3] === 'sessions',
      });
    });
  }
  dispose() {
    this.closed = true;
    this.clear();
    this.coordinator.dispose();
    this.listeners.clear();
    window.removeEventListener('pagehide', this.suspend);
    window.removeEventListener('pageshow', this.resume);
    document.removeEventListener('visibilitychange', this.visibility);
    document.removeEventListener('freeze', this.suspend);
  }
}
