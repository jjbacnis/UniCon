/**
 * @file express.ts
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Builds and configures the Express app: CORS, request logging and
 * JSON body parsing. Mounts all API routes under /api, forwards unknown
 * URLs to a 404, and defines the central error handler that turns errors
 * into JSON responses with the right status code.
 */

import express = require('express');
import cors = require('cors');
import createRouter = require('../app/routers');
import type { Environment } from './environment';
import { ApplicationError } from '../shared/errors';
import { requestContext } from '../middleware/request-context';
import { requestLogger } from '../middleware/request-logger';
import { bodyParserErrorHandler, errorHandler } from '../middleware/error-handler';

function createApplication(config: Pick<Environment, 'JWT_SECRET'>): express.Express {
    const app = express();
    app.use(requestContext);
    app.use(requestLogger);
    app.use(cors());
    app.use(express.json());
    app.use(express.urlencoded({ extended: false }));
    app.use(bodyParserErrorHandler);

    const apiRouter = createRouter(config);
    app.use('/api', apiRouter);
    app.get('/', (req, res) => res.json({ success: true, name: 'UniCon API' }));


    // catch 404 and forward to error handler
    app.use(function(req: express.Request, res: express.Response, next: express.NextFunction) {
      next(new ApplicationError('ROUTE_NOT_FOUND'));
    });

    // error handler
    app.use(errorHandler);

    return app;
}

export = createApplication;
