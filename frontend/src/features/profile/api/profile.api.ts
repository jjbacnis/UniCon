/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Prepares self-profile operations for Stage 4 without introducing editing UI.
 */
import type { AuthRuntime } from '../../auth/runtime/auth-runtime';
import { profilePatchSchema, selfResponseSchema, type ProfilePatch } from './profile.contracts';
export const createProfileApi = (runtime: AuthRuntime) => ({
  read: async (signal?: AbortSignal) => ({
    success: true as const,
    data: await runtime.readSelf(signal),
  }),
  patch: (input: ProfilePatch) =>
    runtime.write('/users/me', selfResponseSchema, {
      method: 'PATCH',
      json: profilePatchSchema.parse(input),
    }),
});
