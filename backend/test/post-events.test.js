/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks linked-Event validation, legacy privacy exclusion and safe DTOs without database access.
 */
const assert = require('node:assert/strict');
const test = require('node:test');
const { Types } = require('mongoose');
const { postBodySchema } = require('../dist/modules/posts/posts.validation');
const { toOwnEventPreview } = require('../dist/modules/events/events.publication');
const { toOwnPostDTO } = require('../dist/modules/posts/posts.dto');
const Event = require('../dist/modules/events/events.model');
const events = require('../dist/modules/events/events.service');
const input = () => ({
  title: 'Campus study group',
  date: '2030-01-02T17:00:00-05:00',
  durationMinutes: 90,
  location: 'Campus library',
  participantLimit: 20,
  tags: ['study'],
  checkInEnabled: true,
});
test('Post Event input rejects ownership, visibility, invalid time and unbounded fields', () => {
  assert.equal(
    postBodySchema.safeParse({ content: 'Study together', event: input() }).success,
    true,
  );
  for (const patch of [
    { createdBy: 'a'.repeat(24) },
    { visibility: 'everyone' },
    { institutionId: 'b'.repeat(24) },
    { date: '2030-01-02T17:00:00' },
    { durationMinutes: 0 },
    { durationMinutes: 43201 },
    { participantLimit: 0 },
    { tags: ['study', 'STUDY'] },
    { checkInEnabled: 'true' },
  ])
    assert.equal(
      postBodySchema.safeParse({ content: 'Study together', event: { ...input(), ...patch } })
        .success,
      false,
    );
});
test('Event preview and linked Post use explicit allowlists and reject malformed persisted data', () => {
  const row = {
    ...input(),
    _id: new Types.ObjectId(),
    date: new Date(input().date),
    status: 'published',
  };
  const preview = toOwnEventPreview(row);
  assert.deepEqual(
    Object.keys(preview).sort(),
    [
      'id',
      'title',
      'date',
      'durationMinutes',
      'location',
      'participantLimit',
      'tags',
      'checkInEnabled',
      'status',
    ].sort(),
  );
  assert.throws(() => toOwnEventPreview({ ...row, createdBy: new Types.ObjectId() }));
  assert.throws(() => toOwnEventPreview({ ...row, durationMinutes: -1 }));
  const post = toOwnPostDTO(
    {
      _id: new Types.ObjectId(),
      content: 'Study together',
      createdAt: new Date(),
      eventId: row._id,
    },
    'Student',
    preview,
  );
  assert.equal(post.eventId, preview.id);
  assert.throws(() =>
    toOwnPostDTO(
      {
        _id: new Types.ObjectId(),
        content: 'Study together',
        createdAt: new Date(),
        eventId: new Types.ObjectId(),
      },
      'Student',
      preview,
    ),
  );
  const unavailable = toOwnPostDTO(
    {
      _id: new Types.ObjectId(),
      content: 'Study together',
      createdAt: new Date(),
      eventId: row._id,
    },
    'Student',
  );
  assert.equal(Object.hasOwn(unavailable, 'eventId'), false);
  assert.equal(Object.hasOwn(unavailable, 'event'), false);
});
test('Legacy public/shared Event reads exclude private composer Events', async () => {
  const originalFind = Event.find;
  const originalById = Event.findById;
  try {
    Event.find = (query) => {
      assert.deepEqual(query, { visibility: { $exists: false } });
      return [];
    };
    Event.findById = () => ({ visibility: 'onlyMe', title: 'Private' });
    assert.deepEqual(await events.getEvents(), []);
    assert.equal(await events.getEventById('a'.repeat(24)), null);
    assert.equal(
      (await events.updateEvent('a'.repeat(24), { title: 'Changed' }, { id: 'b'.repeat(24) })).kind,
      'not-found',
    );
    Event.findById = () => ({ title: 'Legacy synthetic event' });
    assert.equal((await events.getEventById('a'.repeat(24))).title, 'Legacy synthetic event');
  } finally {
    Event.find = originalFind;
    Event.findById = originalById;
  }
});
test('Private text-location Events need no fabricated map coordinates; legacy Events still require them', async () => {
  const event = new Event({
    ...input(),
    description: 'Study together',
    visibility: 'onlyMe',
    institutionId: new Types.ObjectId(),
    createdBy: new Types.ObjectId(),
  });
  await event.validate();
  event.visibility = undefined;
  await assert.rejects(event.validate(), (error) => !!error.errors.lat && !!error.errors.lng);
});
