import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import { ALL_ROLES, type Role } from '@robotics-platform/shared';

export interface AuditLogRecord {
  actorId: Types.ObjectId | null;
  actorRoles: Role[];
  action: string;
  resourceType: string;
  resourceId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ipAddress: string | null;
  requestId: string | null;
  createdAt: Date;
}

export type AuditLogDocument = HydratedDocument<AuditLogRecord>;

export const AUDIT_LOG_MODEL_NAME = 'AuditLog';

const IMMUTABLE_MUTATION_ERROR =
  'Audit logs are strictly append-only and cannot be modified or deleted';

/**
 * Append-only security & operational audit log collection.
 *
 * Production database deployment note: the application MongoDB role for `audit_logs`
 * should be restricted to `insert` and `find` only (no `update` or `remove` privileges)
 * to enforce immutability at the database layer in addition to these application guards.
 */
export const auditLogSchema = new Schema<AuditLogRecord>(
  {
    actorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    actorRoles: {
      type: [String],
      enum: ALL_ROLES,
      default: [],
    },
    action: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    resourceType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    resourceId: {
      type: String,
      default: null,
      maxlength: 128,
    },
    before: {
      type: Schema.Types.Mixed,
      default: null,
    },
    after: {
      type: Schema.Types.Mixed,
      default: null,
    },
    ipAddress: {
      type: String,
      default: null,
      maxlength: 64,
    },
    requestId: {
      type: String,
      default: null,
      maxlength: 128,
    },
    createdAt: {
      type: Date,
      default: () => new Date(),
      immutable: true,
    },
  },
  {
    collection: 'audit_logs',
    timestamps: false,
    versionKey: false,
  }
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ actorId: 1, createdAt: -1 });
auditLogSchema.index({ resourceType: 1, resourceId: 1, createdAt: -1 });

auditLogSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error(IMMUTABLE_MUTATION_ERROR);
  }
});

auditLogSchema.pre('updateOne', { document: true, query: true }, function () {
  throw new Error(IMMUTABLE_MUTATION_ERROR);
});

auditLogSchema.pre('deleteOne', { document: true, query: true }, function () {
  throw new Error(IMMUTABLE_MUTATION_ERROR);
});

for (const hook of [
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteMany',
  'findOneAndDelete',
] as const) {
  auditLogSchema.pre(hook, function () {
    throw new Error(IMMUTABLE_MUTATION_ERROR);
  });
}

const MUTATING_BULK_WRITE_KEYS = [
  'updateOne',
  'updateMany',
  'replaceOne',
  'deleteOne',
  'deleteMany',
] as const;

const guardedBulkWriteModels = new WeakSet<object>();

function ensureBulkWriteImmutabilityGuard(model: Model<AuditLogRecord>): void {
  if (
    guardedBulkWriteModels.has(model) ||
    typeof model.bulkWrite !== 'function'
  ) {
    return;
  }
  guardedBulkWriteModels.add(model);

  const originalBulkWrite = model.bulkWrite.bind(model);
  model.bulkWrite = (async function guardedAuditBulkWrite(
    writes: Parameters<Model<AuditLogRecord>['bulkWrite']>[0],
    options?: Parameters<Model<AuditLogRecord>['bulkWrite']>[1]
  ) {
    if (Array.isArray(writes)) {
      for (const op of writes) {
        if (op && typeof op === 'object') {
          for (const forbiddenKey of MUTATING_BULK_WRITE_KEYS) {
            if (forbiddenKey in op) {
              throw new Error(IMMUTABLE_MUTATION_ERROR);
            }
          }
        }
      }
    }
    return originalBulkWrite(writes, options);
  }) as Model<AuditLogRecord>['bulkWrite'];
}

export function getAuditLogModel(
  connection: Connection = mongoose.connection
): Model<AuditLogRecord> {
  const model =
    (connection.models[AUDIT_LOG_MODEL_NAME] as Model<AuditLogRecord> | undefined) ??
    connection.model<AuditLogRecord>(AUDIT_LOG_MODEL_NAME, auditLogSchema);
  ensureBulkWriteImmutabilityGuard(model);
  return model;
}
