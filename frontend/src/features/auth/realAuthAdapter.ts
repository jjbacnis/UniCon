/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Adapts the real Session runtime to the existing shared FE-04 presentation port.
 */
import { AuthFlowError, type AuthAdapter, type VerifiedIdentity } from './auth.types';
import { safeFailure } from '../../api/api-error';
import type { AuthRuntime } from './runtime/auth-runtime';
export function createRealAuthAdapter(runtime: AuthRuntime): AuthAdapter {
  function identity(): VerifiedIdentity | undefined {
    const profile = runtime.getSelf(),
      state = runtime.getSnapshot();
    if (!profile || !state.scope) return undefined;
    return {
      email: profile.email,
      institution: profile.institution.name,
      complete: profile.onboardingState === 'complete',
      sessionScope: state.scope,
      ...(profile.firstName ? { firstName: profile.firstName } : {}),
      ...(profile.lastName ? { lastName: profile.lastName } : {}),
    };
  }
  async function run<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      const failure = safeFailure(error);
      const kind =
        failure.code === 'OTP_INVALID'
          ? 'invalid'
          : failure.code === 'OTP_EXPIRED'
            ? 'expired'
            : failure.code === 'OTP_CHALLENGE_LOCKED'
              ? 'locked'
              : failure.status === 429
                ? 'rateLimit'
                : failure.kind === 'http' && failure.status < 500
                  ? 'rejected'
                  : 'unavailable';
      throw new AuthFlowError({
        kind,
        message:
          kind === 'invalid'
            ? 'Check the verification code.'
            : kind === 'expired'
              ? 'This verification challenge has expired.'
              : kind === 'locked'
                ? 'Verification is temporarily locked.'
                : kind === 'rateLimit'
                  ? 'Please wait before trying again.'
                  : kind === 'rejected'
                    ? 'This operation is not currently allowed.'
                    : 'Authentication is temporarily unavailable. Please try again.',
        ...(failure.retryAt ? { retryAt: failure.retryAt } : {}),
      });
    }
  }
  function requiredIdentity() {
    const result = identity();
    if (!result)
      throw new AuthFlowError({
        kind: 'unavailable',
        message: 'Your profile could not be loaded. Please try again.',
      });
    return result;
  }
  const challenge = (data: {
    challengeId: string;
    expiresAt: string;
    resendAvailableAt: string;
  }) => ({
    challengeId: data.challengeId,
    expiresAt: Date.parse(data.expiresAt),
    resendAvailableAt: Date.parse(data.resendAvailableAt),
  });
  return {
    supportsAvatarPreview: false,
    now: () => Date.now(),
    currentIdentity: identity,
    currentProblem: () =>
      runtime.getSnapshot().failure?.code === 'CREDENTIAL_OUTCOME_UNCERTAIN'
        ? {
            kind: 'unavailable',
            message: 'Your previous session could not be restored. Please sign in again.',
          }
        : undefined,
    request: (email) => run(async () => challenge(await runtime.requestCode(email))),
    resend: (challengeId) => run(async () => challenge(await runtime.resendCode(challengeId))),
    verify: (challengeId, code) =>
      run(async () => {
        await runtime.verify(challengeId, code);
        return requiredIdentity();
      }),
    complete: (profile) =>
      run(async () => {
        await runtime.complete({
          firstName: profile.firstName.trim(),
          ...(profile.lastName.trim() ? { lastName: profile.lastName.trim() } : {}),
        });
        return requiredIdentity();
      }),
  };
}
