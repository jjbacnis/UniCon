/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Exposes explicit future challenge/access response contracts without persistence or token generation.
 */

import type { z } from 'zod';
import type { challengeDataSchema, accessDataSchema } from './otp-auth.validation';

export type ChallengeDTO = z.output<typeof challengeDataSchema>;
export type AccessDTO = z.output<typeof accessDataSchema>;
export type SessionScope = AccessDTO['scope'];
export interface ChallengeResponse {
  success: true;
  data: ChallengeDTO;
}
export interface AccessResponse {
  success: true;
  data: AccessDTO;
}
