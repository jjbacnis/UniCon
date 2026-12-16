/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Commits OTP proof, identity, one Session and optional durable event; current-state Access issuance; no HTTP or delivery effects.
 */
import type { SecurityEventIntent } from '../sessions/credential-commit';
import { ApplicationError } from '../../shared/errors';
import { canonicalIp } from '../../shared/rate-limit/rate-limit.keys';
import type { createRateLimitService } from '../../shared/rate-limit/rate-limit.service';
import type { createAuthenticationRateLimitPolicies } from '../../shared/rate-limit/rate-limit.policies';
import type { createSecurityEventWriter } from '../../shared/email/security-events';
import type { createOtpIdentityResolver } from '../users/users.otp-identity';
import type { createSessionService, CreatedSessionFacts } from '../sessions/sessions.service';
import { sessionCreationSchema } from '../sessions/sessions.policy';
import type { createOtpChallengeService, OtpRejection } from './otp-challenge.service';
import { verifyCodeRequestSchema } from './otp-auth.validation';
const metadataSchema = sessionCreationSchema.omit({ userId: true });
type CommitOutcome =
  | OtpRejection
  | { kind: 'verified'; sessionId: string; securityEventId?: string };
export type OtpVerificationResult =
  | OtpRejection
  | {
      kind: 'verified';
      session: CreatedSessionFacts & { refreshToken: string };
      securityEventId?: string;
      accessToken: string;
      expiresIn: number;
      scope: CreatedSessionFacts['scope'];
      idleExpiresAt: Date;
    };
export function createOtpVerificationService(options: {
  rateLimits: Pick<ReturnType<typeof createRateLimitService>, 'reserve'>;
  policies: Pick<ReturnType<typeof createAuthenticationRateLimitPolicies>, 'verifyCodeIp'>;
  challenges: Pick<ReturnType<typeof createOtpChallengeService>, 'verifyInTransaction'>;
  identities: Pick<ReturnType<typeof createOtpIdentityResolver>, 'resolveInTransaction'>;
  sessions: Pick<ReturnType<typeof createSessionService>, 'withAuthenticationCreation'>;
  events: Pick<ReturnType<typeof createSecurityEventWriter>, 'record'>;
}) {
  return {
    async verify(
      input: unknown,
      trustedIp: unknown,
      metadata: unknown = {},
      intent?: SecurityEventIntent,
    ): Promise<OtpVerificationResult> {
      const parsed = verifyCodeRequestSchema.shape.body.safeParse(input);
      const device = metadataSchema.safeParse(metadata);
      if (!parsed.success || !device.success) throw new ApplicationError('VALIDATION_ERROR');
      const ip = canonicalIp(trustedIp);
      const admission = await options.rateLimits.reserve([
        { policy: options.policies.verifyCodeIp, subject: { kind: 'ip', value: ip } },
      ]);
      if (!admission.allowed)
        throw new ApplicationError('RATE_LIMIT_EXCEEDED', {
          retryAfterSeconds: admission.retryAfterSeconds,
        });
      const committed = await options.sessions.withAuthenticationCreation<CommitOutcome>(
        async (context) => {
          const proof = await options.challenges.verifyInTransaction(
            context.session,
            parsed.data.challengeId,
            parsed.data.code,
          );
          if (proof.kind === 'rejected') {
            // Return, never throw: the owner's transaction must commit incorrect-proof counters first.
            return {
              kind: 'rejected',
              code: proof.code,
              ...(proof.retryAfterSeconds === undefined
                ? {}
                : { retryAfterSeconds: proof.retryAfterSeconds }),
            };
          }
          const identity = await options.identities.resolveInTransaction(context.session, {
            email: proof.identity.email,
            institutionId: proof.identity.institutionId,
            verifiedAt: proof.verifiedAt,
          });
          const created = await context.create(
            { userId: identity.userId, browser: device.data.browser, os: device.data.os },
            identity.kind === 'prepared' ? identity.provisionNewUser : undefined,
          );
          const securityEventId = created.isNewAccount
            ? undefined
            : await options.events.record(context.session, {
                userId: created.userId,
                sessionId: created.id,
                to: proof.identity.email,
                kind: 'newSignIn',
                occurredAt: created.createdAt,
                browser: device.data.browser,
                os: device.data.os,
              });
          // This attempt-local value crosses the commit boundary only if its transaction wins.
          return {
            kind: 'verified',
            sessionId: created.id,
            ...(securityEventId === undefined ? {} : { securityEventId }),
          };
        },
        intent,
      );
      if (committed.value.kind === 'rejected') {
        if (committed.created) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
        return committed.value;
      }
      if (
        !committed.created ||
        !committed.access ||
        committed.created.id !== committed.value.sessionId ||
        (!committed.created.isNewAccount &&
          !/^[a-f0-9]{24}$/.test(committed.value.securityEventId ?? '')) ||
        (committed.created.isNewAccount && committed.value.securityEventId !== undefined)
      )
        throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
      return {
        kind: 'verified',
        session: committed.created,
        accessToken: committed.access.accessToken,
        expiresIn: committed.access.expiresIn,
        scope: committed.access.scope,
        idleExpiresAt: committed.access.idleExpiresAt,
        ...(committed.value.securityEventId === undefined
          ? {}
          : { securityEventId: committed.value.securityEventId }),
      };
    },
  };
}
