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
import {
  parseOperatorArguments,
  readInstitutionInput,
  operatorInvocation,
} from './operator.validation';
import { verifyTargetRegistry } from './operator-target';
import { OperatorError } from './operator-error';
import { applyAuthenticationIndexes, type AuthenticationIndexesOutcome } from './auth-indexes';
import { applyUserAdministratorPromotion, type AdminPromotionOutcome } from './users-grant-admin';

interface OperatorDependencies {
  readInput(path: string): Promise<unknown>;
  connect(settings: DatabaseSettings): Promise<void>;
  apply(input: CreateInstitutionInput): Promise<InstitutionApplyOutcome>;
  close(): Promise<void>;
  grantAdmin?(
    userId: string,
    environment: DatabaseSettings['NODE_ENV'],
  ): Promise<AdminPromotionOutcome>;
  applyIndexes?(): Promise<AuthenticationIndexesOutcome>;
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
  | 'INSTITUTION_CONFLICT'
  | 'USER_ADMIN_PROMOTED'
  | 'USER_ADMIN_UNCHANGED'
  | 'USER_ADMIN_DENIED'
  | 'AUTH_INDEXES_READY'
  | 'AUTH_INDEXES_CONFLICT';
interface OperatorAudit {
  operationId: string;
  command: 'institutions:create' | 'auth:indexes' | 'users:grant-admin' | 'operator';
  environment?: DatabaseSettings['NODE_ENV'];
  targetFingerprint?: string;
  affectedId?: string;
  status:
    | 'planned'
    | 'promoted'
    | 'created'
    | 'noop'
    | 'ready'
    | 'denied'
    | 'conflict'
    | 'uncertain';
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
    grantAdmin: (userId, environment) =>
      applyUserAdministratorPromotion(mongoose.connection, userId, environment),
    applyIndexes: () => applyAuthenticationIndexes(mongoose.connection),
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
    command: operatorInvocation(args).command,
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
    let input: CreateInstitutionInput | undefined;
    if (flags.command === 'institutions:create') {
      const result = createInstitutionSchema.safeParse(
        await bounded(io.readInput(flags['input-file']), 3000),
      );
      if (!result.success) throw new OperatorError('OPERATOR_INVALID_INPUT');
      input = result.data;
    }
    if (!flags.apply) {
      audit.status = 'planned';
      audit.code = 'OPERATOR_PLAN_VALID';
      exitCode = 0;
    } else {
      connectionAttempted = true;
      await bounded(io.connect(settings), 6000);
      mutationAttempted = true;
      if (flags.command === 'users:grant-admin') {
        if (!io.grantAdmin) throw new Error('Promotion unavailable');
        const outcome = await bounded(io.grantAdmin(flags['user-id'], settings.NODE_ENV), 20000);
        if (outcome.status === 'denied') {
          audit.status = 'denied';
          audit.code = 'USER_ADMIN_DENIED';
          exitCode = 4;
        } else {
          if (
            (outcome.status !== 'promoted' && outcome.status !== 'noop') ||
            outcome.affectedId !== flags['user-id']
          )
            throw new Error('Invalid promotion result');
          audit.status = outcome.status;
          audit.affectedId = outcome.affectedId;
          audit.code =
            outcome.status === 'promoted' ? 'USER_ADMIN_PROMOTED' : 'USER_ADMIN_UNCHANGED';
          exitCode = 0;
        }
      } else if (flags.command === 'auth:indexes') {
        if (!io.applyIndexes) throw new Error('Index preparation unavailable');
        const outcome = await bounded(io.applyIndexes(), 60000);
        if (outcome.status !== 'ready' && outcome.status !== 'conflict')
          throw new Error('Invalid index result');
        audit.status = outcome.status;
        audit.code = outcome.status === 'ready' ? 'AUTH_INDEXES_READY' : 'AUTH_INDEXES_CONFLICT';
        exitCode = outcome.status === 'ready' ? 0 : 4;
      } else {
        if (!input) throw new Error('Missing Institution input');
        const outcome = await bounded(io.apply(input), 20000);
        audit.status = outcome.status;
        if (outcome.status === 'conflict') {
          audit.code = 'INSTITUTION_CONFLICT';
          exitCode = 4;
        } else {
          if (!/^[a-f0-9]{24}$/.test(outcome.affectedId))
            throw new Error('Invalid affected identity');
          audit.affectedId = outcome.affectedId;
          audit.code =
            outcome.status === 'created' ? 'INSTITUTION_CREATED' : 'INSTITUTION_UNCHANGED';
          exitCode = 0;
        }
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
  const invocation = operatorInvocation(process.argv.slice(2));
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
        command: invocation.command,
        status: 'uncertain',
        code: 'OPERATOR_UNCERTAIN',
      },
      exitCode: 75,
    });
    setTimeout(() => process.exit(75), 1000).unref();
  }, invocation.watchdogMs);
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
          command: invocation.command,
          status: 'denied',
          code: 'OPERATOR_UNAVAILABLE',
        },
        exitCode: 1,
      });
    });
}
