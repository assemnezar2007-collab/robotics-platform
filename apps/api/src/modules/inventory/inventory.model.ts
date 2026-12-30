import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';

export interface InventoryRecord {
  _id: Types.ObjectId;
  variantId: Types.ObjectId;
  productId: Types.ObjectId;
  sku: string;
  onHand: number;
  reserved: number;
  lowStockThreshold: number;
  warehouseLocation: string;
  allowBackorder: boolean;
  isActive: boolean;
  deletedAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export type InventoryDocument = HydratedDocument<InventoryRecord>;

export const INVENTORY_MODEL_NAME = 'Inventory';

export const inventorySchema = new Schema<InventoryRecord>(
  {
    variantId: {
      type: Schema.Types.ObjectId,
      ref: 'ProductVariant',
      required: true,
    },
    productId: {
      type: Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    sku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 64,
    },
    onHand: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    reserved: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    lowStockThreshold: {
      type: Number,
      required: true,
      min: 0,
      default: 5,
    },
    warehouseLocation: {
      type: String,
      required: true,
      trim: true,
      maxlength: 64,
      default: 'MAIN',
    },
    allowBackorder: {
      type: Boolean,
      default: false,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    version: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    collection: 'inventory',
    timestamps: true,
    versionKey: false,
  }
);

inventorySchema.index({ variantId: 1 }, { unique: true });
inventorySchema.index(
  { sku: 1 },
  {
    unique: true,
    partialFilterExpression: { deletedAt: { $type: 'null' } },
  }
);
inventorySchema.index({ productId: 1, deletedAt: 1, isActive: 1 });
inventorySchema.index({ deletedAt: 1, onHand: 1, reserved: 1, lowStockThreshold: 1 });

export function getInventoryModel(
  connection: Connection = mongoose.connection
): Model<InventoryRecord> {
  return (
    (connection.models[INVENTORY_MODEL_NAME] as
      | Model<InventoryRecord>
      | undefined) ??
    connection.model<InventoryRecord>(INVENTORY_MODEL_NAME, inventorySchema)
  );
}
