/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies demo lifecycle invariants and shared auth controller races with synthetic fixtures.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { AuthFlow } from '../../features/auth/AuthFlow';
import type { AuthAdapter, Challenge, VerifiedIdentity } from '../../features/auth/auth.types';
import { createDemoAuthAdapter } from './demoAuthAdapter';
const email = 'review@campus.example.test';
const identity: VerifiedIdentity = { email, institution: 'Demo University', complete: false };
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
async function settle<T>(promise: Promise<T>) {
  await vi.advanceTimersByTimeAsync(350);
  return promise;
}

test('resend retains expiry and wrong attempts; repeat request never resets challenge', async () => {
  vi.useFakeTimers();
  const auth = createDemoAuthAdapter();
  const first = await settle(auth.adapter.request(email));
  const again = await settle(auth.adapter.request(email));
  expect(again.challengeId).toBe(first.challengeId);
  expect(again.expiresAt).toBe(first.expiresAt);
  for (let i = 0; i < 4; i++) {
    const bad = expect(auth.adapter.verify(first.challengeId, '111111')).rejects.toMatchObject({
      problem: { kind: 'invalid' },
    });
    await vi.advanceTimersByTimeAsync(350);
    await bad;
  }
  auth.advance(60_000);
  const resent = await settle(auth.adapter.resend(first.challengeId));
  expect(resent.expiresAt).toBe(first.expiresAt);
  const locked = expect(auth.adapter.verify(first.challengeId, '111111')).rejects.toMatchObject({
    problem: { kind: 'locked' },
  });
  await vi.advanceTimersByTimeAsync(350);
  await locked;
  const blocked = expect(auth.adapter.request(email)).rejects.toMatchObject({
    problem: { kind: 'locked' },
  });
  await vi.advanceTimersByTimeAsync(350);
  await blocked;
  auth.advance(300_000);
  expect((await settle(auth.adapter.request(email))).challengeId).not.toBe(first.challengeId);
});

test('expiry, cooldown and resend limit remain distinct', async () => {
  vi.useFakeTimers();
  const auth = createDemoAuthAdapter();
  const first = await settle(auth.adapter.request(email));
  const cooldown = expect(auth.adapter.resend(first.challengeId)).rejects.toMatchObject({
    problem: { kind: 'rateLimit' },
  });
  await vi.advanceTimersByTimeAsync(350);
  await cooldown;
  for (let i = 0; i < 3; i++) {
    auth.advance(60_000);
    await settle(auth.adapter.resend(first.challengeId));
  }
  auth.advance(60_000);
  const limit = expect(auth.adapter.resend(first.challengeId)).rejects.toMatchObject({
    problem: { kind: 'rateLimit' },
  });
  await vi.advanceTimersByTimeAsync(350);
  await limit;
  auth.advance(600_000);
  const expired = expect(auth.adapter.verify(first.challengeId, '012345')).rejects.toMatchObject({
    problem: { kind: 'expired' },
  });
  await vi.advanceTimersByTimeAsync(350);
  await expired;
});

test('verification is single use and completion retains avatar until reset', async () => {
  vi.useFakeTimers();
  const auth = createDemoAuthAdapter();
  const create = vi.fn(() => 'blob:session-avatar');
  const revoke = vi.fn();
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }));
  const challenge = await settle(auth.adapter.request(email));
  expect((await settle(auth.adapter.verify(challenge.challengeId, '012345'))).complete).toBe(false);
  const reused = expect(auth.adapter.verify(challenge.challengeId, '012345')).rejects.toMatchObject(
    { problem: { kind: 'invalid' } },
  );
  await vi.advanceTimersByTimeAsync(350);
  await reused;
  const file = new File(['image'], 'avatar.png', { type: 'image/png' });
  const profile = await settle(
    auth.adapter.complete({ firstName: 'Review', lastName: '', avatar: file }),
  );
  expect(profile.avatarUrl).toBe('blob:session-avatar');
  expect(auth.adapter.currentIdentity?.()?.avatarUrl).toBe('blob:session-avatar');
  expect(revoke).not.toHaveBeenCalled();
  auth.reset();
  expect(revoke).toHaveBeenCalledWith('blob:session-avatar');
});

test('reset invalidates in-flight demo operations', async () => {
  vi.useFakeTimers();
  const auth = createDemoAuthAdapter();
  const request = expect(auth.adapter.request(email)).rejects.toMatchObject({
    problem: { kind: 'unavailable' },
  });
  auth.reset();
  await vi.advanceTimersByTimeAsync(350);
  await request;
  expect(auth.adapter.currentIdentity?.()).toBeUndefined();
});

test.each(['inactive', 'sessionLimit'] as const)(
  '%s scenario is neutral until proof',
  async (scenario) => {
    vi.useFakeTimers();
    const auth = createDemoAuthAdapter();
    auth.select(scenario);
    const challenge = await settle(auth.adapter.request(email));
    const denied = expect(
      auth.adapter.verify(challenge.challengeId, '012345'),
    ).rejects.toMatchObject({ problem: { kind: 'rejected' } });
    await vi.advanceTimersByTimeAsync(350);
    await denied;
  },
);

function controlledAdapter() {
  let finishRequest: (challenge: Challenge) => void = () => {};
  let finishVerify: (result: VerifiedIdentity) => void = () => {};
  let finishComplete: (result: VerifiedIdentity) => void = () => {};
  const adapter: AuthAdapter = {
    now: () => Date.now(),
    request: vi.fn(
      () =>
        new Promise<Challenge>((resolve) => {
          finishRequest = resolve;
        }),
    ),
    resend: vi.fn(),
    verify: vi.fn(
      () =>
        new Promise<VerifiedIdentity>((resolve) => {
          finishVerify = resolve;
        }),
    ),
    complete: vi.fn(
      () =>
        new Promise<VerifiedIdentity>((resolve) => {
          finishComplete = resolve;
        }),
    ),
  };
  return {
    adapter,
    finishRequest: () =>
      finishRequest({
        challengeId: 'controlled',
        expiresAt: Date.now() + 600_000,
        resendAvailableAt: Date.now() + 60_000,
      }),
    finishVerify: (complete = false) => finishVerify({ ...identity, complete }),
    finishComplete: () => finishComplete({ ...identity, firstName: 'Review', complete: true }),
  };
}

test('duplicate submits are suppressed; closed flow ignores late verification', async () => {
  const api = controlledAdapter();
  const done = vi.fn();
  const view = render(<AuthFlow adapter={api.adapter} onComplete={done} />);
  fireEvent.change(screen.getByLabelText('Student email'), { target: { value: email } });
  const form = screen.getByRole<HTMLButtonElement>('button', { name: 'Continue' }).closest('form');
  if (!form) throw new Error('Missing form');
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(api.adapter.request).toHaveBeenCalledTimes(1);
  await act(() => {
    api.finishRequest();
    return Promise.resolve();
  });
  fireEvent.change(screen.getByLabelText<HTMLInputElement>('Digit 1'), {
    target: { value: '012345' },
  });
  fireEvent.click(screen.getByRole<HTMLButtonElement>('button', { name: 'Verify' }));
  view.unmount();
  await act(() => {
    api.finishVerify(true);
    return Promise.resolve();
  });
  expect(done).not.toHaveBeenCalled();
});

test('Change email ignores stale verification and permits a fresh request', async () => {
  const api = controlledAdapter();
  render(<AuthFlow adapter={api.adapter} onComplete={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Student email'), { target: { value: email } });
  fireEvent.click(screen.getByRole<HTMLButtonElement>('button', { name: 'Continue' }));
  await act(() => {
    api.finishRequest();
    return Promise.resolve();
  });
  fireEvent.change(screen.getByLabelText<HTMLInputElement>('Digit 1'), {
    target: { value: '012345' },
  });
  fireEvent.click(screen.getByRole<HTMLButtonElement>('button', { name: 'Verify' }));
  fireEvent.click(screen.getByRole<HTMLButtonElement>('button', { name: 'Change email' }));
  await act(() => {
    api.finishVerify();
    return Promise.resolve();
  });
  expect(screen.getByLabelText('Student email')).toBeTruthy();
  expect(screen.queryByLabelText('First name')).toBeNull();
});

test('page flow supports paste, keyboard edits, required name and optional photo/name', async () => {
  const user = userEvent.setup();
  const done = vi.fn();
  const auth = createDemoAuthAdapter();
  render(<AuthFlow adapter={auth.adapter} onComplete={done} />);
  await user.type(screen.getByLabelText('Student email'), email);
  await user.click(screen.getByRole<HTMLButtonElement>('button', { name: 'Continue' }));
  await screen.findByLabelText('Digit 1');
  await user.click(screen.getByLabelText('Digit 3'));
  await user.paste('012345');
  expect(screen.getByLabelText<HTMLInputElement>('Digit 1').value).toBe('0');
  await user.keyboard('{ArrowLeft}{Backspace}');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Verify' }).disabled).toBe(true);
  await user.click(screen.getByLabelText<HTMLInputElement>('Digit 1'));
  await user.paste('012345');
  await user.click(screen.getByRole<HTMLButtonElement>('button', { name: 'Verify' }));
  await screen.findByLabelText('First name');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Join Unicon' }).disabled).toBe(
    true,
  );
  await user.type(screen.getByLabelText('First name'), 'Review');
  await user.click(screen.getByRole<HTMLButtonElement>('button', { name: 'Join Unicon' }));
  await waitFor(() =>
    expect(done).toHaveBeenCalledWith(
      expect.objectContaining({ firstName: 'Review', complete: true }),
    ),
  );
});

test('unavailable production flow cannot submit or issue credentials', () => {
  render(<AuthFlow adapter={undefined} onComplete={vi.fn()} />);
  expect(screen.getByRole('status').textContent).toContain('not available');
  expect(screen.getByLabelText<HTMLInputElement>('Student email').disabled).toBe(true);
});

test('incomplete verified identity resumes setup when presentation reopens', async () => {
  vi.useFakeTimers();
  const auth = createDemoAuthAdapter();
  const challenge = await settle(auth.adapter.request(email));
  await settle(auth.adapter.verify(challenge.challengeId, '012345'));
  render(<AuthFlow adapter={auth.adapter} onComplete={vi.fn()} />);
  expect(screen.getByLabelText('First name')).toBeTruthy();
  expect(screen.queryByLabelText('Student email')).toBeNull();
});

test('temporary rate limit recovers independently of OTP expiry', async () => {
  vi.useFakeTimers();
  const auth = createDemoAuthAdapter();
  auth.select('rateLimit');
  const limited = expect(auth.adapter.request(email)).rejects.toMatchObject({
    problem: { kind: 'rateLimit' },
  });
  await vi.advanceTimersByTimeAsync(350);
  await limited;
  auth.advance(30_000);
  const challenge = await settle(auth.adapter.request(email));
  expect(challenge.expiresAt - auth.adapter.now()).toBe(600_000);
});

test('closing during profile save ignores completion and fences duplicate saves', async () => {
  const api = controlledAdapter();
  const done = vi.fn();
  const view = render(<AuthFlow adapter={api.adapter} onComplete={done} />);
  fireEvent.change(screen.getByLabelText('Student email'), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await act(() => {
    api.finishRequest();
    return Promise.resolve();
  });
  fireEvent.change(screen.getByLabelText('Digit 1'), { target: { value: '012345' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
  await act(() => {
    api.finishVerify();
    return Promise.resolve();
  });
  fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'Review' } });
  const form = screen.getByRole('button', { name: 'Join Unicon' }).closest('form');
  if (!form) throw new Error('Missing profile form');
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(api.adapter.complete).toHaveBeenCalledTimes(1);
  view.unmount();
  await act(() => {
    api.finishComplete();
    return Promise.resolve();
  });
  expect(done).not.toHaveBeenCalled();
});
