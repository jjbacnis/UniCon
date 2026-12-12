/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Validates compiled Event documents in memory without MongoDB access.
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const Event = require('../dist/modules/events/events.model');

function makeEvent(coordinates = {}) {
    return new Event({
        title: 'Campus meetup',
        description: 'Meet on campus',
        date: new Date(),
        createdBy: new mongoose.Types.ObjectId(),
        lat: 43.7855,
        lng: -79.2272,
        ...coordinates
    });
}

test('events require map coordinates', async () => {
    await assert.rejects(
        makeEvent({ lat: undefined, lng: undefined }).validate(),
        error => Boolean(error.errors.lat && error.errors.lng)
    );
});

test('event coordinates must be within geographic bounds', async () => {
    await assert.rejects(
        makeEvent({ lat: 91, lng: -181 }).validate(),
        error => Boolean(error.errors.lat && error.errors.lng)
    );
});

test('event coordinates accept geographic boundary values', async () => {
    await makeEvent({ lat: -90, lng: 180 }).validate();
});
