/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Isolated memory-only demo authentication; no credentials or network requests.
 */

import { AuthFlowError } from '../../features/auth/auth.types';
import type {
  AuthAdapter,
  Challenge,
  VerifiedIdentity,
  AuthProblem,
} from '../../features/auth/auth.types';
export type DemoScenario =
  | 'new'
  | 'returning'
  | 'incomplete'
  | 'inactive'
  | 'sessionLimit'
  | 'unavailable'
  | 'rateLimit';
export function createDemoAuthAdapter() {
  let offset = 0;
  let epoch = 0;
  let rateDeadline: number | undefined;
  let scenario: DemoScenario = 'new';
  let challenge:
    | (Challenge & {
        email: string;
        attempts: number;
        resends: number;
        lockedUntil: number;
        consumed: boolean;
      })
    | undefined;
  let identity: VerifiedIdentity | undefined;
  let avatarUrl: string | undefined;
  let sequence = 0;
  const now = () => Date.now() + offset;
  function fail(kind: AuthProblem['kind'], message: string, retryAt?: number): never {
    throw new AuthFlowError({ kind, message, ...(retryAt === undefined ? {} : { retryAt }) });
  }
  async function admission() {
    const currentEpoch = epoch;
    await new Promise<void>((resolve) => window.setTimeout(resolve, 350));
    if (currentEpoch !== epoch) fail('unavailable', 'This demo operation was reset.');
    if (scenario === 'unavailable')
      fail('unavailable', 'Demo authentication is temporarily unavailable. Try again.');
    if (scenario === 'rateLimit') {
      rateDeadline ??= now() + 30_000;
      if (now() < rateDeadline)
        fail('rateLimit', 'Too many requests. Please wait before trying again.', rateDeadline);
    }
  }
  function active(id: string) {
    if (!challenge || challenge.challengeId !== id || challenge.consumed)
      return fail('invalid', 'This verification request is no longer valid.');
    if (challenge.lockedUntil)
      return fail(
        'locked',
        'Too many incorrect codes. Verification is temporarily locked.',
        challenge.lockedUntil,
      );
    if (now() >= challenge.expiresAt) return fail('expired', 'This verification code has expired.');
    return challenge;
  }
  const adapter: AuthAdapter = {
    now,
    currentIdentity: () => (identity ? { ...identity } : undefined),
    async request(email) {
      await admission();
      if (!/^[^ @]+@campus\.example\.test$/.test(email))
        fail('rejected', 'Use a demo email at campus.example.test.');
      if (challenge?.email === email && !challenge.consumed) {
        if (challenge.lockedUntil > now())
          fail('locked', 'Please wait before requesting a new code.', challenge.lockedUntil);
        if (!challenge.lockedUntil && now() < challenge.expiresAt)
          return {
            challengeId: challenge.challengeId,
            expiresAt: challenge.expiresAt,
            resendAvailableAt: challenge.resendAvailableAt,
          };
      }
      challenge = {
        challengeId: `demo-challenge-${++sequence}`,
        email,
        expiresAt: now() + 600_000,
        resendAvailableAt: now() + 60_000,
        attempts: 0,
        resends: 0,
        lockedUntil: 0,
        consumed: false,
      };
      return {
        challengeId: challenge.challengeId,
        expiresAt: challenge.expiresAt,
        resendAvailableAt: challenge.resendAvailableAt,
      };
    },
    async resend(id) {
      await admission();
      const current = active(id);
      if (current.resends >= 3)
        fail(
          'rateLimit',
          'The resend limit has been reached. Wait for this challenge to expire.',
          current.expiresAt,
        );
      if (now() < current.resendAvailableAt)
        fail('rateLimit', 'Please wait before resending.', current.resendAvailableAt);
      current.resends += 1;
      current.resendAvailableAt = now() + 60_000;
      return {
        challengeId: current.challengeId,
        expiresAt: current.expiresAt,
        resendAvailableAt: current.resendAvailableAt,
      };
    },
    async verify(id, code) {
      await admission();
      const current = active(id);
      if (code !== '012345') {
        current.attempts += 1;
        if (current.attempts >= 5) {
          current.lockedUntil = now() + 300_000;
          fail(
            'locked',
            'Too many incorrect codes. Verification is temporarily locked.',
            current.lockedUntil,
          );
        }
        fail('invalid', 'The code is incorrect. Please try again.');
      }
      if (scenario === 'inactive')
        fail('rejected', 'This account cannot sign in. Contact support.');
      if (scenario === 'sessionLimit')
        fail(
          'rejected',
          'The active session limit has been reached. Use an existing session to manage access.',
        );
      current.consumed = true;
      identity = {
        email: current.email,
        institution: 'Demo University',
        complete: scenario === 'returning',
        ...(scenario === 'returning' || scenario === 'incomplete' ? { firstName: 'Demo' } : {}),
      };
      return { ...identity };
    },
    async complete(profile) {
      await admission();
      if (!identity) return fail('rejected', 'Verify your email before completing your profile.');
      if (!profile.firstName.trim()) return fail('rejected', 'First name is required.');
      if (profile.avatar) {
        if (avatarUrl) URL.revokeObjectURL(avatarUrl);
        avatarUrl = URL.createObjectURL(profile.avatar);
      }
      identity = {
        ...identity,
        firstName: profile.firstName,
        lastName: profile.lastName,
        complete: true,
        ...(avatarUrl ? { avatarUrl } : {}),
      };
      return { ...identity };
    },
  };
  function reset() {
    epoch += 1;
    rateDeadline = undefined;
    if (avatarUrl) URL.revokeObjectURL(avatarUrl);
    avatarUrl = undefined;
    identity = undefined;
    challenge = undefined;
    offset = 0;
  }
  return {
    adapter,
    advance: (milliseconds: number) => {
      offset += milliseconds;
    },
    select: (value: DemoScenario) => {
      reset();
      scenario = value;
    },
    reset,
    dispose: reset,
  };
}
export type DemoAuth = ReturnType<typeof createDemoAuthAdapter>;
