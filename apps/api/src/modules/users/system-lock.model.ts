import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
} from 'mongoose';

export const ACTIVE_ADMIN_GUARD_ID = 'active_admin_guard' as const;
export const SYSTEM_LOCK_MODEL_NAME = 'SystemLock';

export interface SystemLockRecord {
  _id: string;
  version: number;
  updatedAt: Date;
}

export type SystemLockDocument = HydratedDocument<SystemLockRecord>;

/**
 * Shared singleton lock/guard documents used to serialize critical cross-document
 * invariants under MongoDB WiredTiger Snapshot Isolation (preventing write skew).
 */
export const systemLockSchema = new Schema<SystemLockRecord>(
  {
    _id: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    version: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    updatedAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
  },
  {
    collection: 'system_locks',
    timestamps: false,
    versionKey: false,
  }
);

export function getSystemLockModel(
  connection: Connection = mongoose.connection
): Model<SystemLockRecord> {
  return (
    (connection.models[SYSTEM_LOCK_MODEL_NAME] as
      | Model<SystemLockRecord>
      | undefined) ??
    connection.model<SystemLockRecord>(SYSTEM_LOCK_MODEL_NAME, systemLockSchema)
  );
}
