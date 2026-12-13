/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Shares existing environment/database guards between HTTP startup and the narrow operator entrypoint.
 */
import { z } from 'zod';
import { ConnectionString } from 'mongodb-connection-string-url';
import { EnvironmentError } from './configuration-error';

const databaseNames = {
  development: 'unicon_dev',
  test: 'unicon_test',
  production: 'unicon',
} as const;
const databaseSettingsSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  MONGODB_URI: z.string().min(1),
  MONGODB_DATABASE_NAME: z.string().min(1),
});
export type DatabaseSettings = Readonly<z.output<typeof databaseSettingsSchema>>;

export function validateDatabaseTarget(environment: DatabaseSettings): void {
  if (environment.MONGODB_DATABASE_NAME !== databaseNames[environment.NODE_ENV]) {
    throw new EnvironmentError('MONGODB_DATABASE_NAME does not match NODE_ENV');
  }

  let uriDatabaseName: string;
  try {
    // The MongoDB-maintained parser supports SRV and multi-host URIs without DNS/network I/O.
    const uri = new ConnectionString(environment.MONGODB_URI);
    uriDatabaseName = decodeURIComponent(uri.pathname.slice(1));
    if (uri.hash) throw new Error('URI fragments are unsupported');
  } catch {
    throw new EnvironmentError('MONGODB_URI must be a valid mongodb:// or mongodb+srv:// URI');
  }

  // authSource is an authentication database, not the application's target database.
  if (uriDatabaseName && uriDatabaseName !== environment.MONGODB_DATABASE_NAME) {
    throw new EnvironmentError('MONGODB_URI database does not match MONGODB_DATABASE_NAME');
  }
}

export function parseDatabaseSettings(variables: Record<string, unknown>): DatabaseSettings {
  const result = databaseSettingsSchema.safeParse(variables);
  if (!result.success)
    throw new EnvironmentError('NODE_ENV and explicit MongoDB settings are required');
  validateDatabaseTarget(result.data);
  return Object.freeze(result.data);
}
