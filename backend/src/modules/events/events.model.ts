/**
 * @file events.model.ts
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Mongoose schema for events: title, description, text and map location,
 * date, creator, and status. Timestamps are added automatically.
 */

import mongoose = require('mongoose');

const EventSchema = new mongoose.Schema(
  {
    visibility: { type: String, enum: ['onlyMe'] },
    institutionId: { type: mongoose.Schema.Types.ObjectId, immutable: true },
    durationMinutes: { type: Number, min: 1, max: 43200 },
    participantLimit: { type: Number, min: 1, max: 10000 },
    tags: { type: [String], default: undefined },
    checkInEnabled: { type: Boolean },
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
      maxlength: [150, 'Title cannot exceed 150 characters'],
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
      trim: true,
      maxlength: [2000, 'Description cannot exceed 2000 characters'],
    },
    location: {
      type: String,
      trim: true,
      maxlength: [250, 'Location cannot exceed 250 characters'],
    },
    lat: {
      type: Number,
      required: function (this: { visibility?: string }) {
        return this.visibility !== 'onlyMe';
      },
      min: [-90, 'Latitude must be between -90 and 90'],
      max: [90, 'Latitude must be between -90 and 90'],
    },
    lng: {
      type: Number,
      required: function (this: { visibility?: string }) {
        return this.visibility !== 'onlyMe';
      },
      min: [-180, 'Longitude must be between -180 and 180'],
      max: [180, 'Longitude must be between -180 and 180'],
    },
    date: {
      type: Date,
      required: [true, 'Date is required'],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Users',
      required: true,
    },
    status: {
      type: String,
      enum: ['published', 'cancelled'],
      default: 'published',
    },
  },
  {
    autoCreate: false,
    autoIndex: false,
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform: function (doc, ret: { __v?: number }) {
        delete ret.__v;
      },
    },
  },
);

// Infer field, ObjectId reference and timestamp types from the schema.
const Event = mongoose.model('Event', EventSchema);

export = Event;
