/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Prepares Session commands without Session-management UI or automatic retries.
 */
import { z } from 'zod';
import type { AuthRuntime } from '../../auth/runtime/auth-runtime';
import { idSchema } from '../../profile/api/profile.contracts';
import { emptyResponseSchema } from '../../auth/api/auth.contracts';
import { sessionsResponseSchema, sessionResponseSchema } from './sessions.contracts';
export const createSessionsApi = (runtime: AuthRuntime) => ({
  list: (signal?: AbortSignal) =>
    runtime.cacheRead('sessions', '/sessions', sessionsResponseSchema, signal),
  rename: (id: string, name: string | null) =>
    runtime.write(`/sessions/${idSchema.parse(id)}`, sessionResponseSchema, {
      method: 'PATCH',
      json: { name: z.string().trim().min(1).max(50).nullable().parse(name) },
    }),
  revokeOther: (id: string) => runtime.revokeOtherSession(idSchema.parse(id)),
  revokeSelf: () => runtime.selfRevoke(),
  revokeOthers: () =>
    runtime.write('/sessions/revoke-others', emptyResponseSchema, { method: 'POST' }),
});
