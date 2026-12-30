import type {
  AssignmentDto,
  AssignmentSubmissionDto,
} from '@robotics-platform/shared';
import type { AssignmentRecord } from './assignment.model.js';
import type { AssignmentSubmissionRecord } from './assignment-submission.model.js';

export function toAssignmentDto(record: AssignmentRecord): AssignmentDto {
  return {
    id: record._id.toString(),
    courseId: record.courseId.toString(),
    lessonId: record.lessonId.toString(),
    title: record.title,
    instructions: record.instructions,
    allowedTypes: [...record.allowedTypes],
    maxScore: record.maxScore,
    passingScore: record.passingScore,
    rubric: record.rubric.map((r) => ({
      criterion: r.criterion,
      maxPoints: r.maxPoints,
      description: r.description ?? null,
    })),
    attachmentUrls: [...record.attachmentUrls],
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/**
 * Intentionally strips raw `storageKey` from attachments; authorized callers
 * retrieve short-lived signed download URLs via the dedicated download endpoint.
 */
export function toAssignmentSubmissionDto(
  record: AssignmentSubmissionRecord
): AssignmentSubmissionDto {
  return {
    id: record._id.toString(),
    assignmentId: record.assignmentId.toString(),
    courseId: record.courseId.toString(),
    userId: record.userId.toString(),
    attemptNumber: record.attemptNumber,
    textContent: record.textContent ?? null,
    repoUrl: record.repoUrl ?? null,
    demoVideoUrl: record.demoVideoUrl ?? null,
    attachments: record.attachments.map((a) => ({
      fileName: a.fileName,
      mimeType: a.mimeType,
      sizeBytes: a.sizeBytes,
    })),
    status: record.status,
    rubricScores: record.rubricScores.map((r) => ({
      criterion: r.criterion,
      points: r.points,
      comment: r.comment ?? null,
    })),
    totalScore: record.totalScore ?? null,
    passed: record.passed,
    instructorFeedback: record.instructorFeedback ?? null,
    gradedBy: record.gradedBy ? record.gradedBy.toString() : null,
    gradedAt: record.gradedAt ? record.gradedAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
