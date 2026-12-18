/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Private test composition for future browser-auth guards and cookies, never mounted by the app.
 */
const express = require('express');
const {
  createBrowserCors,
  createBrowserAuthenticationGuard,
} = require('../../dist/middleware/browser-security');
const { createRefreshCookie } = require('../../dist/modules/auth/auth.cookies');
const { bodyParserErrorHandler, errorHandler } = require('../../dist/middleware/error-handler');
const { requestContext } = require('../../dist/middleware/request-context');

function browserHarness(settings) {
  const app = express();
  const cookie = createRefreshCookie({
    NODE_ENV: settings.NODE_ENV,
    apiOrigin: settings.browser.apiOrigin,
  });
  let mutations = 0;
  app.use(requestContext);
  app.use(createBrowserCors(settings.browser));
  app.post(
    '/body',
    createBrowserAuthenticationGuard(settings.browser, true),
    express.json({ limit: 8192 }),
    (_req, res) => {
      mutations += 1;
      res.status(204).end();
    },
  );
  app.post('/cookie', createBrowserAuthenticationGuard(settings.browser, false), (_req, res) => {
    cookie.set(res, 'synthetic-cookie-only', new Date(Date.now() + 60000));
    mutations += 1;
    res.status(204).end();
  });
  app.post('/clear', createBrowserAuthenticationGuard(settings.browser, false), (_req, res) => {
    cookie.clear(res);
    mutations += 1;
    res.status(204).end();
  });
  app.use(bodyParserErrorHandler);
  app.use(errorHandler);
  return { app, mutations: () => mutations };
}
module.exports = { browserHarness };
