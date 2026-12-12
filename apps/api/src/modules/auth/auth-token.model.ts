import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';

export const AUTH_TOKEN_PURPOSES = [
  'email_verification',
  'password_reset',
] as const;

export type AuthTokenPurpose = (typeof AUTH_TOKEN_PURPOSES)[number];

export interface AuthTokenRecord {
  userId: Types.ObjectId;
  purpose: AuthTokenPurpose;
  email: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type AuthTokenDocument = HydratedDocument<AuthTokenRecord>;

export const AUTH_TOKEN_MODEL_NAME = 'AuthToken';

export const authTokenSchema = new Schema<AuthTokenRecord>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    purpose: {
      type: String,
      required: true,
      enum: AUTH_TOKEN_PURPOSES,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      match: /^[0-9a-f]{64}$/,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    usedAt: {
      type: Date,
      default: null,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'auth_tokens',
    timestamps: true,
  }
);

authTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
authTokenSchema.index({ userId: 1, purpose: 1, usedAt: 1, revokedAt: 1 });

export function getAuthTokenModel(
  connection: Connection = mongoose.connection
): Model<AuthTokenRecord> {
  return (
    (connection.models[AUTH_TOKEN_MODEL_NAME] as
      | Model<AuthTokenRecord>
      | undefined) ??
    connection.model<AuthTokenRecord>(AUTH_TOKEN_MODEL_NAME, authTokenSchema)
  );
}
