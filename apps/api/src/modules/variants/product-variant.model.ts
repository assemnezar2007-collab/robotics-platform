import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import type { VariantDimensionsDto } from '@robotics-platform/shared';

export interface ProductVariantRecord {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  sku: string;
  barcode: string | null;
  title: string;
  attributes: Record<string, string>;
  price: number;
  compareAtPrice: number | null;
  costPrice?: number;
  weightGrams: number;
  dimensionsCm: VariantDimensionsDto | null;
  imageUrl: string | null;
  isDefault: boolean;
  isActive: boolean;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ProductVariantDocument = HydratedDocument<ProductVariantRecord>;

export const PRODUCT_VARIANT_MODEL_NAME = 'ProductVariant';

const dimensionsSchema = new Schema<VariantDimensionsDto>(
  {
    length: { type: Number, required: true, min: 0 },
    width: { type: Number, required: true, min: 0 },
    height: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

export const productVariantSchema = new Schema<ProductVariantRecord>(
  {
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
    barcode: {
      type: String,
      default: null,
      trim: true,
      maxlength: 64,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 180,
    },
    attributes: {
      type: Schema.Types.Mixed,
      default: () => ({}),
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    compareAtPrice: {
      type: Number,
      default: null,
      min: 0,
    },
    costPrice: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      select: false,
    },
    weightGrams: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    dimensionsCm: {
      type: dimensionsSchema,
      default: null,
    },
    imageUrl: {
      type: String,
      default: null,
      trim: true,
      maxlength: 2048,
    },
    isDefault: {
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
  },
  {
    collection: 'product_variants',
    timestamps: true,
    versionKey: false,
  }
);

productVariantSchema.index(
  { sku: 1 },
  {
    unique: true,
    partialFilterExpression: { deletedAt: { $type: 'null' } },
  }
);
productVariantSchema.index({ productId: 1, deletedAt: 1, isActive: 1 });

export function getProductVariantModel(
  connection: Connection = mongoose.connection
): Model<ProductVariantRecord> {
  return (
    (connection.models[PRODUCT_VARIANT_MODEL_NAME] as
      | Model<ProductVariantRecord>
      | undefined) ??
    connection.model<ProductVariantRecord>(
      PRODUCT_VARIANT_MODEL_NAME,
      productVariantSchema
    )
  );
}
