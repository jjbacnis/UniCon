/**
 * @file server.ts
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Entry point of the UniCon backend. Connects to MongoDB (config/db.ts),
 * then creates the HTTP server from the Express app (config/express.ts)
 * and listens on PORT (default 3000). Start it with `npm start`.
 */

import configDB = require('./config/db');
import app = require('./config/express');
import http = require('node:http');
import createDebug = require('debug');

const debug = createDebug('backend:server');

/**
 * Listen on provided port, on all network interfaces.
 */

const port = normalizePort(process.env.PORT || '3000'); // Keep the existing default and port normalization during migration.
app.set('port', port);

async function start(): Promise<http.Server> {
  await configDB();
  const server = http.createServer(app);
  server.listen(port);
  server.on('error', onError);
  server.on('listening', () => onListening(server));
  return server;
}

if (require.main === module) {
  start().catch((err: Error) => {
    console.error('Server startup failed:', err.message);
    process.exit(1);
  });
}

export = app;


/**
 * Normalize a port into a number, string, or false.
 */
function normalizePort(val: string): number | string | false {
  const port = parseInt(val, 10);

  if (isNaN(port)) {
    // named pipe
    return val;
  }

  if (port >= 0) {
    // port number
    return port;
  }

  return false;
}

/**
 * Event listener for HTTP server "error" event.
 */

function onError(error: NodeJS.ErrnoException): void {
  if (error.syscall !== 'listen') {
    throw error;
  }

  const bind = typeof port === 'string'
    ? 'Pipe ' + port
    : 'Port ' + port;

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
      throw error;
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
