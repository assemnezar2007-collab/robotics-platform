import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  PRODUCT_STATUSES,
  PRODUCT_TYPES,
  type ProductImageDto,
  type ProductOptionDefinitionDto,
  type ProductSpecDto,
  type ProductStatus,
  type ProductType,
} from '@robotics-platform/shared';

export interface ProductStatsRecord {
  averageRating: number;
  reviewCount: number;
  totalSold: number;
}

export interface ProductRecord {
  _id: Types.ObjectId;
  name: string;
  nameAr: string | null;
  slug: string;
  productType: ProductType;
  brand: string;
  mpn: string | null;
  categoryId: Types.ObjectId;
  shortDescription: string;
  shortDescriptionAr: string | null;
  description: string;
  descriptionAr: string | null;
  images: ProductImageDto[];
  datasheetUrl: string | null;
  pinoutImageUrl: string | null;
  specs: ProductSpecDto[];
  bundleCourseIds: Types.ObjectId[];
  relatedCourseIds: Types.ObjectId[];
  optionDefinitions: ProductOptionDefinitionDto[];
  minPrice: number;
  maxPrice: number;
  status: ProductStatus;
  stats: ProductStatsRecord;
  tags: string[];
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ProductDocument = HydratedDocument<ProductRecord>;

export const PRODUCT_MODEL_NAME = 'Product';

const productImageSubSchema = new Schema<ProductImageDto>(
  {
    url: { type: String, required: true, trim: true, maxlength: 2048 },
    alt: { type: String, default: '', trim: true, maxlength: 200 },
    isPrimary: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const productSpecSubSchema = new Schema<ProductSpecDto>(
  {
    group: { type: String, required: true, trim: true, maxlength: 80 },
    key: { type: String, required: true, trim: true, maxlength: 80 },
    value: { type: String, required: true, trim: true, maxlength: 200 },
    unit: { type: String, trim: true, maxlength: 32 },
  },
  { _id: false }
);

const productOptionSubSchema = new Schema<ProductOptionDefinitionDto>(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    values: { type: [String], required: true },
  },
  { _id: false }
);

const productStatsSubSchema = new Schema<ProductStatsRecord>(
  {
    averageRating: { type: Number, default: 0, min: 0, max: 5 },
    reviewCount: { type: Number, default: 0, min: 0 },
    totalSold: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

export const productSchema = new Schema<ProductRecord>(
  {
    name: { type: String, required: true, trim: true, maxlength: 180 },
    nameAr: { type: String, default: null, trim: true, maxlength: 180 },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 120,
    },
    productType: {
      type: String,
      enum: PRODUCT_TYPES,
      default: 'physical',
    },
    brand: { type: String, required: true, trim: true, maxlength: 100 },
    mpn: { type: String, default: null, trim: true, maxlength: 100 },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      required: true,
    },
    shortDescription: { type: String, required: true, trim: true, maxlength: 500 },
    shortDescriptionAr: { type: String, default: null, trim: true, maxlength: 500 },
    description: { type: String, required: true, trim: true, maxlength: 10_000 },
    descriptionAr: { type: String, default: null, trim: true, maxlength: 10_000 },
    images: { type: [productImageSubSchema], default: [] },
    datasheetUrl: { type: String, default: null, trim: true, maxlength: 2048 },
    pinoutImageUrl: { type: String, default: null, trim: true, maxlength: 2048 },
    specs: { type: [productSpecSubSchema], default: [] },
    bundleCourseIds: { type: [Schema.Types.ObjectId], default: [] },
    relatedCourseIds: { type: [Schema.Types.ObjectId], default: [] },
    optionDefinitions: { type: [productOptionSubSchema], default: [] },
    minPrice: { type: Number, default: 0, min: 0 },
    maxPrice: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: PRODUCT_STATUSES,
      default: 'draft',
    },
    stats: {
      type: productStatsSubSchema,
      default: () => ({ averageRating: 0, reviewCount: 0, totalSold: 0 }),
    },
    tags: { type: [String], default: [] },
    deletedAt: { type: Date, default: null },
  },
  {
    collection: 'products',
    timestamps: true,
    versionKey: false,
  }
);

productSchema.index(
  { slug: 1 },
  {
    unique: true,
    partialFilterExpression: { deletedAt: { $type: 'null' } },
  }
);
productSchema.index({ categoryId: 1, status: 1, deletedAt: 1 });
productSchema.index({ brand: 1, status: 1, deletedAt: 1 });
productSchema.index({ minPrice: 1, maxPrice: 1, status: 1 });
productSchema.index({ 'specs.key': 1, 'specs.value': 1 });
productSchema.index({ tags: 1, status: 1 });

export function getProductModel(
  connection: Connection = mongoose.connection
): Model<ProductRecord> {
  return (
    (connection.models[PRODUCT_MODEL_NAME] as Model<ProductRecord> | undefined) ??
    connection.model<ProductRecord>(PRODUCT_MODEL_NAME, productSchema)
  );
}
