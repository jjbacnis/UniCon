const mongoose = require('mongoose');

const EventHistorySchema = new mongoose.Schema({
    eventId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Event',
        required: true
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Users',
        required: true
    },
    action: {
        type: String,
        required: true
    }
}, {
    timestamps: true
});

module.exports = mongoose.model('EventHistory', EventHistorySchema);