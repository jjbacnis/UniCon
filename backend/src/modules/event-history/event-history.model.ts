/**
 * @file event-history.model.ts
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Stores Event/actor references and action text with automatic audit timestamps.
 */

import mongoose = require('mongoose');

const EventHistorySchema = new mongoose.Schema(
  {
    eventId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Event',
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Users',
      required: true,
    },
    action: {
      type: String,
      required: true,
    },
  },
  {
    autoCreate: false,
    autoIndex: false,
    timestamps: true,
  },
);

// Reference and timestamp types are inferred separately from hydrated documents.
const EventHistory = mongoose.model('EventHistory', EventHistorySchema);

export = EventHistory;
