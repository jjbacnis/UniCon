/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Reuses Session name constraints in strict read/naming request envelopes.
 */
import { z } from 'zod';
import { sessionRecordSchema } from './sessions.model';
import { sessionTargetIdSchema } from './session-commands.service';
const empty = z.strictObject({});
export const listSessionsRequestSchema = z.strictObject({
  body: z.undefined(),
  params: empty,
  query: empty,
});
export const renameSessionRequestSchema = z.strictObject({
  body: z.strictObject({ name: sessionRecordSchema.shape.name }),
  params: z.strictObject({ id: sessionTargetIdSchema }),
  query: empty,
});
