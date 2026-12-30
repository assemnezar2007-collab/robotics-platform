import type { LessonProgressDto } from '@robotics-platform/shared';
import type { LessonProgressRecord } from './lesson-progress.model.js';

export function toLessonProgressDto(
  record: LessonProgressRecord
): LessonProgressDto {
  return {
    id: record._id.toString(),
    enrollmentId: record.enrollmentId.toString(),
    userId: record.userId.toString(),
    courseId: record.courseId.toString(),
    lessonId: record.lessonId.toString(),
    status: record.status,
    lastPositionSec: record.lastPositionSec,
    maxWatchedPct: record.maxWatchedPct,
    completedAt: record.completedAt ? record.completedAt.toISOString() : null,
    updatedAt: record.updatedAt.toISOString(),
  };
}
