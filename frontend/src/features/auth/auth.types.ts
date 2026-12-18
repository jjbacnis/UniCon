/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Authentication presentation shared by page and modal; credentials remain outside UI.
 */

export type AuthStep = 'email' | 'verification' | 'setup';

export type VerifiedIdentity = {
  email: string;
  institution: string;
  firstName?: string;
  lastName?: string;
  avatarUrl?: string;
  complete: boolean;
  sessionScope?: 'onboarding' | 'full';
};
export type Challenge = { challengeId: string; expiresAt: number; resendAvailableAt: number };
export type AuthProblem = {
  kind: 'invalid' | 'expired' | 'locked' | 'rateLimit' | 'unavailable' | 'rejected';
  message: string;
  retryAt?: number;
};
export class AuthFlowError extends Error {
  constructor(public readonly problem: AuthProblem) {
    super(problem.message);
  }
}
export type ProfileDraft = { firstName: string; lastName: string; avatar?: File };
// UI port, not a wire AccessResponse. Real integration must separately verify and load /users/me.
export type AuthAdapter = {
  supportsAvatarPreview?: boolean;
  now: () => number;
  currentIdentity?: () => VerifiedIdentity | undefined;
  currentProblem?: () => AuthProblem | undefined;
  request: (email: string) => Promise<Challenge>;
  resend: (challengeId: string) => Promise<Challenge>;
  verify: (challengeId: string, code: string) => Promise<VerifiedIdentity>;
  complete: (profile: ProfileDraft) => Promise<VerifiedIdentity>;
};
