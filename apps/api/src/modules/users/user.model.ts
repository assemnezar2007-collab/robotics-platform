import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  ASSIGNABLE_ROLES,
  DEFAULT_USER_ROLES,
  PREFERRED_LANGUAGES,
  USER_STATUSES,
  type AssignableRole,
  type PreferredLanguage,
  type UserStatus,
} from '@robotics-platform/shared';

export interface UserAddressRecord {
  _id?: Types.ObjectId;
  label: string;
  recipientName: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postalCode?: string;
  country: string;
  isDefault: boolean;
}

export interface UserRecord {
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string;
  avatarUrl?: string;
  phone?: string;
  roles: AssignableRole[];
  preferredLanguage: PreferredLanguage;
  status: UserStatus;
  isEmailVerified: boolean;
  tokenVersion: number;
  addresses: UserAddressRecord[];
  lastLoginAt?: Date | null;
  deletedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type UserDocument = HydratedDocument<UserRecord>;

export const USER_MODEL_NAME = 'User';

const userAddressSchema = new Schema<UserAddressRecord>(
  {
    label: { type: String, required: true, trim: true, maxlength: 60 },
    recipientName: { type: String, required: true, trim: true, maxlength: 80 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    line1: { type: String, required: true, trim: true, maxlength: 200 },
    line2: { type: String, trim: true, maxlength: 200 },
    city: { type: String, required: true, trim: true, maxlength: 100 },
    state: { type: String, required: true, trim: true, maxlength: 100 },
    postalCode: { type: String, trim: true, maxlength: 20 },
    country: { type: String, required: true, trim: true, maxlength: 100 },
    isDefault: { type: Boolean, required: true, default: false },
  },
  { _id: true }
);

export const userSchema = new Schema<UserRecord>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    firstName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    lastName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    avatarUrl: {
      type: String,
      trim: true,
      maxlength: 2048,
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 20,
    },
    roles: {
      type: [String],
      required: true,
      enum: ASSIGNABLE_ROLES,
      default: () => [...DEFAULT_USER_ROLES],
      set: (values: unknown) =>
        Array.isArray(values) ? Array.from(new Set(values)) : values,
      validate: {
        validator: (roles: string[]) => Array.isArray(roles) && roles.length > 0,
        message: 'User must have at least one assignable role',
      },
    },
    preferredLanguage: {
      type: String,
      required: true,
      enum: PREFERRED_LANGUAGES,
      default: 'ar',
    },
    status: {
      type: String,
      required: true,
      enum: USER_STATUSES,
      default: 'pending_verification',
    },
    isEmailVerified: {
      type: Boolean,
      required: true,
      default: false,
    },
    tokenVersion: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: (value: number) => Number.isSafeInteger(value) && value >= 0,
        message: 'tokenVersion must be a non-negative integer',
      },
    },
    addresses: {
      type: [userAddressSchema],
      default: [],
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'users',
    timestamps: true,
  }
);

userSchema.index({ roles: 1, status: 1 });
userSchema.index({ deletedAt: 1, createdAt: -1 });

export function getUserModel(
  connection: Connection = mongoose.connection
): Model<UserRecord> {
  return (
    (connection.models[USER_MODEL_NAME] as Model<UserRecord> | undefined) ??
    connection.model<UserRecord>(USER_MODEL_NAME, userSchema)
  );
}
