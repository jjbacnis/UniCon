/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Maps a narrow Post read model to explicit self-only response fields.
 */

import { Types } from 'mongoose';
import { z } from 'zod';
import { ApplicationError } from '../../shared/errors';
const rowSchema = z.strictObject({
  _id: z.instanceof(Types.ObjectId),
  content: z.string().min(1).max(300),
  createdAt: z.date(),
});
export function toOwnPostDTO(row: unknown, firstName: string) {
  const parsed = rowSchema.safeParse(row);
  if (!parsed.success) throw new ApplicationError('AUTHENTICATION_UNAVAILABLE');
  return {
    id: parsed.data._id.toHexString(),
    content: parsed.data.content,
    createdAt: parsed.data.createdAt.toISOString(),
    author: { firstName },
  };
}
