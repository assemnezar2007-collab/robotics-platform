import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  COURSE_DOMAINS,
  COURSE_LEVELS,
  COURSE_PRICING_TYPES,
  COURSE_STATUSES,
  PREFERRED_LANGUAGES,
  type CourseCompletionRulesDto,
  type CourseDomain,
  type CourseLevel,
  type CoursePricingType,
  type CourseStatus,
  type PreferredLanguage,
} from '@robotics-platform/shared';

export interface CourseHardwareRequirementRecord {
  productId: Types.ObjectId;
  variantId: Types.ObjectId | null;
  quantity: number;
  isRequired: boolean;
  note: string | null;
}

export interface CourseStatsRecord {
  totalLessons: number;
  totalDurationSec: number;
  enrollmentCount: number;
  averageRating: number;
  reviewCount: number;
}

export interface CourseRecord {
  _id: Types.ObjectId;
  title: string;
  titleAr: string | null;
  slug: string;
  subtitle: string;
  subtitleAr: string | null;
  description: string;
  descriptionAr: string | null;
  instructorId: Types.ObjectId;
  categoryId: Types.ObjectId;
  domain: CourseDomain;
  level: CourseLevel;
  language: PreferredLanguage;
  thumbnailUrl: string | null;
  promoVideoAssetId: Types.ObjectId | null;
  pricingType: CoursePricingType;
  price: number;
  salePrice: number | null;
  status: CourseStatus;
  prerequisites: string[];
  learningOutcomes: string[];
  hardwareRequirements: CourseHardwareRequirementRecord[];
  completionRules: CourseCompletionRulesDto;
  stats: CourseStatsRecord;
  tags: string[];
  publishedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type CourseDocument = HydratedDocument<CourseRecord>;

export const COURSE_MODEL_NAME = 'Course';

const hardwareReqSchema = new Schema<CourseHardwareRequirementRecord>(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    variantId: {
      type: Schema.Types.ObjectId,
      ref: 'ProductVariant',
      default: null,
    },
    quantity: { type: Number, required: true, min: 1, default: 1 },
    isRequired: { type: Boolean, default: true },
    note: { type: String, default: null, trim: true, maxlength: 240 },
  },
  { _id: false }
);

const completionRulesSchema = new Schema<CourseCompletionRulesDto>(
  {
    minVideoWatchPct: { type: Number, default: 85, min: 10, max: 100 },
    requireAllQuizzesPass: { type: Boolean, default: true },
    requireAllAssignmentsPass: { type: Boolean, default: true },
  },
  { _id: false }
);

const courseStatsSubSchema = new Schema<CourseStatsRecord>(
  {
    totalLessons: { type: Number, default: 0, min: 0 },
    totalDurationSec: { type: Number, default: 0, min: 0 },
    enrollmentCount: { type: Number, default: 0, min: 0 },
    averageRating: { type: Number, default: 0, min: 0, max: 5 },
    reviewCount: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

export const courseSchema = new Schema<CourseRecord>(
  {
    title: { type: String, required: true, trim: true, maxlength: 180 },
    titleAr: { type: String, default: null, trim: true, maxlength: 180 },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 120,
    },
    subtitle: { type: String, required: true, trim: true, maxlength: 300 },
    subtitleAr: { type: String, default: null, trim: true, maxlength: 300 },
    description: { type: String, required: true, trim: true, maxlength: 15_000 },
    descriptionAr: {
      type: String,
      default: null,
      trim: true,
      maxlength: 15_000,
    },
    instructorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      required: true,
    },
    domain: { type: String, enum: COURSE_DOMAINS, required: true },
    level: { type: String, enum: COURSE_LEVELS, default: 'beginner' },
    language: { type: String, enum: PREFERRED_LANGUAGES, default: 'ar' },
    thumbnailUrl: { type: String, default: null, trim: true, maxlength: 2048 },
    promoVideoAssetId: {
      type: Schema.Types.ObjectId,
      ref: 'VideoAsset',
      default: null,
    },
    pricingType: { type: String, enum: COURSE_PRICING_TYPES, default: 'free' },
    price: { type: Number, default: 0, min: 0 },
    salePrice: { type: Number, default: null, min: 0 },
    status: { type: String, enum: COURSE_STATUSES, default: 'draft' },
    prerequisites: { type: [String], default: [] },
    learningOutcomes: { type: [String], default: [] },
    hardwareRequirements: { type: [hardwareReqSchema], default: [] },
    completionRules: {
      type: completionRulesSchema,
      default: () => ({
        minVideoWatchPct: 85,
        requireAllQuizzesPass: true,
        requireAllAssignmentsPass: true,
      }),
    },
    stats: {
      type: courseStatsSubSchema,
      default: () => ({
        totalLessons: 0,
        totalDurationSec: 0,
        enrollmentCount: 0,
        averageRating: 0,
        reviewCount: 0,
      }),
    },
    tags: { type: [String], default: [] },
    publishedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  {
    collection: 'courses',
    timestamps: true,
    versionKey: false,
  }
);

courseSchema.index(
  { slug: 1 },
  {
    unique: true,
    partialFilterExpression: { deletedAt: { $type: 'null' } },
  }
);
courseSchema.index({ instructorId: 1, deletedAt: 1 });
courseSchema.index({ categoryId: 1, status: 1, deletedAt: 1 });
courseSchema.index({ domain: 1, level: 1, status: 1, deletedAt: 1 });
courseSchema.index({ tags: 1, status: 1 });
courseSchema.index({ status: 1, deletedAt: 1, 'stats.enrollmentCount': -1 });

export function getCourseModel(
  connection: Connection = mongoose.connection
): Model<CourseRecord> {
  return (
    (connection.models[COURSE_MODEL_NAME] as Model<CourseRecord> | undefined) ??
    connection.model<CourseRecord>(COURSE_MODEL_NAME, courseSchema)
  );
}
