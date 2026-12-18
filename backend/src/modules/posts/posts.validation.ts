/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Validates text-only own publications with no client-controlled ownership or visibility.
 */

import { z } from 'zod';
import { publicationEventSchema } from '../events/events.publication';
export const postBodySchema = z.strictObject({
  event: publicationEventSchema.optional(),
  content: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .regex(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]*$/u),
});
const empty = z.strictObject({});
export const createPostRequestSchema = z.strictObject({
  body: postBodySchema,
  params: empty,
  query: empty,
});
