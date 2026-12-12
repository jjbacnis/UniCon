/**
 * @file db.ts
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Exports a function that connects the app to MongoDB Atlas using the
 * ATLASDB connection string from the .env file. server.ts calls it before
 * the server starts, and the app stops if the connection fails.
 */

import mongoose = require('mongoose');
import dotenv = require('dotenv');

dotenv.config();

async function connectDatabase(): Promise<typeof mongoose> {
    try {
        if (!process.env.ATLASDB) {
            throw new Error('ATLASDB environment variable is required');
        }
        await mongoose.connect(process.env.ATLASDB);
        console.log('MongoDB connected');
        return mongoose;
    } catch (err) {
        // TypeScript treats caught values as unknown; keep the existing message-only log.
        console.error(
            typeof err === 'object' && err !== null && 'message' in err
                ? err.message
                : undefined
        );
        throw err;
    }
}

export = connectDatabase;
