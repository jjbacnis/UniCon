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
import { createBrowserCors, type BrowserSettings } from '../middleware/browser-security';
import privateResponse = require('../middleware/private-response');
import createRouter = require('../app/routers');
import type { Environment } from './environment';
import { ApplicationError } from '../shared/errors';
import { requestContext } from '../middleware/request-context';
import { requestLogger } from '../middleware/request-logger';
import { bodyParserErrorHandler, errorHandler } from '../middleware/error-handler';

type ApplicationSettings = Pick<Environment, 'JWT_SECRET' | 'NODE_ENV'> & { browser: BrowserSettings };

function createApplication(config: ApplicationSettings): express.Express {
    const app = express();
    app.set('env', config.NODE_ENV);
    app.set('trust proxy', config.browser.trustedProxyCidrs.length
        ? [...config.browser.trustedProxyCidrs]
        : false);
    app.use(requestContext);
    app.use(requestLogger);
    app.use(helmet({
        strictTransportSecurity: config.NODE_ENV === 'production' ? { maxAge: 31536000 } : false,
        contentSecurityPolicy: {
            directives: { upgradeInsecureRequests: config.NODE_ENV === 'production' ? [] : null }
        },
        crossOriginResourcePolicy: { policy: 'same-site' }
    }));
    app.use('/api/auth', privateResponse);
    app.use(createBrowserCors(config.browser));
    // Limit authentication payloads before the general resource parsers; preserve legacy media types until cutover.
    app.use('/api/auth',
        express.json({ limit: 8192 }),
        express.urlencoded({ extended: false, limit: 8192 }));
    app.use(express.json({ limit: 102400 }));
    app.use(express.urlencoded({ extended: false, limit: 102400 }));
    app.use(bodyParserErrorHandler);

    const apiRouter = createRouter({ JWT_SECRET: config.JWT_SECRET });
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
