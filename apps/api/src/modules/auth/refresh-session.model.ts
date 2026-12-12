import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';

export const REFRESH_REVOKE_REASONS = [
  'rotated',
  'logout',
  'logout_all',
  'reuse_detected',
  'password_reset',
  'password_change',
  'role_change',
  'account_suspended',
  'expired',
] as const;

export type RefreshRevokeReason = (typeof REFRESH_REVOKE_REASONS)[number];

export interface RefreshSessionRecord {
  userId: Types.ObjectId;
  tokenFamilyId: string;
  tokenHash: string;
  replacedByTokenHash: string | null;
  userAgent: string;
  ipAddress: string;
  familyExpiresAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: RefreshRevokeReason | null;
  createdAt: Date;
  updatedAt: Date;
}

export type RefreshSessionDocument = HydratedDocument<RefreshSessionRecord>;

export const REFRESH_SESSION_MODEL_NAME = 'RefreshSession';

export const refreshSessionSchema = new Schema<RefreshSessionRecord>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    tokenFamilyId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      match: /^[0-9a-f]{64}$/,
    },
    replacedByTokenHash: {
      type: String,
      default: null,
    },
    userAgent: {
      type: String,
      default: 'unknown',
      maxlength: 512,
    },
    ipAddress: {
      type: String,
      default: 'unknown',
      maxlength: 64,
    },
    familyExpiresAt: {
      type: Date,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedReason: {
      type: String,
      enum: [...REFRESH_REVOKE_REASONS, null],
      default: null,
    },
  },
  {
    collection: 'refresh_sessions',
    timestamps: true,
  }
);

// Auto-remove sessions only AFTER their expiration timestamp so revoked tokens
// remain queryable for reuse detection throughout their active TTL window.
refreshSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
refreshSessionSchema.index({ userId: 1, revokedAt: 1 });
refreshSessionSchema.index({ tokenFamilyId: 1 });

export function getRefreshSessionModel(
  connection: Connection = mongoose.connection
): Model<RefreshSessionRecord> {
  return (
    (connection.models[REFRESH_SESSION_MODEL_NAME] as
      | Model<RefreshSessionRecord>
      | undefined) ??
    connection.model<RefreshSessionRecord>(
      REFRESH_SESSION_MODEL_NAME,
      refreshSessionSchema
    )
  );
}
