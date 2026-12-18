/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks request lifecycle logging, monotonic timing and safe partial-response termination.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const { EventEmitter } = require('node:events');
const createError = require('http-errors');
const { requestContext } = require('../dist/middleware/request-context');
const { requestLogger } = require('../dist/middleware/request-logger');
const { errorHandler, bodyParserErrorHandler } = require('../dist/middleware/error-handler');
const { normalizeError } = require('../dist/shared/errors');

function exchange(context, method = 'GET') {
    const logs = [];
    context.mock.method(console, 'info', line => { logs.push(JSON.parse(line)); });
    for (const channel of ['log', 'warn', 'error']) {
        context.mock.method(console, channel, () => { throw new Error('Unexpected extra error log'); });
    }
    const req = Object.assign(new EventEmitter(), {
        method, url: '/sensitive-synthetic-path?token=secret',
        headers: { 'x-request-id': 'untrusted-client-id', authorization: 'secret', cookie: 'secret' }
    });
    const res = Object.assign(new EventEmitter(), {
        headers: {}, headersSent: false, writableFinished: false, destroyed: false, statusCode: 200,
        setHeader(name, value) { this.headers[name] = value; },
        status() { throw new Error('Unexpected response rewrite'); },
        json() { throw new Error('Unexpected JSON response'); },
        destroy() { this.destroyed = true; this.emit('close'); }
    });
    requestContext(req, res, error => { if (error) throw error; });
    requestLogger(req, res, error => { if (error) throw error; });
    return { req, res, logs };
}

test('finish plus close produces one safe JSON log using monotonic time', context => {
    let tick = 10000000000n;
    context.mock.method(process.hrtime, 'bigint', () => tick);
    const { req, res, logs } = exchange(context);
    context.mock.method(Date, 'now', () => { throw new Error('Wall clock must not measure duration'); });
    tick += 2500000n;
    res.headersSent = true;
    res.writableFinished = true;
    res.emit('finish');
    res.emit('close');
    req.emit('aborted');
    assert.equal(logs.length, 1);
    assert.deepEqual(logs[0], {
        event: 'http_request', requestId: res.headers['X-Request-ID'], method: 'GET',
        statusCode: 200, outcome: 'completed', durationMs: 2.5
    });
    assert.notEqual(logs[0].requestId, 'untrusted-client-id');
    assert.equal(JSON.stringify(logs).includes('secret'), false);
    assert.equal(req.listenerCount('aborted'), 0);
    assert.equal(res.listenerCount('finish'), 0);
    assert.equal(res.listenerCount('close'), 0);
});

test('close before headers logs an abort without claiming the default 200 was sent', context => {
    const { req, res, logs } = exchange(context);
    res.emit('close');
    req.emit('aborted');
    res.emit('finish');
    assert.equal(logs.length, 1);
    assert.equal(logs[0].outcome, 'aborted');
    assert.equal(logs[0].statusCode, null);
    assert.equal(logs[0].errorCode, 'REQUEST_ABORTED');
    assert.ok(logs[0].durationMs >= 0);
});

test('incoming abort then parser error/close produces one log and no response write', context => {
    const { req, res, logs } = exchange(context);
    req.aborted = true;
    req.emit('aborted');
    const parserError = createError(400, 'sensitive-synthetic-parser-details', { type: 'request.aborted' });
    bodyParserErrorHandler(parserError, req, res, error => {
        errorHandler(error, req, res, () => { throw new Error('Unexpected default handler'); });
    });
    assert.equal(res.destroyed, true);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].outcome, 'aborted');
    assert.equal(logs[0].errorCode, 'REQUEST_ABORTED');
});

test('headersSent errors close the partial response once without default logging or JSON writes', context => {
    const { req, res, logs } = exchange(context);
    res.headersSent = true;
    errorHandler(Object.assign(new Error('sensitive-synthetic-error'), { status: 403 }), req, res, () => {
        throw new Error('Must not delegate raw errors to Express default logger');
    });
    res.emit('close');
    assert.equal(res.destroyed, true);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].outcome, 'aborted');
    assert.equal(logs[0].statusCode, 200);
    assert.equal(logs[0].errorCode, 'INTERNAL_ERROR');
    assert.equal(JSON.stringify(logs).includes('sensitive'), false);
});

test('an error after finish does not create a second request log', context => {
    const { req, res, logs } = exchange(context);
    res.headersSent = true;
    res.writableFinished = true;
    res.emit('finish');
    errorHandler(new Error('sensitive-late-error'), req, res, () => { throw new Error('Unexpected fallback'); });
    assert.equal(logs.length, 1);
    assert.equal(logs[0].outcome, 'completed');
    assert.equal(logs[0].errorCode, undefined);
});

test('close after a fully written response is completion even without a finish notification', context => {
    const { res, logs } = exchange(context);
    res.headersSent = true;
    res.writableFinished = true;
    res.statusCode = 204;
    res.emit('close');
    assert.equal(logs.length, 1);
    assert.equal(logs[0].outcome, 'completed');
    assert.equal(logs[0].statusCode, 204);
});

test('arbitrary method strings cannot carry sensitive values into request logs', context => {
    const { res, logs } = exchange(context, 'SENSITIVE-SYNTHETIC-METHOD');
    res.emit('finish');
    assert.equal(logs[0].method, 'OTHER');
    assert.equal(JSON.stringify(logs).includes('SENSITIVE'), false);
});

test('known parser categories map only at the parser boundary, never by arbitrary status/message', () => {
    for (const [type, status, code] of [
        ['request.size.invalid', 400, 'VALIDATION_ERROR'],
        ['querystring.parse.rangeError', 400, 'VALIDATION_ERROR'],
        ['parameters.too.many', 413, 'PAYLOAD_TOO_LARGE'],
        ['stream.not.readable', 500, 'INTERNAL_ERROR']
    ]) {
        const error = createError(status, 'sensitive-parser-error', { type });
        assert.equal(normalizeError(error).errorCode, 'INTERNAL_ERROR');
        bodyParserErrorHandler(error, {}, {}, forwarded => {
            assert.equal(normalizeError(forwarded).errorCode, code);
        });
    }
    const unknown = Object.assign(new Error('sensitive-error'), { status: 400 });
    bodyParserErrorHandler(unknown, {}, {}, forwarded => {
        assert.equal(forwarded, unknown);
        assert.equal(normalizeError(forwarded).status, 500);
    });
});
