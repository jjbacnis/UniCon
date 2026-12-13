/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies a fresh Mongoose read retrieves synthetic Event data persisted in its private database.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const { useTestDatabase } = require('../support/database.cjs');
const Event = require('../../dist/modules/events/events.model');

useTestDatabase();

test(
  'Event save and fresh read preserve persisted identity, ownership and dates',
  { timeout: 15000 },
  async () => {
    const ownerId = '000000000000000000000001';
    const saved = await Event.create({
      title: 'Synthetic persistence event',
      description: 'Database infrastructure fixture only',
      date: '2035-01-15T18:00:00.000Z',
      lat: 0,
      lng: 0,
      createdBy: ownerId,
    });
    const reloaded = await Event.findById(saved._id);
    assert.ok(reloaded);
    assert.notStrictEqual(reloaded, saved);
    assert.equal(reloaded._id.toString(), saved._id.toString());
    assert.equal(reloaded.createdBy.toString(), ownerId);
    assert.equal(reloaded.title, 'Synthetic persistence event');
    assert.equal(reloaded.description, 'Database infrastructure fixture only');
    assert.equal(reloaded.date.toISOString(), '2035-01-15T18:00:00.000Z');
    assert.equal(reloaded.status, 'published');
    assert.ok(reloaded.createdAt instanceof Date);
    assert.equal(reloaded.createdAt.toISOString(), saved.createdAt.toISOString());
    assert.equal(await Event.countDocuments(), 1);
  },
);
