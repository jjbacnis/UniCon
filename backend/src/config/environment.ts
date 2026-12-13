/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Parses explicit environment input without loading dotenv or connecting to MongoDB.
 */

import { z } from 'zod';
import { ConnectionString } from 'mongodb-connection-string-url';
import { parseAuthenticationSettings, type AuthenticationSettings } from './authentication';
import { EnvironmentError } from './configuration-error';
export { EnvironmentError } from './configuration-error';

const databaseNames = {
    development: 'unicon_dev',
    test: 'unicon_test',
    production: 'unicon'
} as const;

const environmentSchema = z.object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    PORT: z.string().regex(/^\d+$/).transform(Number)
        .pipe(z.number().int().min(1).max(65535)).default(3000),
    MONGODB_URI: z.string().min(1),
    MONGODB_DATABASE_NAME: z.string().min(1),
    JWT_SECRET: z.string().refine(secret => Buffer.byteLength(secret, 'utf8') >= 32)
});

export type Environment = Readonly<z.output<typeof environmentSchema> & { authentication: AuthenticationSettings }>;

const fieldRequirements: Record<string, string> = {
    NODE_ENV: 'NODE_ENV is required: development, test or production',
    PORT: 'PORT must be an integer from 1 to 65535',
    MONGODB_URI: 'MONGODB_URI is required and must be a string',
    MONGODB_DATABASE_NAME: 'MONGODB_DATABASE_NAME is required and must be a string',
    JWT_SECRET: 'JWT_SECRET is required and must contain at least 32 UTF-8 bytes'
};

/** Only the startup boundary supplies process.env; tests pass explicit synthetic inputs. */
export function parseEnvironment(variables: Record<string, unknown>): Environment {
    const result = environmentSchema.safeParse(variables);
    if (!result.success) {
        const fields = [...new Set(result.error.issues.map(issue => String(issue.path[0])))];
        throw new EnvironmentError(fields.map(field => fieldRequirements[field] ?? 'invalid field').join('; '));
    }

    const environment = result.data;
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

    return Object.freeze({ ...environment, authentication:
        parseAuthenticationSettings(variables, environment.NODE_ENV, environment.JWT_SECRET) });
}
