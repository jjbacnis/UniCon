/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines text-only private Post wire contracts and uses the existing fenced runtime.
 */

import { z } from 'zod';
import type { AuthRuntime } from '../auth/runtime/auth-runtime';
import { idSchema } from '../profile/api/profile.contracts';
const postSchema = z.strictObject({
  id: idSchema,
  content: z.string().min(1).max(300),
  createdAt: z.iso.datetime(),
  author: z.strictObject({ firstName: z.string().min(1).max(80) }),
});
const feedSchema = z.strictObject({ success: z.literal(true), data: z.array(postSchema).max(50) });
const postResponseSchema = z.strictObject({ success: z.literal(true), data: postSchema });
export type PostFeed = z.infer<typeof feedSchema>;
export const createPostsApi = (runtime: AuthRuntime) => ({
  read: (signal?: AbortSignal) => runtime.cacheRead('posts', '/feed', feedSchema, signal),
  create: (content: string) =>
    runtime.write('/posts', postResponseSchema, { method: 'POST', json: { content } }),
});
