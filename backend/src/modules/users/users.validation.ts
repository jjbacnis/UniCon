/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines strict read-only User envelopes; profile mutations and onboarding completion remain P6.
 */
import { z } from 'zod';
export const bodylessUserRequestSchema = z.strictObject({
  body: z.undefined(),
  params: z.strictObject({}),
  query: z.strictObject({}),
});
