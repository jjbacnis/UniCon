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
const promotionFlagsSchema = flagsSchema.omit({ 'input-file': true }).extend({
  'user-id': z
    .string()
    .regex(/^[a-fA-F0-9]{24}$/)
    .transform((value) => value.toLowerCase()),
});
export type OperatorCommand = 'institutions:create' | 'auth:indexes' | 'users:grant-admin';
export type OperatorArguments =
  | (z.output<typeof flagsSchema> & { command: 'institutions:create' })
  | (Omit<z.output<typeof flagsSchema>, 'input-file'> & { command: 'auth:indexes' })
  | (z.output<typeof promotionFlagsSchema> & { command: 'users:grant-admin' });
/** Safe allowlisted identity also used by pre-validation and hard-timeout audit paths. */
export function operatorInvocation(args: readonly string[]) {
  let command: OperatorCommand | 'operator' = 'operator';
  try {
    command = parseOperatorArguments(args).command;
  } catch {
    // Malformed invocations still report only a known leading command, never raw input.
    if (
      args[0] === 'auth:indexes' ||
      args[0] === 'institutions:create' ||
      args[0] === 'users:grant-admin'
    )
      command = args[0];
  }
  return { command, watchdogMs: command === 'auth:indexes' ? 75000 : 35000 } as const;
}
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
        'user-id': { type: 'string' },
        environment: { type: 'string' },
        'expect-database': { type: 'string' },
        'expect-target': { type: 'string' },
        apply: { type: 'boolean' },
        'allow-production': { type: 'boolean' },
        'confirm-target': { type: 'string' },
      },
    });
    if (
      parsed.positionals.length !== 1 ||
      !['institutions:create', 'auth:indexes', 'users:grant-admin'].includes(parsed.positionals[0])
    )
      throw new Error();
    const seen = new Set<string>();
    for (const token of parsed.tokens) {
      if (token.kind === 'option') {
        if (seen.has(token.name)) throw new Error();
        seen.add(token.name);
      }
    }
    if (parsed.positionals[0] === 'users:grant-admin') {
      return { ...promotionFlagsSchema.parse(parsed.values), command: 'users:grant-admin' };
    }
    if (parsed.positionals[0] === 'auth:indexes') {
      return {
        ...flagsSchema.omit({ 'input-file': true }).parse(parsed.values),
        command: 'auth:indexes',
      };
    }
    return { ...flagsSchema.parse(parsed.values), command: 'institutions:create' };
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
