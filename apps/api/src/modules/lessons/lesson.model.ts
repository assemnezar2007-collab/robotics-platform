import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  LESSON_RESOURCE_KINDS,
  LESSON_TYPES,
  type LessonResourceDto,
  type LessonType,
} from '@robotics-platform/shared';

export interface LessonRecord {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  sectionId: Types.ObjectId;
  title: string;
  titleAr: string | null;
  slug: string;
  type: LessonType;
  sortOrder: number;
  isFreePreview: boolean;
  isRequiredForCertificate: boolean;
  videoAssetId: Types.ObjectId | null;
  articleContent: string | null;
  quizId: Types.ObjectId | null;
  assignmentId: Types.ObjectId | null;
  resources: LessonResourceDto[];
  durationSec: number;
  createdAt: Date;
  updatedAt: Date;
}

export type LessonDocument = HydratedDocument<LessonRecord>;

export const LESSON_MODEL_NAME = 'Lesson';

const lessonResourceSubSchema = new Schema<LessonResourceDto>(
  {
    title: { type: String, required: true, trim: true, maxlength: 180 },
    kind: { type: String, enum: LESSON_RESOURCE_KINDS, default: 'other' },
    url: { type: String, required: true, trim: true, maxlength: 2048 },
    fileSizeBytes: { type: Number, min: 0 },
  },
  { _id: false }
);

export const lessonSchema = new Schema<LessonRecord>(
  {
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    sectionId: { type: Schema.Types.ObjectId, ref: 'Section', required: true },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    titleAr: { type: String, default: null, trim: true, maxlength: 180 },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 120,
    },
    type: { type: String, enum: LESSON_TYPES, default: 'video' },
    sortOrder: { type: Number, required: true, min: 0, default: 0 },
    isFreePreview: { type: Boolean, default: false },
    isRequiredForCertificate: { type: Boolean, default: true },
    videoAssetId: {
      type: Schema.Types.ObjectId,
      ref: 'VideoAsset',
      default: null,
    },
    articleContent: { type: String, default: null, maxlength: 50_000 },
    quizId: { type: Schema.Types.ObjectId, ref: 'Quiz', default: null },
    assignmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Assignment',
      default: null,
    },
    resources: { type: [lessonResourceSubSchema], default: [] },
    durationSec: { type: Number, default: 0, min: 0 },
  },
  {
    collection: 'lessons',
    timestamps: true,
    versionKey: false,
  }
);

lessonSchema.index({ courseId: 1, sectionId: 1, sortOrder: 1 });
lessonSchema.index({ courseId: 1, slug: 1 }, { unique: true });

export function getLessonModel(
  connection: Connection = mongoose.connection
): Model<LessonRecord> {
  return (
    (connection.models[LESSON_MODEL_NAME] as Model<LessonRecord> | undefined) ??
    connection.model<LessonRecord>(LESSON_MODEL_NAME, lessonSchema)
  );
}
