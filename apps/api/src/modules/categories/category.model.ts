import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import { CATEGORY_TYPES, type CategoryType } from '@robotics-platform/shared';

export interface CategoryRecord {
  _id: Types.ObjectId;
  type: CategoryType;
  name: string;
  nameAr: string | null;
  slug: string;
  description: string | null;
  descriptionAr: string | null;
  iconUrl: string | null;
  parentId: Types.ObjectId | null;
  ancestors: Types.ObjectId[];
  sortOrder: number;
  isActive: boolean;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type CategoryDocument = HydratedDocument<CategoryRecord>;

export const CATEGORY_MODEL_NAME = 'Category';

export const categorySchema = new Schema<CategoryRecord>(
  {
    type: {
      type: String,
      enum: CATEGORY_TYPES,
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    nameAr: {
      type: String,
      default: null,
      trim: true,
      maxlength: 120,
    },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 120,
    },
    description: {
      type: String,
      default: null,
      trim: true,
      maxlength: 500,
    },
    descriptionAr: {
      type: String,
      default: null,
      trim: true,
      maxlength: 500,
    },
    iconUrl: {
      type: String,
      default: null,
      trim: true,
      maxlength: 2048,
    },
    parentId: {
      type: Schema.Types.ObjectId,
      ref: CATEGORY_MODEL_NAME,
      default: null,
    },
    ancestors: {
      type: [Schema.Types.ObjectId],
      default: [],
    },
    sortOrder: {
      type: Number,
      default: 0,
      min: 0,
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
    collection: 'categories',
    timestamps: true,
    versionKey: false,
  }
);

categorySchema.index(
  { type: 1, slug: 1 },
  {
    unique: true,
    partialFilterExpression: { deletedAt: { $type: 'null' } },
  }
);
categorySchema.index({ type: 1, parentId: 1, sortOrder: 1 });
categorySchema.index({ ancestors: 1 });
categorySchema.index({ type: 1, isActive: 1, deletedAt: 1 });
categorySchema.index({ slug: 1, deletedAt: 1, isActive: 1 });

export function getCategoryModel(
  connection: Connection = mongoose.connection
): Model<CategoryRecord> {
  return (
    (connection.models[CATEGORY_MODEL_NAME] as
      | Model<CategoryRecord>
      | undefined) ??
    connection.model<CategoryRecord>(CATEGORY_MODEL_NAME, categorySchema)
  );
}
