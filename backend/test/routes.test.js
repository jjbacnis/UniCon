/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Replaces legacy route assertions with mounted P5 surface, resource DTO/ownership and deferred-route regressions.
 */
const assert = require('node:assert/strict'),
  { test } = require('node:test');
const mongoose = require('mongoose');
const Event = require('../dist/modules/events/events.model'),
  History = require('../dist/modules/event-history/event-history.model');
const createApplication = require('../dist/config/express');
const { applicationSettings } = require('./support/authentication-config.cjs');
const { dispatch } = require('./support/http.cjs');
const { mockAuthorization, issueForAccount } = require('./support/access-context.cjs');
const secret = 'synthetic-route-p5-secret-aaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  uid = '000000000000000000000002',
  eid = '000000000000000000000003';
const eventInput = {
  title: 'Synthetic event',
  description: 'Safe synthetic details',
  date: '2035-01-01T00:00:00Z',
  lat: 0,
  lng: 0,
};
function app(context, admin = false) {
  context.mock.method(console, 'info', () => {});
  mockAuthorization(context, { admin });
  return createApplication(applicationSettings({ JWT_SECRET: secret }));
}
const bearer = () => ({ authorization: `Bearer ${issueForAccount({ id: uid }, secret)}` });
test('health/public reads stay anonymous, removed password/self routes and deferred P6/Institution API are absent', async (context) => {
  const application = app(context);
  context.mock.method(Event, 'find', async () => []);
  assert.equal((await dispatch(application, { url: '/api/health' })).status, 200);
  assert.deepEqual((await dispatch(application, { url: '/api/public/events' })).body, {
    success: true,
    events: [],
  });
  for (const [method, url] of [
    ['POST', '/api/auth/login'],
    ['POST', '/api/auth/register'],
    ['PATCH', '/api/users/me'],
    ['PUT', '/api/users/me'],
    ['DELETE', '/api/users/me'],
    ['POST', '/api/users/me/complete-onboarding'],
    ['GET', '/api/auth/me'],
    ['POST', '/api/institutions'],
  ])
    assert.equal(
      (
        await dispatch(application, {
          method,
          url,
          headers: bearer(),
          body: method === 'GET' ? undefined : '{}',
        })
      ).status,
      404,
    );
});
test('ordinary protected Users/Events require P5 credentials and admin history/list require current DB role', async (context) => {
  const application = app(context);
  for (const url of ['/api/users/me', '/api/users', '/api/events', `/api/events/${eid}`])
    assert.equal((await dispatch(application, { url })).status, 401);
  for (const url of ['/api/users', `/api/events/${eid}/history`])
    assert.equal(
      (await dispatch(application, { url, headers: bearer() })).body.code,
      'ADMIN_REQUIRED',
    );
});
for (const kind of [
  'public-list',
  'public-detail',
  'list',
  'detail',
  'create',
  'update',
  'history',
])
  test(`mounted Event DTO remains exact for ${kind}`, async (context) => {
    const application = app(context, true),
      date = new Date(eventInput.date),
      event = new Event({ ...eventInput, _id: eid, createdBy: uid }),
      history = new History({
        _id: '000000000000000000000004',
        eventId: eid,
        userId: uid,
        action: 'Event updated',
        createdAt: date,
      });
    event.set('futurePrivateField', 'private-sentinel', { strict: false });
    context.mock.method(event, 'toJSON', () => {
      assert.fail('Document serialization');
    });
    context.mock.method(Event, 'find', async () => [event]);
    context.mock.method(Event, 'findById', async () => event);
    context.mock.method(Event, 'create', async (value) => {
      assert.equal(value.createdBy, uid);
      return event;
    });
    context.mock.method(event, 'save', async () => event);
    context.mock.method(History, 'create', async () => history);
    context.mock.method(History, 'find', async () => [history]);
    const publicKind = kind.startsWith('public'),
      method = kind === 'create' ? 'POST' : kind === 'update' ? 'PATCH' : 'GET',
      url = publicKind
        ? '/api/public/events' + (kind === 'public-detail' ? '/' + eid : '')
        : '/api/events' +
          (['detail', 'update', 'history'].includes(kind) ? '/' + eid : '') +
          (kind === 'history' ? '/history' : '');
    const reply = await dispatch(application, {
      method,
      url,
      headers: publicKind ? {} : bearer(),
      body: kind === 'create' ? JSON.stringify(eventInput) : kind === 'update' ? '{}' : undefined,
    });
    assert.equal(reply.status, kind === 'create' ? 201 : 200);
    const publicDto = {
        id: eid,
        title: eventInput.title,
        description: eventInput.description,
        date: date.toISOString(),
        lat: 0,
        lng: 0,
        status: 'published',
      },
      fullDto = { ...publicDto, canEdit: true };
    const expected =
      kind === 'history'
        ? {
            success: true,
            history: [
              {
                id: history._id.toHexString(),
                eventId: eid,
                userId: uid,
                action: history.action,
                createdAt: date.toISOString(),
              },
            ],
          }
        : kind.endsWith('list') || kind === 'list'
          ? { success: true, events: [publicKind ? publicDto : fullDto] }
          : { success: true, event: publicKind ? publicDto : fullDto };
    assert.deepEqual(reply.body, expected);
    assert.equal(JSON.stringify(reply.body).includes('private-sentinel'), false);
  });
test('only owners can cancel; foreign admins and malformed/immutable Event fields cannot write or audit', async (context) => {
  const application = app(context, true),
    event = new Event({ ...eventInput, _id: eid, createdBy: new mongoose.Types.ObjectId() });
  context.mock.method(Event, 'findById', async () => event);
  let saves = 0,
    audits = 0;
  context.mock.method(event, 'save', async () => {
    saves++;
    return event;
  });
  context.mock.method(History, 'create', async () => {
    audits++;
  });
  assert.equal(
    (
      await dispatch(application, {
        method: 'PATCH',
        url: '/api/events/' + eid,
        headers: bearer(),
        body: '{"status":"cancelled"}',
      })
    ).status,
    403,
  );
  event.createdBy = new mongoose.Types.ObjectId(uid);
  assert.equal(
    (
      await dispatch(application, {
        method: 'PATCH',
        url: '/api/events/' + eid,
        headers: bearer(),
        body: '{"status":"cancelled"}',
      })
    ).status,
    200,
  );
  assert.equal(event.status, 'cancelled');
  assert.equal(saves, 1);
  assert.equal(audits, 1);
  for (const body of [{ status: 'deleted' }, { createdBy: uid }, { admin: true }])
    assert.equal(
      (
        await dispatch(application, {
          method: 'PATCH',
          url: '/api/events/' + eid,
          headers: bearer(),
          body: JSON.stringify(body),
        })
      ).status,
      400,
    );
  assert.equal(saves, 1);
});
