/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Parses strict operator flags and bounded regular JSON files before any database connection.
 */
import { parseArgs } from 'node:util';
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { z } from 'zod';
import {
  createInstitutionSchema,
  type CreateInstitutionInput,
} from '../modules/institutions/institutions.validation';
import { fingerprintSchema } from './operator-target';
import { OperatorError } from './operator-error';

const flagsSchema = z.strictObject({
  'input-file': z
    .string()
    .min(1)
    .max(4096)
    .regex(/^[^\x00-\x1f\x7f]+$/),
  environment: z.enum(['development', 'test', 'production']),
  'expect-database': z.enum(['unicon_dev', 'unicon_test', 'unicon']),
  'expect-target': fingerprintSchema,
  apply: z.boolean().default(false),
  'allow-production': z.boolean().default(false),
  'confirm-target': fingerprintSchema.optional(),
});
export type OperatorArguments = z.output<typeof flagsSchema>;
const maximumInputBytes = 16384;

export function parseOperatorArguments(args: readonly string[]): OperatorArguments {
  try {
    if (
      args.length > 20 ||
      args.some(
        (value) =>
          typeof value !== 'string' || value.length > 4096 || /[\x00-\x1f\x7f]/.test(value),
      )
    )
      throw new Error();
    const parsed = parseArgs({
      args: [...args],
      strict: true,
      allowPositionals: true,
      tokens: true,
      options: {
        'input-file': { type: 'string' },
        environment: { type: 'string' },
        'expect-database': { type: 'string' },
        'expect-target': { type: 'string' },
        apply: { type: 'boolean' },
        'allow-production': { type: 'boolean' },
        'confirm-target': { type: 'string' },
      },
    });
    if (parsed.positionals.length !== 1 || parsed.positionals[0] !== 'institutions:create')
      throw new Error();
    const seen = new Set<string>();
    for (const token of parsed.tokens) {
      if (token.kind === 'option') {
        if (seen.has(token.name)) throw new Error();
        seen.add(token.name);
      }
    }
    return flagsSchema.parse(parsed.values);
  } catch {
    throw new OperatorError('OPERATOR_INVALID_INPUT');
  }
}

export async function readInstitutionInput(path: string): Promise<CreateInstitutionInput> {
  try {
    // O_NONBLOCK avoids blocking on a FIFO; O_NOFOLLOW rejects symlink input on supported runtimes.
    if (typeof constants.O_NOFOLLOW !== 'number' || typeof constants.O_NONBLOCK !== 'number')
      throw new Error();
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > maximumInputBytes) throw new Error();
      const buffer = Buffer.alloc(maximumInputBytes + 1);
      let totalBytes = 0;
      while (totalBytes < buffer.length) {
        const { bytesRead } = await file.read(
          buffer,
          totalBytes,
          buffer.length - totalBytes,
          totalBytes,
        );
        if (bytesRead === 0) break;
        totalBytes += bytesRead;
      }
      if (totalBytes > maximumInputBytes) throw new Error();
      const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, totalBytes));
      return createInstitutionSchema.parse(JSON.parse(text));
    } finally {
      await file.close();
    }
  } catch {
    throw new OperatorError('OPERATOR_INVALID_INPUT');
  }
}
