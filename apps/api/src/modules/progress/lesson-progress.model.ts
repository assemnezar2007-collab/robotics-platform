import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  LESSON_PROGRESS_STATUSES,
  type LessonProgressStatus,
} from '@robotics-platform/shared';

export interface LessonProgressRecord {
  _id: Types.ObjectId;
  enrollmentId: Types.ObjectId;
  userId: Types.ObjectId;
  courseId: Types.ObjectId;
  lessonId: Types.ObjectId;
  status: LessonProgressStatus;
  lastPositionSec: number;
  maxWatchedPct: number;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type LessonProgressDocument = HydratedDocument<LessonProgressRecord>;

export const LESSON_PROGRESS_MODEL_NAME = 'LessonProgress';

export const lessonProgressSchema = new Schema<LessonProgressRecord>(
  {
    enrollmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Enrollment',
      required: true,
    },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true },
    status: {
      type: String,
      enum: LESSON_PROGRESS_STATUSES,
      default: 'not_started',
    },
    lastPositionSec: { type: Number, default: 0, min: 0 },
    maxWatchedPct: { type: Number, default: 0, min: 0, max: 100 },
    completedAt: { type: Date, default: null },
  },
  {
    collection: 'lesson_progress',
    timestamps: true,
    versionKey: false,
  }
);

lessonProgressSchema.index({ userId: 1, lessonId: 1 }, { unique: true });
lessonProgressSchema.index({ enrollmentId: 1, status: 1 });
lessonProgressSchema.index({ userId: 1, courseId: 1 });

export function getLessonProgressModel(
  connection: Connection = mongoose.connection
): Model<LessonProgressRecord> {
  return (
    (connection.models[LESSON_PROGRESS_MODEL_NAME] as
      | Model<LessonProgressRecord>
      | undefined) ??
    connection.model<LessonProgressRecord>(
      LESSON_PROGRESS_MODEL_NAME,
      lessonProgressSchema
    )
  );
}
