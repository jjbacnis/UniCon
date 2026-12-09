/**
 * @file events.js (controller)
 * Handles event CRUD: list all events, get one by ID, create, update and
 * delete. New events are stamped with the logged-in user as createdBy.
 * Only the creator or an admin can update an event. Errors are passed to
 * the central error handler with next(err).
 */

const Event = require('../models/events');
const EventHistory = require('../models/eventHistory');

// Get all events
module.exports.getEvents = async (req, res, next) => {
    try {
        const events = await Event.find();

        res.json({
            success: true,
            events
        });
    } catch (err) {
        next(err);
    }
};

// Get one event by ID
module.exports.getEventById = async (req, res, next) => {
    try {
        const event = await Event.findById(req.params.id);
        console.log(`Event: ${event.title} found`);

        if (!event) {
            return res.status(404).json({
                success: false,
                message: 'Event not found'
            });
        }

        res.json({
            success: true,
            event
        });
    } catch (err) {
        next(err);
    }
};

// Create an event
module.exports.createEvent = async (req, res, next) => {
    try {
        const event = await Event.create({
            ...req.body,
            createdBy: req.auth.id
        });

        await EventHistory.create({
            eventId: event._id,
            userId: req.auth.id,
            action: 'Event created'
        });

        res.status(201).json({
            success: true,
            event
        });
    } catch (err) {
        next(err);
    }
};

// Update an event
module.exports.updateEvent = async (req, res, next) => {
    try {
        const event = await Event.findById(req.params.id);

        if (!event) {
            return res.status(404).json({
                success: false,
                message: 'Event not found'
            });
        }

        if (
            event.createdBy &&
            event.createdBy.toString() !== req.auth.id &&
            !req.auth.admin
        ) {
            return res.status(403).json({
                success: false,
                message: 'Not authorized'
            });
        }

        Object.assign(event, req.body);
        await event.save();

        await EventHistory.create({
            eventId: event._id,
            userId: req.auth.id,
            action: 'Event updated'
        });

        res.json({
            success: true,
            event
        });
    } catch (err) {
        next(err);
    }
};

// Delete an event
module.exports.deleteEvent = async (req, res, next) => {
    try {
        const event = await Event.findByIdAndDelete(req.params.id);

        if (!event) {
            return res.status(404).json({
                success: false,
                message: 'Event not found'
            });
        }

        await EventHistory.create({
            eventId: event._id,
            userId: req.auth.id,
            action: 'Event deleted'
        });

        res.json({
            success: true,
            message: 'Event deleted successfully'
        });
    } catch (err) {
        next(err);
    }
};

module.exports.getEventHistory = async (req, res, next) => {
    try {
        const history = await EventHistory.find({
            eventId: req.params.id
        });

        res.json({
            success: true,
            history
        });
    } catch (err) {
        next(err);
    }
};