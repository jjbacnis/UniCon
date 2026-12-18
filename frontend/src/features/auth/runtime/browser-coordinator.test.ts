/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Unit-checks strict peer correlation and metadata failures; API mocks are not cross-tab evidence.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { BrowserCoordinator, type Fence } from './browser-coordinator';
import { accessFixture, mockCoordination } from './test-fixtures';
const coordinators: BrowserCoordinator[] = [];
beforeEach(mockCoordination);
afterEach(() => {
  coordinators.splice(0).forEach((coordinator) => coordinator.dispose());
  vi.restoreAllMocks();
});
function coordinator() {
  const value = new BrowserCoordinator('/api');
  coordinators.push(value);
  value.start(
    () => undefined,
    () => {},
  );
  return value;
}
async function ready(value: BrowserCoordinator) {
  return value.lock(async () => {
    const initial = await value.initializeIsolatedContext();
    return value.finish(await value.begin(initial, 'refresh'), 'ready');
  });
}
test.each(['nonce', 'target', 'lineage', 'revision', 'accessId', 'duplicate'])(
  'rejects mismatched/late peer %s replies',
  async (fault) => {
    const value = coordinator(),
      stamp = await ready(value);
    const attacker = new BroadcastChannel(value.channelName);
    attacker.onmessage = (event: MessageEvent<unknown>) => {
      const request = event.data;
      if (
        typeof request !== 'object' ||
        request === null ||
        !('type' in request) ||
        request.type !== 'request' ||
        !('nonce' in request)
      )
        return;
      const badStamp: Fence = {
        ...stamp,
        ...(fault === 'lineage' ? { lineageId: crypto.randomUUID() } : {}),
        ...(fault === 'revision' ? { revision: stamp.revision + 1 } : {}),
        ...(fault === 'accessId' ? { accessId: crypto.randomUUID() } : {}),
      };
      const reply = {
        version: 1,
        type: 'reply',
        sender: crypto.randomUUID(),
        messageId: crypto.randomUUID(),
        stamp: badStamp,
        nonce: fault === 'nonce' ? crypto.randomUUID() : request.nonce,
        target: fault === 'target' ? crypto.randomUUID() : value.instanceId,
        access: accessFixture(),
        remainingMs: 5000,
      };
      if (fault === 'duplicate') {
        reply.nonce = crypto.randomUUID();
        attacker.postMessage(reply);
        reply.nonce = request.nonce;
      }
      attacker.postMessage(reply);
    };
    try {
      expect(await value.lock(() => value.peer(stamp))).toBeUndefined();
    } finally {
      attacker.close();
    }
  },
);
test('accepted peer lifetime subtracts elapsed handshake, never restarting expiresIn', async () => {
  const value = coordinator(),
    stamp = await ready(value),
    peer = new BroadcastChannel(value.channelName);
  peer.onmessage = (event: MessageEvent<unknown>) => {
    const request = event.data;
    if (typeof request !== 'object' || request === null || !('nonce' in request)) return;
    peer.postMessage({
      version: 1,
      type: 'reply',
      sender: crypto.randomUUID(),
      messageId: crypto.randomUUID(),
      stamp,
      nonce: request.nonce,
      target: value.instanceId,
      access: accessFixture(),
      remainingMs: 5000,
    });
  };
  const result = await value.lock(() => value.peer(stamp));
  expect(result).toBeDefined();
  expect((result?.deadline ?? 0) - performance.now()).toBeLessThan(4001);
  peer.close();
});
test('storage write failure, unsupported APIs and revision exhaustion fail before dispatch', async () => {
  const value = coordinator(),
    stamp = await ready(value);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Denied', 'SecurityError');
  });
  await expect(value.lock(() => value.begin(stamp, 'refresh'))).rejects.toMatchObject({
    code: 'COORDINATION_STORAGE_UNAVAILABLE',
  });
  vi.restoreAllMocks();
  const database = await new Promise<IDBDatabase>((resolve) => {
    const request = indexedDB.open('unicon-auth-coordination', 1);
    request.onsuccess = () => resolve(request.result);
  });
  await new Promise<void>((resolve) => {
    const transaction = database.transaction('fences', 'readwrite');
    transaction
      .objectStore('fences')
      .put({ ...stamp, revision: Number.MAX_SAFE_INTEGER - 2 }, value.key);
    transaction.oncomplete = () => resolve();
  });
  await expect(value.lock(() => value.begin(value.read(), 'refresh'))).rejects.toMatchObject({
    code: 'COORDINATION_REVISION_EXHAUSTED',
  });
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  expect(() =>
    new BrowserCoordinator('/other-api').start(
      () => undefined,
      () => {},
    ),
  ).toThrow('COORDINATION_UNSUPPORTED');
});
