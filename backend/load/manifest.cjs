/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines bounded local experiments; capacity execution always requires an explicitly reviewed manifest digest.
 */
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { z } = require('zod');
const manifestSchema = z.strictObject({
  version: z.literal(1),
  mode: z.enum(['default', 'capacity']),
  operation: z.enum(['smoke', 'event_read', 'self_read', 'activity_read', 'refresh', 'limiter']),
  fixture: z.enum(['distributed', 'shared_user']),
  keyShape: z.enum(['distributed', 'shared']),
  vus: z.number().int().min(1).max(200),
  seconds: z.number().int().min(1).max(90),
  pacingMs: z.number().int().min(1000).max(15000),
  warmupSeconds: z.number().int().min(0).max(15),
  spike: z.boolean(),
  staggerStart: z.boolean().optional(),
});
const capacityPolicies = Object.freeze({
  gcra: {
    refreshIp: { requests: 60000, periodSeconds: 60, burst: 400 },
    refreshSession: { requests: 60, periodSeconds: 60, burst: 2 },
  },
});
const names = [
  'smoke',
  'default-read',
  'default-self',
  'default-activity',
  'default-refresh',
  'final-refresh-paced',
  'default-refresh-burst',
  'capacity-refresh',
  'capacity-contention',
  'capacity-limiter-shared',
  'capacity-limiter-distributed',
];
const profiles = Object.freeze({
  baseline: { vus: 10, seconds: 60, spike: false },
  normal: { vus: 50, seconds: 60, spike: false },
  high: { vus: 100, seconds: 60, spike: false },
  stress: { vus: 200, seconds: 30, spike: false },
  spike: { vus: 200, seconds: 60, spike: true },
});
function loadManifest(name, profile) {
  if (!names.includes(name)) throw new Error('Unknown load manifest');
  const base = JSON.parse(readFileSync(resolve(__dirname, 'manifests', `${name}.json`), 'utf8'));
  if (
    profile &&
    (!Object.hasOwn(profiles, profile) ||
      ['smoke', 'default-refresh-burst', 'final-refresh-paced'].includes(name) ||
      (name.startsWith('capacity-limiter-') && profile === 'spike'))
  )
    throw new Error('Invalid load profile');
  return manifestSchema.parse({ ...base, ...(profile ? profiles[profile] : {}) });
}
function digest(manifest) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        manifest: manifestSchema.parse(manifest),
        policies: manifest.mode === 'capacity' ? capacityPolicies : {},
      }),
    )
    .digest('hex');
}
function parseArguments(args) {
  if (args.length < 1 || args.length > 7) throw new Error('Invalid load arguments');
  const name = args[0];
  let k6, approval, profile;
  for (let index = 1; index < args.length; index += 2) {
    const value = args[index + 1];
    if (
      !value ||
      [...value].some(
        (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      )
    )
      throw new Error('Invalid load arguments');
    if (args[index] === '--k6' && k6 === undefined) k6 = value;
    else if (args[index] === '--profile' && profile === undefined) profile = value;
    else if (args[index] === '--approved-capacity' && approval === undefined) approval = value;
    else throw new Error('Invalid load arguments');
  }
  const manifest = loadManifest(name, profile);
  if (name !== 'plan' && !k6) throw new Error('Pinned k6 path required');
  if (manifest.mode === 'capacity' ? approval !== digest(manifest) : approval !== undefined)
    throw new Error('Capacity manifest approval required');
  return { name, manifest, k6 };
}
module.exports = {
  manifestSchema,
  capacityPolicies,
  loadManifest,
  digest,
  parseArguments,
  names,
  profiles,
};
