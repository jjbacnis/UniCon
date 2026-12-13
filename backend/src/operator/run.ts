/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Runs explicit one-shot operator actions with bounded I/O and one allowlisted JSON audit outcome.
 */
import { randomUUID } from 'node:crypto';
import mongoose = require('mongoose');
import dotenv = require('dotenv');
import { parseDatabaseSettings, type DatabaseSettings } from '../config/database-settings';
import {
  createInstitutionSchema,
  type CreateInstitutionInput,
} from '../modules/institutions/institutions.validation';
import { applyInstitutionCreation, type InstitutionApplyOutcome } from './institutions-create';
import { parseOperatorArguments, readInstitutionInput } from './operator.validation';
import { verifyTargetRegistry } from './operator-target';
import { OperatorError } from './operator-error';

interface OperatorDependencies {
  readInput(path: string): Promise<unknown>;
  connect(settings: DatabaseSettings): Promise<void>;
  apply(input: CreateInstitutionInput): Promise<InstitutionApplyOutcome>;
  close(): Promise<void>;
}
type AuditCode =
  | 'OPERATOR_PLAN_VALID'
  | 'OPERATOR_INVALID_INPUT'
  | 'OPERATOR_TARGET_DENIED'
  | 'OPERATOR_UNAVAILABLE'
  | 'OPERATOR_UNCERTAIN'
  | 'OPERATOR_CLEANUP_FAILED'
  | 'INSTITUTION_CREATED'
  | 'INSTITUTION_UNCHANGED'
  | 'INSTITUTION_CONFLICT';
interface OperatorAudit {
  operationId: string;
  command: 'institutions:create';
  environment?: DatabaseSettings['NODE_ENV'];
  targetFingerprint?: string;
  affectedId?: string;
  status: 'planned' | 'created' | 'noop' | 'denied' | 'conflict' | 'uncertain';
  code: AuditCode;
}
export interface OperatorReport {
  audit: OperatorAudit;
  exitCode: number;
}

function createOperatorDependencies(): OperatorDependencies {
  let ownsConnection = false;
  return {
    readInput: readInstitutionInput,
    async connect(settings) {
      if (mongoose.connection.readyState !== 0)
        throw new Error('Operator requires its own process connection');
      ownsConnection = true;
      await mongoose.connect(settings.MONGODB_URI, {
        dbName: settings.MONGODB_DATABASE_NAME,
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 5000,
        socketTimeoutMS: 5000,
        maxPoolSize: 2,
        autoCreate: false,
        autoIndex: false,
        bufferCommands: false,
        readPreference: 'primary',
        writeConcern: { w: 'majority', wtimeoutMS: 5000 },
      });
      if (mongoose.connection.name !== settings.MONGODB_DATABASE_NAME)
        throw new Error('Operator target mismatch');
    },
    apply: applyInstitutionCreation,
    async close() {
      if (ownsConnection) await mongoose.connection.close(true);
    },
  };
}

async function bounded<T>(promise: Promise<T>, milliseconds: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Operator deadline exceeded')), milliseconds);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Injectable lifecycle for tests; no process.env, dotenv, stdout or connection at import time. */
export async function runOperator(
  args: readonly string[],
  variables: Record<string, unknown>,
  io: OperatorDependencies = createOperatorDependencies(),
  operationId: string = randomUUID(),
): Promise<OperatorReport> {
  const audit: OperatorAudit = {
    operationId,
    command: 'institutions:create',
    status: 'denied',
    code: 'OPERATOR_INVALID_INPUT',
  };
  let exitCode = 2;
  let connectionAttempted = false;
  let mutationAttempted = false;
  try {
    const flags = parseOperatorArguments(args);
    let settings: DatabaseSettings;
    try {
      settings = parseDatabaseSettings(variables);
    } catch {
      throw new OperatorError('OPERATOR_TARGET_DENIED');
    }
    audit.environment = settings.NODE_ENV;
    if (
      flags.environment !== settings.NODE_ENV ||
      flags['expect-database'] !== settings.MONGODB_DATABASE_NAME
    ) {
      throw new OperatorError('OPERATOR_TARGET_DENIED');
    }
    audit.targetFingerprint = verifyTargetRegistry(
      settings,
      variables.OPERATOR_TARGETS_JSON,
      flags['expect-target'],
    );
    if (settings.NODE_ENV === 'production' && flags.apply) {
      if (!flags['allow-production'] || flags['confirm-target'] !== audit.targetFingerprint)
        throw new OperatorError('OPERATOR_TARGET_DENIED');
    } else if (flags['allow-production'] || flags['confirm-target'] !== undefined) {
      throw new OperatorError('OPERATOR_TARGET_DENIED');
    }
    const result = createInstitutionSchema.safeParse(
      await bounded(io.readInput(flags['input-file']), 3000),
    );
    if (!result.success) throw new OperatorError('OPERATOR_INVALID_INPUT');
    if (!flags.apply) {
      audit.status = 'planned';
      audit.code = 'OPERATOR_PLAN_VALID';
      exitCode = 0;
    } else {
      connectionAttempted = true;
      await bounded(io.connect(settings), 6000);
      mutationAttempted = true;
      const outcome = await bounded(io.apply(result.data), 20000);
      audit.status = outcome.status;
      if (outcome.status === 'conflict') {
        audit.code = 'INSTITUTION_CONFLICT';
        exitCode = 4;
      } else {
        if (!/^[a-f0-9]{24}$/.test(outcome.affectedId))
          throw new Error('Invalid affected identity');
        audit.affectedId = outcome.affectedId;
        audit.code = outcome.status === 'created' ? 'INSTITUTION_CREATED' : 'INSTITUTION_UNCHANGED';
        exitCode = 0;
      }
    }
  } catch (error: unknown) {
    if (mutationAttempted) {
      audit.status = 'uncertain';
      audit.code = 'OPERATOR_UNCERTAIN';
      exitCode = 75;
    } else if (error instanceof OperatorError) {
      audit.status = 'denied';
      audit.code = error.code;
      exitCode = error.code === 'OPERATOR_INVALID_INPUT' ? 2 : 3;
    } else {
      audit.status = 'denied';
      audit.code = connectionAttempted ? 'OPERATOR_UNAVAILABLE' : 'OPERATOR_INVALID_INPUT';
      exitCode = connectionAttempted ? 1 : 2;
    }
  } finally {
    if (connectionAttempted) {
      try {
        await bounded(io.close(), 5000);
      } catch {
        // Keep acknowledged created/noop/uncertain state; cleanup failure must not imply rollback.
        if (exitCode !== 75) {
          audit.code = 'OPERATOR_CLEANUP_FAILED';
          exitCode = 1;
        }
      }
    }
  }
  return { audit, exitCode };
}

if (require.main === module) {
  const operationId = randomUUID();
  let emitted = false;
  process.stdout.on('error', () => process.exit(1));
  const emit = (report: OperatorReport) => {
    if (emitted) process.exit(75);
    emitted = true;
    process.stdout.write(JSON.stringify(report.audit) + '\n', () => process.exit(report.exitCode));
  };
  // Hard process bound also covers a stuck close/stdout; no unacknowledged success can be emitted.
  setTimeout(() => {
    emit({
      audit: {
        operationId,
        command: 'institutions:create',
        status: 'uncertain',
        code: 'OPERATOR_UNCERTAIN',
      },
      exitCode: 75,
    });
    setTimeout(() => process.exit(75), 1000).unref();
  }, 35000);
  Promise.resolve()
    .then(() => {
      dotenv.config({ quiet: true });
      return runOperator(
        process.argv.slice(2),
        process.env,
        createOperatorDependencies(),
        operationId,
      );
    })
    .then((report) => {
      emit(report);
    })
    .catch(() => {
      emit({
        audit: {
          operationId,
          command: 'institutions:create',
          status: 'denied',
          code: 'OPERATOR_UNAVAILABLE',
        },
        exitCode: 1,
      });
    });
}
