/**
 * @file events.ts (model)
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Mongoose schema for events: title, description, text and map location,
 * date, creator, and status. Timestamps are added automatically.
 */

import mongoose = require('mongoose');

const EventSchema = new mongoose.Schema({
    title: {
        type: String,
        required: [true, 'Title is required'],
        trim: true,
        maxlength: [150, 'Title cannot exceed 150 characters']
    },
    description: {
        type: String,
        required: [true, 'Description is required'],
        trim: true,
        maxlength: [2000, 'Description cannot exceed 2000 characters']
    },
    location: {
        type: String,
        trim: true,
        maxlength: [250, 'Location cannot exceed 250 characters']
    },
    lat: {
        type: Number,
        required: [true, 'Choose a map location'],
        min: [-90, 'Latitude must be between -90 and 90'],
        max: [90, 'Latitude must be between -90 and 90']
    },
    lng: {
        type: Number,
        required: [true, 'Choose a map location'],
        min: [-180, 'Longitude must be between -180 and 180'],
        max: [180, 'Longitude must be between -180 and 180']
    },
    date: {
        type: Date,
        required: [true, 'Date is required']
    },
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Users',
        required: true,
    },
    status: {
        type: String,
        enum: ['published', 'cancelled', 'deleted'],
        default: 'published'
    }
}, {
    timestamps: true,
    toJSON: {
        virtuals: true,
        transform: function (doc, ret: { __v?: number }) {
            delete ret.__v;
        }
    }
});

// Infer field, ObjectId reference and timestamp types from the unchanged schema.
const Event = mongoose.model('Event', EventSchema);

export = Event;
