/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Validates private Session summaries without credential or refresh state.
 */
import { z } from 'zod';
import { idSchema } from '../../profile/api/profile.contracts';
export const sessionSchema = z.strictObject({
  id: idSchema,
  name: z.string().min(1).max(50).nullable(),
  browser: z.string().max(100),
  os: z.string().max(100),
  createdAt: z.iso.datetime(),
  lastActiveAt: z.iso.datetime(),
});
export const sessionResponseSchema = z.strictObject({
  success: z.literal(true),
  data: sessionSchema,
});
export const sessionsResponseSchema = z.strictObject({
  success: z.literal(true),
  data: z
    .strictObject({
      limit: z.number().int().min(1).max(20),
      activeCount: z.number().int().min(1).max(20),
      currentSessionId: idSchema,
      managementAllowedAt: z.iso.datetime(),
      canManageOtherSessions: z.boolean(),
      sessions: z.array(sessionSchema).min(1).max(20),
    })
    .refine(
      (data) =>
        data.activeCount === data.sessions.length &&
        data.sessions.some((session) => session.id === data.currentSessionId) &&
        new Set(data.sessions.map((session) => session.id)).size === data.sessions.length,
    ),
});
