/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Admits trusted IP independently before delegating existing transactional OTP/email orchestration once.
 */
import { ApplicationError } from '../../shared/errors';
import { canonicalIp } from '../../shared/rate-limit/rate-limit.keys';
import type { createRateLimitService } from '../../shared/rate-limit/rate-limit.service';
import type { createAuthenticationRateLimitPolicies } from '../../shared/rate-limit/rate-limit.policies';
import type { createOtpEmailService } from './otp-email.service';
import type { ChallengeDTO } from './auth.dto';
import { requestCodeRequestSchema, resendCodeRequestSchema } from './otp-auth.validation';
export function createOtpRequestService(options: {
  rateLimits: Pick<ReturnType<typeof createRateLimitService>, 'reserve'>;
  policies: Pick<
    ReturnType<typeof createAuthenticationRateLimitPolicies>,
    'requestCodeIp' | 'resendCodeIp'
  >;
  otpEmail: Pick<ReturnType<typeof createOtpEmailService>, 'request' | 'resend'>;
}) {
  async function admit(ip: unknown, operation: 'requestCodeIp' | 'resendCodeIp') {
    // The HTTP caller supplies Express req.ip under explicit proxy trust, never a forwarding header.
    const address = canonicalIp(ip);
    const outcome = await options.rateLimits.reserve([
      { policy: options.policies[operation], subject: { kind: 'ip', value: address } },
    ]);
    if (!outcome.allowed)
      throw new ApplicationError('RATE_LIMIT_EXCEEDED', {
        retryAfterSeconds: outcome.retryAfterSeconds,
      });
  }
  return {
    async requestCode(input: unknown, trustedIp: unknown): Promise<ChallengeDTO> {
      const parsed = requestCodeRequestSchema.shape.body.safeParse(input);
      if (!parsed.success) throw new ApplicationError('VALIDATION_ERROR');
      await admit(trustedIp, 'requestCodeIp');
      // No surrounding transaction/retry: committed outer admission survives all downstream outcomes.
      return options.otpEmail.request(parsed.data.email);
    },
    async resendCode(input: unknown, trustedIp: unknown): Promise<ChallengeDTO> {
      const parsed = resendCodeRequestSchema.shape.body.safeParse(input);
      if (!parsed.success) throw new ApplicationError('VALIDATION_ERROR');
      await admit(trustedIp, 'resendCodeIp');
      return options.otpEmail.resend(parsed.data.challengeId);
    },
  };
}
