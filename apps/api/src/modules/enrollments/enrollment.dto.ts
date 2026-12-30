import type { EnrollmentDto } from '@robotics-platform/shared';
import type { EnrollmentRecord } from './enrollment.model.js';

export function toEnrollmentDto(record: EnrollmentRecord): EnrollmentDto {
  return {
    id: record._id.toString(),
    userId: record.userId.toString(),
    courseId: record.courseId.toString(),
    orderId: record.orderId ? record.orderId.toString() : null,
    source: record.source,
    status: record.status,
    progressPct: record.progressPct,
    completedLessonsCount: record.completedLessonsCount,
    lastAccessedLessonId: record.lastAccessedLessonId
      ? record.lastAccessedLessonId.toString()
      : null,
    enrolledAt: record.enrolledAt.toISOString(),
    completedAt: record.completedAt ? record.completedAt.toISOString() : null,
    expiresAt: record.expiresAt ? record.expiresAt.toISOString() : null,
  };
}
