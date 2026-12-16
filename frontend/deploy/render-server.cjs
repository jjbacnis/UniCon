/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Serves the built frontend beside the unchanged API for a same-origin development demo.
 */
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const backendRequire = createRequire(path.resolve(__dirname, '../../backend/package.json'));
const express = backendRequire('express');
const helmet = backendRequire('helmet');

function createFrontendHandler(apiHandler, directory) {
  const index = path.join(directory, 'index.html');
  if (!fs.statSync(index).isFile()) throw new Error('Frontend build is required');
  const app = express();
  app.disable('x-powered-by');
  // Delegate API requests intact, including unknown routes and their JSON errors.
  app.use((req, res, next) => {
    if (req.path === '/api' || req.path.startsWith('/api/')) return apiHandler(req, res);
    next();
  });
  app.use(helmet());
  app.use(express.static(directory, { dotfiles: 'deny', index: false, redirect: false }));
  app.use((req, res, next) => {
    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      req.accepts('html') &&
      !req.path.split('/').some((segment) => segment.includes('.'))
    ) {
      res.setHeader('Cache-Control', 'no-store');
      return res.sendFile(index);
    }
    next();
  });
  app.use((_req, res) => res.status(404).type('text').send('Not found'));
  app.use((_error, _req, res, _next) => {
    if (res.headersSent) return res.destroy();
    res.status(500).type('text').send('Unable to serve application');
  });
  return app;
}

async function main() {
  const directory = path.resolve(__dirname, '../dist');
  // Check the build before database startup. The API retains its configuration and storage gates.
  if (!fs.statSync(path.join(directory, 'index.html')).isFile())
    throw new Error('Frontend build is required');
  const start = backendRequire('./dist/server.js');
  const server = await start();
  const handlers = server.listeners('request');
  if (handlers.length !== 1) throw new Error('Expected one API request handler');
  server.removeListener('request', handlers[0]);
  server.on('request', createFrontendHandler(handlers[0], directory));
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    server.close(() => {
      backendRequire('mongoose')
        .connection.close()
        .then(
          () => process.exit(0),
          () => process.exit(1),
        );
    });
    setTimeout(() => process.exit(1), 25000).unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

module.exports = { createFrontendHandler };
if (require.main === module) {
  main().catch(() => {
    console.error('Demo startup failed; check configuration, storage readiness and frontend build');
    process.exit(1);
  });
}
