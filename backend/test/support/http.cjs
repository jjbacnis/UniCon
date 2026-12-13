/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Dispatches real Express HTTP streams without sockets; supports empty and JSON responses.
 */
const { Duplex } = require('node:stream');
const { IncomingMessage, ServerResponse } = require('node:http');

function dispatch(
  app,
  { method = 'GET', url = '/', body, headers = {}, rawHeaders, remoteAddress = '127.0.0.1' } = {},
) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const socket = new Duplex({
      read() {},
      write(chunk, encoding, done) {
        chunks.push(Buffer.from(chunk));
        done();
      },
    });
    Object.defineProperty(socket, 'remoteAddress', { value: remoteAddress });
    const req = new IncomingMessage(socket);
    Object.assign(req, {
      method,
      url,
      httpVersion: '1.1',
      httpVersionMajor: 1,
      httpVersionMinor: 1,
    });
    req.headers = {
      host: 'synthetic.invalid',
      ...(body === undefined
        ? {}
        : {
            'content-type': 'application/json',
            'content-length': String(Buffer.byteLength(body)),
          }),
      ...headers,
    };
    req.rawHeaders = rawHeaders ?? Object.entries(req.headers).flat();
    req.once('end', () => {
      req.complete = true;
    });
    const res = new ServerResponse(req);
    res.assignSocket(socket);
    const timeout = setTimeout(() => {
      socket.destroy();
      reject(new Error('HTTP stream did not finish'));
    }, 2000);
    res.once('finish', () =>
      setImmediate(() => {
        clearTimeout(timeout);
        try {
          const output = Buffer.concat(chunks).toString();
          const content = output.slice(output.indexOf('\r\n\r\n') + 4);
          resolve({
            status: res.statusCode,
            headers: res.getHeaders(),
            body: content ? JSON.parse(content) : undefined,
          });
        } catch (error) {
          reject(error);
        } finally {
          socket.destroy();
        }
      }),
    );
    app(req, res);
    if (body !== undefined) req.push(body);
    req.push(null);
  });
}
module.exports = { dispatch };
