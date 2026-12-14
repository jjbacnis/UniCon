/**
 * @file users.model.ts
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Mongoose schema for users: name, unique email, hashed password (never
 * returned in responses), QR token, status (active, suspended or deleted)
 * and an admin flag. Passwords are hashed with bcrypt, and the schema
 * provides an authenticate() method used at sign in.
 */

import mongoose = require('mongoose');
import bcrypt = require('bcryptjs');
import crypto = require('node:crypto');
const { Schema } = mongoose;

// Persisted fields exclude virtuals and document methods.
interface UserFields {
    firstName?: string;
    lastName?: string;
    email: string;
    hashed_password: string;
    qrToken: string;
    status: 'active' | 'suspended' | 'deleted';
    created: Date;
    updated: Date;
    admin: boolean;
    sessionMutationVersion?: number;
}

interface UserMethods {
    hashPassword(password: string): string;
    authenticate(password: string): boolean;
}

interface UserVirtuals {
    fullName: string;
    password?: string;
}

// Mongoose's empty query-helper generic is retained to preserve the existing type contract.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
type UserModel = mongoose.Model<UserFields, {}, UserMethods, UserVirtuals>;

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- Same empty query-helper generic.
const UserSchema = new Schema<UserFields, UserModel, UserMethods, {}, UserVirtuals>({
    firstName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    email: {
        type: String,
        unique: true,
        required: [true, 'Email is required'],
        lowercase: true,
        trim: true,
        match: [/.+\@.+\..+/, 'Please fill a valid e-mail address']
    },
    hashed_password: {
        type: String,
        required: [true, 'Password is required'],
        select: false
    },
    qrToken: {
        type: String,
        unique: true,
        sparse: true,
        default: () => crypto.randomUUID()
    },
    status: {
        type: String,
        enum: ['active', 'suspended', 'deleted'],
        default: 'active'
    },
    created: { type: Date, default: Date.now, immutable: true },
    updated: { type: Date, default: Date.now },
    admin: { type: Boolean, default: false },
    sessionMutationVersion: { type: Number, default: 0, select: false, min: 0, max: Number.MAX_SAFE_INTEGER - 1, validate: Number.isSafeInteger }
}, {
    collection: 'users',
    timestamps: false
});

UserSchema.virtual('fullName') // virtual attribute gets a full name and sets the first and last name when a full name is provided
    .get(function () {
        return [this.firstName, this.lastName].filter(Boolean).join(' ');
    })
    .set(function (fullName: string) {
        const splitName = fullName.split(' ');
        this.firstName = splitName[0] || '';
        this.lastName = splitName[1] || '';
    });


UserSchema.virtual('password')
    .set(function (password: unknown) {
        if (typeof password !== 'string' || password.length < 6) {
            throw new Error('Password must be at least 6 characters.');
        }
        this.hashed_password = bcrypt.hashSync(password, 12);
    });

UserSchema.methods.hashPassword = function (password: string): string {
    return bcrypt.hashSync(password, 12);
};

UserSchema.methods.authenticate = function (password: string): boolean {
    return bcrypt.compareSync(password, this.hashed_password);
};

UserSchema.pre('save', function () {
    this.updated = new Date();
});


// Ensure virtual fields are serialised.
UserSchema.set('toJSON', {
    virtuals: true,
    versionKey: false,
    transform: function (doc, ret: { _id?: mongoose.Types.ObjectId; hashed_password?: string }) {
        delete ret._id;
        delete ret.hashed_password;
    }
});

const User = mongoose.model<UserFields, UserModel>('Users', UserSchema);

export = User;
