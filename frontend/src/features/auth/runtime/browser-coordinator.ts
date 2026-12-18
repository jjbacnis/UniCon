/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Serializes browser credential operations and shares Access only through correlated memory replies.
 */
import { z } from 'zod';
import { ApiError, coordinationFailure, staleFailure } from '../../../api/api-error';
import { accessSchema, type Access } from '../api/auth.contracts';

const uuid = z.uuid();
export const fenceSchema = z
  .strictObject({
    version: z.literal(2),
    lineageId: uuid,
    revision: z
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER - 1),
    lifecycleId: uuid,
    phase: z.enum(['restoreAllowed', 'pending', 'ready', 'conflict', 'uncertain', 'signedOut']),
    retryAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    operationId: uuid,
    ownerId: uuid,
    kind: z.enum([
      'initialize',
      'refresh',
      'verify',
      'complete',
      'logout',
      'selfRevoke',
      'invalidate',
    ]),
    accessId: uuid.nullable(),
  })
  .refine((record) => (record.phase === 'ready') === (record.accessId !== null))
  .refine((record) => record.phase !== 'conflict' || record.retryAt !== undefined);
export type Fence = z.infer<typeof fenceSchema>;
export type CredentialKind = 'refresh' | 'verify' | 'complete' | 'logout' | 'selfRevoke';
const stampSchema = fenceSchema;
const common = { version: z.literal(1), sender: uuid, messageId: uuid, stamp: stampSchema };
const messageSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...common, type: z.literal('changed') }),
  z.strictObject({ ...common, type: z.literal('request'), nonce: uuid }),
  z.strictObject({
    ...common,
    type: z.literal('reply'),
    nonce: uuid,
    target: uuid,
    access: accessSchema,
    remainingMs: z.number().positive().max(900000),
  }),
]);
export type MemoryAccess = { access: Access; fence: Fence; deadline: number };
export const sameFence = (left: Fence, right: Fence) =>
  left.lineageId === right.lineageId &&
  left.revision === right.revision &&
  left.lifecycleId === right.lifecycleId &&
  left.phase === right.phase &&
  left.operationId === right.operationId &&
  left.accessId === right.accessId &&
  left.retryAt === right.retryAt;

export class BrowserCoordinator {
  readonly instanceId = typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : '';
  readonly key: string;
  readonly channelName: string;
  private channel: BroadcastChannel | undefined;
  private lineage: string | undefined;
  private sharing = true;
  private disposed = false;
  private holding = false;
  private lockedRecord: Fence | undefined;
  private databasePromise: Promise<IDBDatabase> | undefined;
  private channelFailed = false;
  private lastRevision = -1;
  private seen = new Set<string>();
  private pendingReply:
    | { nonce: string; fence: Fence; start: number; accept: (access: MemoryAccess) => void }
    | undefined;
  private getMemory: () => MemoryAccess | undefined = () => undefined;
  private onChange: () => void = () => {};
  constructor(base: string) {
    this.key = `unicon.auth.v1:${new URL(base, window.location.origin).href}`;
    this.channelName = this.key;
  }
  start(getMemory: () => MemoryAccess | undefined, onChange: () => void) {
    if (this.disposed) throw coordinationFailure('COORDINATOR_CLOSED');
    this.getMemory = getMemory;
    this.onChange = onChange;
    if (this.channel) return;
    if (!this.instanceId || !navigator.locks || typeof BroadcastChannel === 'undefined')
      throw coordinationFailure('COORDINATION_UNSUPPORTED');
    try {
      this.channel = new BroadcastChannel(this.channelName);
      this.channel.onmessage = (event: MessageEvent<unknown>) => this.receive(event.data);
      this.channel.onmessageerror = () => {
        this.channelFailed = true;
        this.onChange();
      };
      window.addEventListener('storage', this.storageChanged);
    } catch {
      throw coordinationFailure('COORDINATION_UNAVAILABLE');
    }
  }
  private storageChanged = (event: StorageEvent) => {
    if (event.key === this.key || event.key === null) this.onChange();
  };
  private database(): Promise<IDBDatabase> {
    this.databasePromise ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('unicon-auth-coordination', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('fences');
      request.onerror = request.onblocked = () =>
        reject(coordinationFailure('COORDINATION_STORAGE_UNAVAILABLE'));
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
    });
    return this.databasePromise;
  }
  private async storage(record?: Fence): Promise<unknown> {
    try {
      const database = await this.database();
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction('fences', record ? 'readwrite' : 'readonly');
        const store = transaction.objectStore('fences');
        const request = record ? store.put(record, this.key) : store.get(this.key);
        let result: unknown;
        request.onsuccess = () => {
          result = request.result;
        };
        transaction.oncomplete = () => resolve(result);
        transaction.onabort = transaction.onerror = () =>
          reject(coordinationFailure('COORDINATION_STORAGE_UNAVAILABLE'));
      });
    } catch {
      throw coordinationFailure('COORDINATION_STORAGE_UNAVAILABLE');
    }
  }
  read(): Fence {
    if (this.channelFailed) throw coordinationFailure('COORDINATION_CHANNEL_UNAVAILABLE');
    try {
      let value: unknown = this.lockedRecord;
      if (!this.holding) {
        const raw = localStorage.getItem(this.key);
        if (raw === null) throw coordinationFailure('COORDINATION_RECORD_MISSING');
        if (raw.length > 2048) throw coordinationFailure('COORDINATION_RECORD_INVALID');
        value = JSON.parse(raw) as unknown;
      } else if (value === undefined) throw coordinationFailure('COORDINATION_RECORD_MISSING');
      const record = fenceSchema.safeParse(value);
      if (!record.success) throw coordinationFailure('COORDINATION_RECORD_INVALID');
      if (this.lineage === record.data.lineageId && record.data.revision < this.lastRevision)
        throw coordinationFailure('COORDINATION_REVISION_ROLLBACK');
      this.lineage = record.data.lineageId;
      this.lastRevision = record.data.revision;
      return record.data;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw coordinationFailure('COORDINATION_STORAGE_UNAVAILABLE');
    }
  }
  async lock<T>(work: () => Promise<T> | T): Promise<T> {
    if (!this.channel || this.disposed || !navigator.locks)
      throw coordinationFailure('COORDINATION_UNSUPPORTED');
    const waiting = new AbortController();
    const timer = window.setTimeout(() => waiting.abort(), 3000);
    try {
      return await navigator.locks.request(
        this.key,
        { mode: 'exclusive', signal: waiting.signal },
        async () => {
          window.clearTimeout(timer);
          try {
            if (this.disposed) throw coordinationFailure('COORDINATOR_CLOSED');
            const parsed = fenceSchema.safeParse(await this.storage());
            this.lockedRecord = parsed.success ? parsed.data : undefined;
            if (parsed.success) {
              // LocalStorage is a hint, never the authority at a lock handoff.
              try {
                localStorage.setItem(this.key, JSON.stringify(parsed.data));
              } catch {
                throw coordinationFailure('COORDINATION_STORAGE_UNAVAILABLE');
              }
            }
            this.holding = true;
            return await work();
          } finally {
            this.holding = false;
            this.lockedRecord = undefined;
          }
        },
      );
    } catch (error) {
      if (waiting.signal.aborted) throw coordinationFailure('COORDINATION_LOCK_TIMEOUT');
      throw error;
    } finally {
      window.clearTimeout(timer);
    }
  }
  // Caller holds the lock. This is an explicit precondition, not a claim inferred from missing data.
  async initializeIsolatedContext(): Promise<Fence> {
    try {
      if (localStorage.getItem(this.key) !== null || this.lineage)
        throw coordinationFailure('COORDINATION_ALREADY_INITIALIZED');
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw coordinationFailure('COORDINATION_STORAGE_UNAVAILABLE');
    }
    const record: Fence = {
      version: 2,
      lineageId: crypto.randomUUID(),
      revision: 0,
      lifecycleId: crypto.randomUUID(),
      phase: 'restoreAllowed',
      operationId: crypto.randomUUID(),
      ownerId: this.instanceId,
      kind: 'initialize',
      accessId: null,
    };
    await this.write(record);
    this.lineage = record.lineageId;
    return record;
  }
  async recover(kind: 'initialize' | 'invalidate' = 'initialize'): Promise<Fence> {
    if (!this.holding) throw coordinationFailure('COORDINATION_LOCK_REQUIRED');
    try {
      const current = this.read();
      if (!['pending', 'uncertain', 'conflict'].includes(current.phase))
        throw coordinationFailure('COORDINATION_RECOVERY_NOT_REQUIRED');
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        !['COORDINATION_RECORD_MISSING', 'COORDINATION_RECORD_INVALID'].includes(error.code)
      )
        throw error;
    }
    // Replace only the cookie namespace. No prior credential operation is replayed.
    const record: Fence = {
      version: 2,
      lineageId: crypto.randomUUID(),
      revision: 0,
      lifecycleId: crypto.randomUUID(),
      phase: 'signedOut',
      operationId: crypto.randomUUID(),
      ownerId: this.instanceId,
      kind,
      accessId: null,
    };
    await this.write(record);
    this.lineage = record.lineageId;
    this.lastRevision = 0;
    return record;
  }
  private async write(record: Fence) {
    if (!this.holding || this.disposed) throw coordinationFailure('COORDINATION_LOCK_REQUIRED');
    try {
      await this.storage(fenceSchema.parse(record));
      localStorage.setItem(this.key, JSON.stringify(record));
      this.lockedRecord = record;
    } catch {
      throw coordinationFailure('COORDINATION_STORAGE_UNAVAILABLE');
    }
    this.send({
      version: 1,
      type: 'changed',
      sender: this.instanceId,
      messageId: crypto.randomUUID(),
      stamp: record,
    });
  }
  async begin(record: Fence, kind: CredentialKind): Promise<Fence> {
    this.assert(record);
    if (record.revision >= Number.MAX_SAFE_INTEGER - 2)
      throw coordinationFailure('COORDINATION_REVISION_EXHAUSTED');
    const pending: Fence = {
      ...record,
      revision: record.revision + 1,
      operationId: crypto.randomUUID(),
      ownerId: this.instanceId,
      kind,
      phase: 'pending',
      accessId: null,
      lifecycleId: kind === 'refresh' ? record.lifecycleId : crypto.randomUUID(),
    };
    delete pending.retryAt;
    await this.write(pending);
    return pending;
  }
  async finish(
    record: Fence,
    phase: 'ready' | 'uncertain' | 'signedOut' | 'restoreAllowed' | 'conflict',
    retryAt?: number,
  ): Promise<Fence> {
    this.assert(record);
    const result: Fence = {
      ...record,
      phase,
      accessId: phase === 'ready' ? crypto.randomUUID() : null,
      lifecycleId:
        phase === 'uncertain' || phase === 'signedOut' ? crypto.randomUUID() : record.lifecycleId,
    };
    delete result.retryAt;
    // Coordination/backoff only: this deadline never grants Access or permission to rotate.
    if (phase === 'conflict') result.retryAt = Date.now() + 2000;
    else if (retryAt !== undefined) result.retryAt = retryAt;
    await this.write(result);
    return result;
  }
  assert(record: Fence) {
    if (!sameFence(this.read(), record)) throw staleFailure();
  }
  async peer(record: Fence): Promise<MemoryAccess | undefined> {
    if (record.phase !== 'ready') return undefined;
    const nonce = crypto.randomUUID();
    try {
      return await new Promise<MemoryAccess | undefined>((resolve) => {
        const timer = window.setTimeout(() => resolve(undefined), 250);
        this.pendingReply = {
          nonce,
          fence: record,
          start: performance.now(),
          accept: (access) => {
            window.clearTimeout(timer);
            resolve(access);
          },
        };
        this.send({
          version: 1,
          type: 'request',
          sender: this.instanceId,
          messageId: crypto.randomUUID(),
          stamp: record,
          nonce,
        });
      });
    } finally {
      this.pendingReply = undefined;
    }
  }
  private send(message: z.infer<typeof messageSchema>) {
    try {
      if (!this.channel) throw new Error();
      this.channel.postMessage(message);
    } catch {
      this.channelFailed = true;
      throw coordinationFailure('COORDINATION_CHANNEL_UNAVAILABLE');
    }
  }
  private receive(raw: unknown) {
    const parsed = messageSchema.safeParse(raw);
    if (!parsed.success) return;
    const message = parsed.data;
    if (message.sender === this.instanceId || this.seen.has(message.messageId)) return;
    this.seen.add(message.messageId);
    if (this.seen.size > 128) {
      const first = this.seen.values().next().value;
      if (first) this.seen.delete(first);
    }
    try {
      const record = this.read();
      if (message.type === 'changed') {
        this.onChange();
        return;
      }
      if (!sameFence(record, message.stamp) || record.phase !== 'ready') return;
      if (message.type === 'request') {
        const memory = this.getMemory();
        if (!this.sharing || !memory || !sameFence(memory.fence, record)) return;
        const remainingMs = memory.deadline - performance.now();
        if (remainingMs <= 1000) return;
        this.send({
          version: 1,
          type: 'reply',
          sender: this.instanceId,
          messageId: crypto.randomUUID(),
          stamp: record,
          nonce: message.nonce,
          target: message.sender,
          access: memory.access,
          remainingMs,
        });
      } else {
        const pending = this.pendingReply;
        if (
          !pending ||
          message.target !== this.instanceId ||
          message.nonce !== pending.nonce ||
          !sameFence(pending.fence, record)
        )
          return;
        // Subtract the entire handshake duration, so transit cannot restart the sender lifetime.
        const remaining =
          Math.min(message.remainingMs, message.access.expiresIn * 1000) -
          (performance.now() - pending.start) -
          1000;
        if (remaining > 0)
          pending.accept({
            access: message.access,
            fence: record,
            deadline: performance.now() + remaining,
          });
      }
    } catch {
      this.onChange();
    }
  }
  setSharing(enabled: boolean) {
    this.sharing = enabled;
  }
  dispose() {
    this.disposed = true;
    this.channel?.close();
    this.channel = undefined;
    void this.databasePromise?.then(
      (database) => database.close(),
      () => {},
    );
    this.pendingReply = undefined;
    this.seen.clear();
    window.removeEventListener('storage', this.storageChanged);
  }
}
