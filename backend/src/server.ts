/**
 * @file server.ts
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Explicit startup loads and validates configuration, awaits MongoDB and
 * starts HTTP. Importing the exported start function has no startup side effects.
 */

import configDB = require('./config/db');
import mongoose = require('mongoose');
import { verifyAuthenticationStorage } from './shared/database/authentication-storage';
import createApplication = require('./config/express');
import dotenv = require('dotenv');
import { parseEnvironment, EnvironmentError } from './config/environment';
import http = require('node:http');
import createDebug = require('debug');

const debug = createDebug('backend:server');

async function start(): Promise<http.Server> {
  // Configuration is evaluated only at explicit startup, never on application import.
  dotenv.config({ quiet: true });
  const config = parseEnvironment(process.env);
  await configDB({
    MONGODB_URI: config.MONGODB_URI,
    MONGODB_DATABASE_NAME: config.MONGODB_DATABASE_NAME,
  });
  let app: ReturnType<typeof createApplication>;
  try {
    await verifyAuthenticationStorage(mongoose.connection);
    app = createApplication({
      JWT_SECRET: config.JWT_SECRET,
      NODE_ENV: config.NODE_ENV,
      authentication: config.authentication,
    });
  } catch (error: unknown) {
    try {
      await mongoose.connection.close();
    } catch {
      /* Startup never listens after failed readiness. */
    }
    throw error;
  }
  const port = config.PORT;
  app.set('port', port);
  const server = http.createServer(app);
  server.listen(port);
  server.on('error', (error) => onError(error, port));
  server.on('listening', () => onListening(server));
  return server;
}

if (require.main === module) {
  start().catch((err: unknown) => {
    console.error(
      'Server startup failed:',
      err instanceof EnvironmentError
        ? err.message
        : 'Unable to initialize database or HTTP server',
    );
    process.exit(1);
  });
}

export = start;

/**
 * Event listener for HTTP server "error" event.
 */

function onError(error: NodeJS.ErrnoException, port: number): void {
  if (error.syscall !== 'listen') {
    console.error('HTTP server failed');
    process.exit(1);
  }

  const bind = 'Port ' + port;

  // handle specific listen errors with friendly messages
  switch (error.code) {
    case 'EACCES':
      console.error(bind + ' requires elevated privileges');
      process.exit(1);
      break;
    case 'EADDRINUSE':
      console.error(bind + ' is already in use');
      process.exit(1);
      break;
    default:
      console.error('HTTP listener failed');
      process.exit(1);
  }
}

/**
 * Event listener for HTTP server "listening" event.
 */

function onListening(server: http.Server): void {
  const addr = server.address();
  if (addr === null) return;
  if (typeof addr === 'string') {
    console.log('==== The app is running on pipe ' + addr);
    debug('Listening on pipe ' + addr);
    return;
  }

  console.log('==== The app is running on http://localhost:' + addr.port);
  debug('Listening on port ' + addr.port);
}
