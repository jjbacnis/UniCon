/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Stores verified institutional identities; explicit DTOs own serialization and P6 owns profile mutations.
 */
import mongoose = require('mongoose');
import { normalizedEmailSchema } from './users.identity';
import { userEmailIndex } from './users.indexes';
import { selfProfileFieldsSchema } from './users.profile.validation';
// Optional persisted extensions are initialized by completion, never hydration or startup.
const embeddedOptions = { _id: false, id: false, strict: 'throw' as const };
const nullableText = { type: String };
const educationSchema = new mongoose.Schema(
  {
    program: nullableText,
    semester: {
      type: Number,
      min: 1,
      max: 30,
      validate: (value: number | null) => value === null || Number.isInteger(value),
    },
    expectedGraduation: nullableText,
  },
  embeddedOptions,
);
const lifestyleSchema = new mongoose.Schema(
  {
    homeCountry: nullableText,
    city: nullableText,
    housing: nullableText,
    languages: { type: [String], default: undefined },
  },
  embeddedOptions,
);
const fieldVisibility = { type: String, enum: ['everyone', 'friends', 'onlyMe'], required: true };
const privacyFieldsSchema = new mongoose.Schema(
  {
    lastName: fieldVisibility,
    birthday: fieldVisibility,
    bio: fieldVisibility,
    program: fieldVisibility,
    semester: fieldVisibility,
    expectedGraduation: fieldVisibility,
    homeCountry: fieldVisibility,
    city: fieldVisibility,
    housing: fieldVisibility,
    languages: fieldVisibility,
  },
  embeddedOptions,
);
const privacySchema = new mongoose.Schema(
  {
    profile: { type: String, enum: ['private', 'everyone', 'friends'], required: true },
    presence: { type: String, enum: ['hidden', 'everyone', 'friends'], required: true },
    fields: { type: privacyFieldsSchema, required: true },
  },
  embeddedOptions,
);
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
    birthday: {
      type: String,
      validate: (value: unknown) => selfProfileFieldsSchema.shape.birthday.safeParse(value).success,
    },
    bio: {
      type: String,
      validate: (value: unknown) => selfProfileFieldsSchema.shape.bio.safeParse(value).success,
    },
    education: {
      type: educationSchema,
      default: undefined,
      validate: (value: mongoose.Types.Subdocument | null) =>
        value !== null &&
        selfProfileFieldsSchema.shape.education.safeParse(value.toObject()).success,
    },
    lifestyle: {
      type: lifestyleSchema,
      default: undefined,
      validate: (value: mongoose.Types.Subdocument | null) =>
        value !== null &&
        selfProfileFieldsSchema.shape.lifestyle.safeParse(value.toObject()).success,
    },
    privacy: {
      type: privacySchema,
      default: undefined,
      validate: (value: mongoose.Types.Subdocument | null) =>
        value !== null && selfProfileFieldsSchema.shape.privacy.safeParse(value.toObject()).success,
    },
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
