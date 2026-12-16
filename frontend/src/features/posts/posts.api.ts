/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines text-only private Post wire contracts and uses the existing fenced runtime.
 */

import { z } from 'zod';
import type { AuthRuntime } from '../auth/runtime/auth-runtime';
import { idSchema } from '../profile/api/profile.contracts';
export const eventDraftSchema = z.strictObject({
  title: z.string().trim().min(1).max(150),
  date: z.iso.datetime({ offset: true }),
  durationMinutes: z.number().int().min(1).max(43200),
  location: z.string().trim().min(1).max(250),
  participantLimit: z.number().int().min(1).max(10000).optional(),
  tags: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[\p{L}\p{N}_-]{1,30}$/u),
    )
    .max(10)
    .refine((tags) => new Set(tags).size === tags.length),
  checkInEnabled: z.boolean(),
});
const eventPreviewSchema = eventDraftSchema.extend({
  id: idSchema,
  status: z.enum(['published', 'cancelled']),
});
export const postDraftSchema = z.strictObject({
  content: z.string().trim().min(1).max(300),
  event: eventDraftSchema.optional(),
});
export type PostDraft = z.infer<typeof postDraftSchema>;
export type EventPreview = z.infer<typeof eventPreviewSchema>;
const postSchema = z
  .strictObject({
    id: idSchema,
    content: z.string().min(1).max(300),
    createdAt: z.iso.datetime(),
    eventId: idSchema.optional(),
    event: eventPreviewSchema.optional(),
    author: z.strictObject({ firstName: z.string().min(1).max(80) }),
  })
  .refine((post) => (post.event ? post.eventId === post.event.id : post.eventId === undefined));
const feedSchema = z.strictObject({ success: z.literal(true), data: z.array(postSchema).max(50) });
const postResponseSchema = z.strictObject({ success: z.literal(true), data: postSchema });
export type PostFeed = z.infer<typeof feedSchema>;
export const createPostsApi = (runtime: AuthRuntime) => ({
  read: (signal?: AbortSignal) => runtime.cacheRead('posts', '/feed', feedSchema, signal),
  create: (input: PostDraft) =>
    runtime.write('/posts', postResponseSchema, {
      method: 'POST',
      json: postDraftSchema.parse(input),
    }),
});
