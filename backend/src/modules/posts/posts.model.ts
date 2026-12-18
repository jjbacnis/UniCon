/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Stores independent text Posts with immutable author/institution and no implicit DDL.
 */

import mongoose = require('mongoose');
const postSchema = new mongoose.Schema(
  {
    authorId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    institutionId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    eventId: { type: mongoose.Schema.Types.ObjectId, immutable: true },
    content: { type: String, required: true, minlength: 1, maxlength: 300 },
    visibility: { type: String, enum: ['onlyMe'], required: true, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
  },
  { collection: 'posts', autoCreate: false, autoIndex: false, strict: 'throw', versionKey: false },
);
const Post = mongoose.model('Post', postSchema);
export = Post;
