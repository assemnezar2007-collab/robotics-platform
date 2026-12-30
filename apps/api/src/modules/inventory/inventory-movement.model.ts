import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  INVENTORY_MOVEMENT_TYPES,
  INVENTORY_REFERENCE_TYPES,
  type InventoryMovementType,
  type InventoryReferenceType,
} from '@robotics-platform/shared';

export interface InventoryMovementRecord {
  _id: Types.ObjectId;
  variantId: Types.ObjectId;
  sku: string;
  type: InventoryMovementType;
  quantityDelta: number;
  onHandAfter: number;
  reservedAfter: number;
  referenceType: InventoryReferenceType;
  referenceId: string | null;
  reason: string;
  actorId: Types.ObjectId | null;
  createdAt: Date;
}

export type InventoryMovementDocument =
  HydratedDocument<InventoryMovementRecord>;

export const INVENTORY_MOVEMENT_MODEL_NAME = 'InventoryMovement';

const IMMUTABLE_LEDGER_ERROR =
  'Inventory movements are strictly append-only and cannot be modified or deleted';

export const inventoryMovementSchema = new Schema<InventoryMovementRecord>(
  {
    variantId: {
      type: Schema.Types.ObjectId,
      ref: 'ProductVariant',
      required: true,
    },
    sku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 64,
    },
    type: {
      type: String,
      enum: INVENTORY_MOVEMENT_TYPES,
      required: true,
    },
    quantityDelta: {
      type: Number,
      required: true,
    },
    onHandAfter: {
      type: Number,
      required: true,
      min: 0,
    },
    reservedAfter: {
      type: Number,
      required: true,
      min: 0,
    },
    referenceType: {
      type: String,
      enum: INVENTORY_REFERENCE_TYPES,
      required: true,
    },
    referenceId: {
      type: String,
      default: null,
      maxlength: 128,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    actorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    createdAt: {
      type: Date,
      default: () => new Date(),
      immutable: true,
    },
  },
  {
    collection: 'inventory_movements',
    timestamps: false,
    versionKey: false,
  }
);

inventoryMovementSchema.index({ variantId: 1, createdAt: -1 });
inventoryMovementSchema.index({ sku: 1, createdAt: -1 });
inventoryMovementSchema.index({ type: 1, createdAt: -1 });

inventoryMovementSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error(IMMUTABLE_LEDGER_ERROR);
  }
});

inventoryMovementSchema.pre(
  'updateOne',
  { document: true, query: true },
  function () {
    throw new Error(IMMUTABLE_LEDGER_ERROR);
  }
);

inventoryMovementSchema.pre(
  'deleteOne',
  { document: true, query: true },
  function () {
    throw new Error(IMMUTABLE_LEDGER_ERROR);
  }
);

for (const hook of [
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteMany',
  'findOneAndDelete',
] as const) {
  inventoryMovementSchema.pre(hook, function () {
    throw new Error(IMMUTABLE_LEDGER_ERROR);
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

function ensureBulkWriteImmutabilityGuard(
  model: Model<InventoryMovementRecord>
): void {
  if (
    guardedBulkWriteModels.has(model) ||
    typeof model.bulkWrite !== 'function'
  ) {
    return;
  }
  guardedBulkWriteModels.add(model);

  const originalBulkWrite = model.bulkWrite.bind(model);
  model.bulkWrite = (async function guardedInventoryMovementBulkWrite(
    writes: Parameters<Model<InventoryMovementRecord>['bulkWrite']>[0],
    options?: Parameters<Model<InventoryMovementRecord>['bulkWrite']>[1]
  ) {
    if (Array.isArray(writes)) {
      for (const op of writes) {
        if (op && typeof op === 'object') {
          for (const forbiddenKey of MUTATING_BULK_WRITE_KEYS) {
            if (forbiddenKey in op) {
              throw new Error(IMMUTABLE_LEDGER_ERROR);
            }
          }
        }
      }
    }
    return originalBulkWrite(writes, options);
  }) as Model<InventoryMovementRecord>['bulkWrite'];
}

export function getInventoryMovementModel(
  connection: Connection = mongoose.connection
): Model<InventoryMovementRecord> {
  const model =
    (connection.models[INVENTORY_MOVEMENT_MODEL_NAME] as
      | Model<InventoryMovementRecord>
      | undefined) ??
    connection.model<InventoryMovementRecord>(
      INVENTORY_MOVEMENT_MODEL_NAME,
      inventoryMovementSchema
    );
  ensureBulkWriteImmutabilityGuard(model);
  return model;
}
