/**
 * @file express.ts
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Builds the Express app with explicit proxy trust, HTTP security headers,
 * exact-origin CORS, safe logging and bounded body parsing. Mounts API routes
 * under /api, forwards unknown URLs to a 404, and defines the central handler that turns errors
 * into JSON responses with the right status code.
 */

import express = require('express');
import helmet from 'helmet';
import { createBrowserCors } from '../middleware/browser-security';
import privateResponse = require('../middleware/private-response');
import createRouter = require('../app/routers');
import type { ApplicationSettings } from '../app/authentication';
import { ApplicationError } from '../shared/errors';
import { requestContext } from '../middleware/request-context';
import { requestLogger } from '../middleware/request-logger';
import { errorHandler } from '../middleware/error-handler';

function createApplication(config: ApplicationSettings): express.Express {
  const app = express();
  app.set('env', config.NODE_ENV);
  app.set(
    'trust proxy',
    config.authentication.browser.trustedProxyCidrs.length
      ? [...config.authentication.browser.trustedProxyCidrs]
      : false,
  );
  app.use(requestContext);
  app.use(requestLogger);
  app.use(
    helmet({
      strictTransportSecurity: config.NODE_ENV === 'production' ? { maxAge: 31536000 } : false,
      contentSecurityPolicy: {
        directives: { upgradeInsecureRequests: config.NODE_ENV === 'production' ? [] : null },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use('/api/auth', privateResponse);
  app.use(createBrowserCors(config.authentication.browser));
  // Narrow authentication/Session/bodyless User adapters precede all broad resource parsers.
  const apiRouter = createRouter(config);
  app.use('/api', apiRouter);
  app.get('/', (req, res) => res.json({ success: true, name: 'UniCon API' }));

  // catch 404 and forward to error handler
  app.use(function (req: express.Request, res: express.Response, next: express.NextFunction) {
    next(new ApplicationError('ROUTE_NOT_FOUND'));
  });

  // error handler
  app.use(errorHandler);

  return app;
}

export = createApplication;
