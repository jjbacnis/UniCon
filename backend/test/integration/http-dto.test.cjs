/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Exercises real loopback HTTP, MongoDB reads and the public Event DTO boundary.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const { once } = require('node:events');
const { useTestDatabase } = require('../support/database.cjs');
const Event = require('../../dist/modules/events/events.model');

const context = useTestDatabase();

test(
  'public HTTP reads a stored Event through the DTO while authenticated reads reject guests',
  { timeout: 15000 },
  async (testContext) => {
    const event = await Event.create({
      title: 'Synthetic public event',
      description: 'Safe synthetic integration content',
      location: 'Synthetic room',
      date: '2035-02-01T12:00:00.000Z',
      lat: 0,
      lng: 0,
      createdBy: '000000000000000000000002',
    });
    const server = context.app.listen(0, '127.0.0.1');
    testContext.after(
      async () => {
        server.closeAllConnections();
        if (server.listening) {
          await new Promise((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
          );
        }
      },
      { timeout: 5000 },
    );
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${server.address().port}`;

    const publicResponse = await fetch(`${origin}/api/public/events/${event._id}`, {
      signal: AbortSignal.timeout(3000),
    });
    assert.equal(publicResponse.status, 200);
    assert.match(publicResponse.headers.get('content-type'), /application\/json/);
    assert.match(publicResponse.headers.get('x-request-id'), /^[a-f0-9-]{36}$/);
    assert.deepEqual(await publicResponse.json(), {
      success: true,
      event: {
        id: event._id.toString(),
        title: 'Synthetic public event',
        description: 'Safe synthetic integration content',
        location: 'Synthetic room',
        date: '2035-02-01T12:00:00.000Z',
        lat: 0,
        lng: 0,
        status: 'published',
      },
    });

    const privateResponse = await fetch(`${origin}/api/events/${event._id}`, {
      signal: AbortSignal.timeout(3000),
    });
    assert.equal(privateResponse.status, 401);
    assert.equal(privateResponse.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(await privateResponse.json(), {
      success: false,
      code: 'AUTHENTICATION_REQUIRED',
      message: 'Authentication required',
    });
  },
);
