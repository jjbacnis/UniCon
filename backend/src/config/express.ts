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
import createError = require('http-errors');
import logger = require('morgan');
import cors = require('cors');
import createRouter = require('../app/routers');
import type { Environment } from './environment';

// Preserve the existing error response contract; validation redesign belongs to P3.
type ApplicationError = Error & {
  status?: number;
  statusCode?: number;
  code?: number | string;
};

function createApplication(config: Pick<Environment, 'JWT_SECRET'>): express.Express {
    const app = express();
    app.use(cors());
    app.use(logger('dev'));
    app.use(express.json());
    app.use(express.urlencoded({ extended: false }));

    const apiRouter = createRouter(config);
    app.use('/api', apiRouter);
    app.get('/', (req, res) => res.json({ success: true, name: 'UniCon API' }));


    // catch 404 and forward to error handler
    app.use(function(req: express.Request, res: express.Response, next: express.NextFunction) {
      next(createError(404));
    });

    // error handler
    app.use(function(err: ApplicationError, req: express.Request, res: express.Response, next: express.NextFunction) {
      let status = err.status || err.statusCode || 500;
      if (err.name === 'ValidationError') status = 400;
      if (err.name === 'CastError') status = 400;
      if (err.code === 11000) status = 409;
      res.status(status).json({
        success: false,
        message: err.message
      });
    });

    return app;
}

export = createApplication;
