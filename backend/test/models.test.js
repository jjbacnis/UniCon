/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Guards compiled model behavior using synthetic documents and mocked persistence.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const User = require('../dist/modules/users/users.model');
const Event = require('../dist/modules/events/events.model');
const EventHistory = require('../dist/modules/event-history/event-history.model');

function makeEvent(overrides = {}) {
  return new Event({
    title: 'Campus meetup',
    description: 'A synthetic test event',
    date: new Date('2030-01-15T18:00:00Z'),
    createdBy: new mongoose.Types.ObjectId(),
    lat: 43,
    lng: -79,
    ...overrides,
  });
}

test('User identity model has required verified identity/defaults and no legacy methods or fields', async () => {
  const user = new User({
    email: 'student@example.invalid',
    institutionId: new mongoose.Types.ObjectId(),
    emailVerifiedAt: new Date('2035-01-01Z'),
  });
  await user.validate();
  assert.equal(user.status, 'active');
  assert.equal(user.admin, false);
  assert.equal(user.onboardingCompletedAt, null);
  assert.equal(user.sessionMutationVersion, 0);
  for (const field of ['password', 'hashed_password', 'qrToken', 'created', 'updated'])
    assert.equal(User.schema.path(field), undefined);
  assert.equal(user.authenticate, undefined);
  assert.equal(user.hashPassword, undefined);
  assert.throws(() => new User({ email: 'student@example.invalid', password: 'removed' }));
  await assert.rejects(new User().validate(), (error) =>
    Boolean(error.errors.email && error.errors.institutionId && error.errors.emailVerifiedAt),
  );
  for (const email of ['invalid-email', ' STUDENT@example.invalid '])
    await assert.rejects(
      new User({
        email,
        institutionId: user.institutionId,
        emailVerifiedAt: user.emailVerifiedAt,
      }).validate(),
    );
});
test('all runtime schemas disable implicit collection/index creation and User identity paths are immutable', () => {
  const Institution = require('../dist/modules/institutions/institutions.model');
  for (const model of [User, Event, EventHistory, Institution]) {
    assert.equal(model.schema.options.autoCreate, false);
    assert.equal(model.schema.options.autoIndex, false);
  }
  for (const field of ['email', 'institutionId', 'emailVerifiedAt'])
    assert.equal(User.schema.path(field).options.immutable, true);
  assert.equal(User.modelName, 'Users');
  assert.equal(User.collection.name, 'users');
});

test('Event defaults and serialization preserve identifiers and remove only the version key', () => {
  const event = makeEvent({
    title: '  Campus meetup  ',
    description: '  Details  ',
    location: '  Campus  ',
  });
  assert.equal(event.title, 'Campus meetup');
  assert.equal(event.description, 'Details');
  assert.equal(event.location, 'Campus');
  assert.equal(event.status, 'published');
  assert.ok(event.createdBy instanceof mongoose.Types.ObjectId);
  event.__v = 3;
  const json = JSON.parse(JSON.stringify(event));
  assert.equal(json._id, event._id.toString());
  assert.equal(json.id, event._id.toString());
  assert.equal(json.createdBy, event.createdBy.toString());
  assert.equal('__v' in json, false);
});

test('Event retains required fields, length bounds and the current status enum', async () => {
  await assert.rejects(
    makeEvent({
      title: undefined,
      description: undefined,
      date: undefined,
      createdBy: undefined,
    }).validate(),
    (error) => ['title', 'description', 'date', 'createdBy'].every((field) => error.errors[field]),
  );
  await assert.rejects(
    makeEvent({
      title: 'a'.repeat(151),
      description: 'a'.repeat(2001),
      location: 'a'.repeat(251),
      status: 'upcoming',
    }).validate(),
    (error) => ['title', 'description', 'location', 'status'].every((field) => error.errors[field]),
  );
  for (const status of ['published', 'cancelled']) {
    await makeEvent({ status }).validate();
  }
  await assert.rejects(makeEvent({ status: 'deleted' }).validate(), (error) =>
    Boolean(error.errors.status),
  );
});

test('EventHistory validates direct Event/actor references and required action text', async () => {
  await assert.rejects(new EventHistory().validate(), (error) =>
    ['eventId', 'userId', 'action'].every((field) => error.errors[field]),
  );
  await assert.rejects(
    new EventHistory({
      eventId: 'invalid-event',
      userId: 'invalid-user',
      action: 'Event created',
    }).validate(),
    (error) =>
      error.errors.eventId.name === 'CastError' && error.errors.userId.name === 'CastError',
  );
  const history = new EventHistory({
    eventId: new mongoose.Types.ObjectId(),
    userId: new mongoose.Types.ObjectId(),
    action: 'Event created',
  });
  await history.validate();
  assert.ok(history.eventId instanceof mongoose.Types.ObjectId);
  assert.ok(history.userId instanceof mongoose.Types.ObjectId);
});

test('Event and EventHistory receive timestamps before mocked insertions', async (context) => {
  const event = makeEvent();
  const history = new EventHistory({
    eventId: event._id,
    userId: event.createdBy,
    action: 'Event created',
  });
  for (const [model, document] of [
    [Event, event],
    [EventHistory, history],
  ]) {
    const insert = context.mock.method(model.collection, 'insertOne', async (record) => {
      assert.ok(record.createdAt instanceof Date);
      assert.ok(record.updatedAt instanceof Date);
      return { acknowledged: true, insertedId: record._id };
    });
    await document.save();
    assert.equal(insert.mock.callCount(), 1);
    assert.ok(document.createdAt instanceof Date);
    assert.ok(document.updatedAt instanceof Date);
  }
});
