/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks exact DTO allowlists, string IDs, ISO dates and isolation from document serialization.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const { toSelfUserDTO, toAdminUserDTO } = require('../dist/modules/users/users.dto');
const { toPublicEventDTO, toAuthenticatedEventDTO } = require('../dist/modules/events/events.dto');
const { toEventHistoryDTO } = require('../dist/modules/event-history/event-history.dto');

const id = new mongoose.Types.ObjectId('000000000000000000000001');
const ownerId = new mongoose.Types.ObjectId('000000000000000000000002');
const sentinel = 'private-synthetic-value';
const date = new Date('2030-01-15T18:00:00.000Z');
const privateFields = {
  __v: 4,
  password: sentinel,
  hashed_password: sentinel,
  qrToken: sentinel,
  institutionalData: { nested: sentinel },
  unexpected: sentinel,
  toJSON() {
    throw new Error('Full serialization is forbidden');
  },
  toObject() {
    throw new Error('Full document conversion is forbidden');
  },
};

test('SelfUserDTO exposes only approved verified identity/Institution/onboarding fields, never full serialization', () => {
  const user = {
    ...privateFields,
    _id: id,
    email: 'student@example.invalid',
    institutionId: ownerId,
    emailVerifiedAt: date,
    onboardingCompletedAt: null,
    status: 'active',
    admin: false,
  };
  const college = {
    ...privateFields,
    _id: ownerId,
    name: 'Synthetic College',
    shortName: 'Synthetic',
    slug: 'synthetic-college',
  };
  const dto = toSelfUserDTO(user, college);
  assert.deepEqual(dto, {
    id: id.toString(),
    email: user.email,
    emailVerifiedAt: date.toISOString(),
    institution: {
      id: ownerId.toString(),
      name: college.name,
      shortName: college.shortName,
      slug: college.slug,
    },
    onboardingCompletedAt: null,
    onboardingState: 'incomplete',
  });
  assert.equal(JSON.stringify(dto).includes(sentinel), false);
  assert.throws(() => toSelfUserDTO({ ...user, admin: 'true' }, college));
});

test('AdminUserDTO has a separate explicit administrative allowlist and computed display name', () => {
  const source = {
    ...privateFields,
    _id: id,
    email: 'student@example.invalid',
    admin: true,
    status: 'suspended',
  };
  assert.deepEqual(toAdminUserDTO(source), {
    id: id.toString(),
    email: source.email,
    fullName: '',
    status: 'suspended',
    admin: true,
  });
  assert.equal(JSON.stringify(toAdminUserDTO(source)).includes(sentinel), false);
});

const event = {
  ...privateFields,
  _id: id,
  title: 'Synthetic event',
  description: 'Details',
  location: 'Synthetic campus',
  date,
  lat: 43,
  lng: -79,
  status: 'published',
  createdBy: ownerId,
  participants: [sentinel],
  comments: [{ body: sentinel }],
  history: [sentinel],
  createdAt: date,
  updatedAt: date,
  canEdit: true,
};
const publicEvent = {
  id: id.toString(),
  title: event.title,
  description: event.description,
  location: event.location,
  date: date.toISOString(),
  lat: 43,
  lng: -79,
  status: 'published',
};

test('PublicEventDTO excludes identity, permissions, audit, internal fields and nested additions', () => {
  assert.deepEqual(toPublicEventDTO(event), publicEvent);
  const json = JSON.stringify(toPublicEventDTO(event));
  assert.equal(json.includes(sentinel), false);
  assert.equal(json.includes(ownerId.toString()), false);
  const expected = { ...publicEvent };
  delete expected.location;
  assert.deepEqual(toPublicEventDTO({ ...event, location: undefined }), expected);
});

test('AuthenticatedEventDTO computes canEdit from ownership rather than stored flags or admin', () => {
  for (const [actor, canEdit] of [
    [{ id: ownerId.toString(), admin: false }, true],
    [{ id: ownerId.toString(), admin: true }, true],
    [{ id: id.toString(), admin: true }, false],
    [{ id: id.toString(), admin: false }, false],
  ])
    assert.deepEqual(toAuthenticatedEventDTO(event, actor), { ...publicEvent, canEdit });
  assert.deepEqual(
    toAuthenticatedEventDTO(
      { ...event, createdBy: undefined },
      { id: ownerId.toString(), admin: true },
    ),
    { ...publicEvent, canEdit: false },
  );
});

test('EventHistoryDTO exposes explicit string entity/reference IDs and an ISO createdAt only', () => {
  const source = {
    ...privateFields,
    _id: id,
    eventId: ownerId,
    userId: id,
    action: 'Event updated',
    createdAt: date,
    updatedAt: date,
    actorEmail: sentinel,
  };
  assert.deepEqual(toEventHistoryDTO(source), {
    id: id.toString(),
    eventId: ownerId.toString(),
    userId: id.toString(),
    action: 'Event updated',
    createdAt: date.toISOString(),
  });
  assert.equal(typeof toEventHistoryDTO(source).createdAt, 'string');
  assert.equal(JSON.stringify(toEventHistoryDTO(source)).includes(sentinel), false);
});
