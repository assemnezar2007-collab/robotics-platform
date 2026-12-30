import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  ENROLLMENT_SOURCES,
  ENROLLMENT_STATUSES,
  type EnrollmentSource,
  type EnrollmentStatus,
} from '@robotics-platform/shared';

export interface EnrollmentRecord {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  courseId: Types.ObjectId;
  orderId: Types.ObjectId | null;
  source: EnrollmentSource;
  status: EnrollmentStatus;
  progressPct: number;
  completedLessonsCount: number;
  lastAccessedLessonId: Types.ObjectId | null;
  enrolledAt: Date;
  completedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type EnrollmentDocument = HydratedDocument<EnrollmentRecord>;

export const ENROLLMENT_MODEL_NAME = 'Enrollment';

export const enrollmentSchema = new Schema<EnrollmentRecord>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
    source: { type: String, enum: ENROLLMENT_SOURCES, required: true },
    status: { type: String, enum: ENROLLMENT_STATUSES, default: 'active' },
    progressPct: { type: Number, default: 0, min: 0, max: 100 },
    completedLessonsCount: { type: Number, default: 0, min: 0 },
    lastAccessedLessonId: {
      type: Schema.Types.ObjectId,
      ref: 'Lesson',
      default: null,
    },
    enrolledAt: { type: Date, default: () => new Date() },
    completedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
  },
  {
    collection: 'enrollments',
    timestamps: true,
    versionKey: false,
  }
);

enrollmentSchema.index({ userId: 1, courseId: 1 }, { unique: true });
enrollmentSchema.index({ courseId: 1, status: 1 });
enrollmentSchema.index({ userId: 1, status: 1, updatedAt: -1 });
enrollmentSchema.index({ enrolledAt: -1 });
enrollmentSchema.index({ status: 1 });

export function getEnrollmentModel(
  connection: Connection = mongoose.connection
): Model<EnrollmentRecord> {
  return (
    (connection.models[ENROLLMENT_MODEL_NAME] as
      | Model<EnrollmentRecord>
      | undefined) ??
    connection.model<EnrollmentRecord>(ENROLLMENT_MODEL_NAME, enrollmentSchema)
  );
}
