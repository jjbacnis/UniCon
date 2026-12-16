/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Stores verified institutional identities; explicit DTOs own serialization and P6 owns profile mutations.
 */
import mongoose = require('mongoose');
import { normalizedEmailSchema } from './users.identity';
import { userEmailIndex } from './users.indexes';
const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      immutable: true,
      validate: (value: string) => normalizedEmailSchema.safeParse(value).data === value,
    },
    emailVerifiedAt: { type: Date, required: true, immutable: true },
    institutionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
      immutable: true,
    },
    firstName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    avatarUrl: { type: String },
    onboardingCompletedAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ['active', 'suspended', 'deleted'],
      default: 'active',
      required: true,
    },
    admin: { type: Boolean, default: false, required: true },
    sessionMutationVersion: {
      type: Number,
      default: 0,
      select: false,
      required: true,
      min: 0,
      max: Number.MAX_SAFE_INTEGER - 1,
      validate: Number.isSafeInteger,
    },
  },
  { collection: 'users', timestamps: true, strict: 'throw', autoCreate: false, autoIndex: false },
);
userSchema.index(userEmailIndex.key, { name: userEmailIndex.name, unique: userEmailIndex.unique });
const User = mongoose.model('Users', userSchema);
export = User;
