import { z } from 'zod';
import { objectIdParamSchema } from './user.schema.js';

export const QUIZ_QUESTION_TYPES = [
  'single_choice',
  'multiple_choice',
  'true_false',
  'numeric',
] as const;
export type QuizQuestionType = (typeof QUIZ_QUESTION_TYPES)[number];
export const quizQuestionTypeSchema = z.enum(QUIZ_QUESTION_TYPES);

export const QUIZ_ATTEMPT_STATUSES = [
  'in_progress',
  'submitted',
  'timed_out',
] as const;
export type QuizAttemptStatus = (typeof QUIZ_ATTEMPT_STATUSES)[number];
export const quizAttemptStatusSchema = z.enum(QUIZ_ATTEMPT_STATUSES);

export const ASSIGNMENT_ALLOWED_TYPES = [
  'file_upload',
  'repo_url',
  'text_report',
  'demo_video_url',
] as const;
export type AssignmentAllowedType = (typeof ASSIGNMENT_ALLOWED_TYPES)[number];
export const assignmentAllowedTypeSchema = z.enum(ASSIGNMENT_ALLOWED_TYPES);

export const ASSIGNMENT_SUBMISSION_STATUSES = [
  'submitted',
  'under_review',
  'graded',
  'resubmission_requested',
] as const;
export type AssignmentSubmissionStatus =
  (typeof ASSIGNMENT_SUBMISSION_STATUSES)[number];
export const assignmentSubmissionStatusSchema = z.enum(
  ASSIGNMENT_SUBMISSION_STATUSES
);

export const ASSIGNMENT_ALLOWED_MIMES = [
  'application/pdf',
  'application/zip',
  'application/x-zip-compressed',
  'text/plain',
  'image/png',
  'image/jpeg',
] as const;
export const assignmentAttachmentMimeSchema = z.enum(ASSIGNMENT_ALLOWED_MIMES);
export const MAX_ASSIGNMENT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB

export const CERTIFICATE_STATUSES = ['valid', 'revoked'] as const;
export type CertificateStatus = (typeof CERTIFICATE_STATUSES)[number];
export const certificateStatusSchema = z.enum(CERTIFICATE_STATUSES);

export const REVIEW_TARGET_TYPES = ['course', 'product'] as const;
export type ReviewTargetType = (typeof REVIEW_TARGET_TYPES)[number];
export const reviewTargetTypeSchema = z.enum(REVIEW_TARGET_TYPES);

export const REVIEW_STATUSES = ['published', 'flagged', 'hidden'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export const reviewStatusSchema = z.enum(REVIEW_STATUSES);

const safeHttpUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (u) => u.startsWith('https://') || u.startsWith('http://'),
    'URL must start with http:// or https://'
  );

// --- Quiz Schemas ---

export const quizOptionInputSchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    text: z.string().trim().min(1).max(400),
    isCorrect: z.boolean(),
  })
  .strict();

export const quizNumericAnswerSchema = z
  .object({
    value: z.number().finite(),
    tolerance: z.number().min(0).max(1_000_000).default(0),
    unit: z.string().trim().max(40).optional(),
  })
  .strict();

export const quizQuestionInputSchema = z
  .object({
    type: quizQuestionTypeSchema,
    prompt: z.string().trim().min(3).max(2000),
    codeSnippet: z.string().max(4000).nullable().optional(),
    imageUrl: safeHttpUrlSchema.nullable().optional(),
    options: z.array(quizOptionInputSchema).max(10).default([]),
    numericAnswer: quizNumericAnswerSchema.nullable().optional(),
    points: z.number().int().min(1).max(100).default(1),
    explanation: z.string().trim().max(1000).nullable().optional(),
  })
  .strict()
  .refine(
    (q) => {
      if (q.type === 'numeric') {
        return q.numericAnswer !== undefined && q.numericAnswer !== null;
      }
      const correctCount = q.options.filter((o) => o.isCorrect).length;
      if (q.type === 'single_choice' || q.type === 'true_false') {
        return q.options.length >= 2 && correctCount === 1;
      }
      return q.options.length >= 2 && correctCount >= 1;
    },
    {
      message:
        'Choice questions require >= 2 options with valid correct flags; numeric questions require numericAnswer',
    }
  );

export type QuizQuestionInputDto = z.infer<typeof quizQuestionInputSchema>;

export const createQuizRequestSchema = z
  .object({
    title: z.string().trim().min(2).max(180),
    instructions: z.string().trim().max(2000).nullable().optional(),
    timeLimitSec: z.number().int().min(30).max(14_400).nullable().optional(),
    passingScorePct: z.number().int().min(1).max(100).default(70),
    maxAttempts: z.number().int().min(1).max(50).default(3),
    shuffleQuestions: z.boolean().default(false),
    showCorrectAnswersAfter: z.boolean().default(true),
    questions: z.array(quizQuestionInputSchema).min(1).max(100),
  })
  .strict();

export type CreateQuizRequestDto = z.infer<typeof createQuizRequestSchema>;

// Explicit update schema without `.default(...)` to prevent Zod v4 clobbering
export const updateQuizRequestSchema = z
  .object({
    title: z.string().trim().min(2).max(180).optional(),
    instructions: z.string().trim().max(2000).nullable().optional(),
    timeLimitSec: z.number().int().min(30).max(14_400).nullable().optional(),
    passingScorePct: z.number().int().min(1).max(100).optional(),
    maxAttempts: z.number().int().min(1).max(50).optional(),
    shuffleQuestions: z.boolean().optional(),
    showCorrectAnswersAfter: z.boolean().optional(),
    questions: z.array(quizQuestionInputSchema).min(1).max(100).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one quiz field must be provided',
  });

export type UpdateQuizRequestDto = z.infer<typeof updateQuizRequestSchema>;

/**
 * Strictly sanitized Student Quiz DTO — NEVER includes `isCorrect`, `numericAnswer`, or `explanation`.
 */
export const studentQuizQuestionDtoSchema = z
  .object({
    id: z.string().min(1),
    type: quizQuestionTypeSchema,
    prompt: z.string().min(1),
    codeSnippet: z.string().nullable(),
    imageUrl: z.string().nullable(),
    options: z.array(
      z
        .object({
          id: z.string().min(1),
          text: z.string().min(1),
        })
        .strict()
    ),
    numericUnit: z.string().nullable(),
    points: z.number().int().min(1),
  })
  .strict();

export const studentQuizDtoSchema = z
  .object({
    id: z.string().min(1),
    courseId: z.string().min(1),
    lessonId: z.string().min(1),
    title: z.string().min(1),
    instructions: z.string().nullable(),
    timeLimitSec: z.number().int().nullable(),
    passingScorePct: z.number().int().min(1).max(100),
    maxAttempts: z.number().int().min(1),
    shuffleQuestions: z.boolean(),
    showCorrectAnswersAfter: z.boolean(),
    totalPoints: z.number().int().min(0),
    questions: z.array(studentQuizQuestionDtoSchema),
  })
  .strict();

export type StudentQuizDto = z.infer<typeof studentQuizDtoSchema>;

export const instructorQuizDtoSchema = z
  .object({
    id: z.string().min(1),
    courseId: z.string().min(1),
    lessonId: z.string().min(1),
    title: z.string().min(1),
    instructions: z.string().nullable(),
    timeLimitSec: z.number().int().nullable(),
    passingScorePct: z.number().int().min(1).max(100),
    maxAttempts: z.number().int().min(1),
    shuffleQuestions: z.boolean(),
    showCorrectAnswersAfter: z.boolean(),
    totalPoints: z.number().int().min(0),
    questions: z.array(
      z
        .object({
          id: z.string().min(1),
          type: quizQuestionTypeSchema,
          prompt: z.string().min(1),
          codeSnippet: z.string().nullable(),
          imageUrl: z.string().nullable(),
          options: z.array(quizOptionInputSchema),
          numericAnswer: quizNumericAnswerSchema.nullable(),
          points: z.number().int().min(1),
          explanation: z.string().nullable(),
        })
        .strict()
    ),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type InstructorQuizDto = z.infer<typeof instructorQuizDtoSchema>;

export const submitQuizAttemptRequestSchema = z
  .object({
    answers: z
      .array(
        z
          .object({
            questionId: z.string().trim().min(1).max(60),
            selectedOptionIds: z.array(z.string().trim().min(1)).max(10).optional(),
            numericValue: z.number().finite().nullable().optional(),
          })
          .strict()
      )
      .max(100),
  })
  .strict();

export type SubmitQuizAttemptRequestDto = z.infer<
  typeof submitQuizAttemptRequestSchema
>;

export const quizAttemptAnswerResultDtoSchema = z
  .object({
    questionId: z.string().min(1),
    selectedOptionIds: z.array(z.string()),
    numericValue: z.number().nullable(),
    isCorrect: z.boolean(),
    pointsEarned: z.number().int().min(0),
    explanation: z.string().nullable(),
  })
  .strict();

export const quizAttemptDtoSchema = z
  .object({
    id: z.string().min(1),
    quizId: z.string().min(1),
    courseId: z.string().min(1),
    userId: z.string().min(1),
    attemptNumber: z.number().int().min(1),
    status: quizAttemptStatusSchema,
    answers: z.array(quizAttemptAnswerResultDtoSchema),
    scoreEarned: z.number().int().min(0),
    maxScore: z.number().int().min(0),
    scorePct: z.number().min(0).max(100),
    passed: z.boolean(),
    startedAt: z.string().datetime(),
    expiresAt: z.string().datetime().nullable(),
    submittedAt: z.string().datetime().nullable(),
  })
  .strict();

export type QuizAttemptDto = z.infer<typeof quizAttemptDtoSchema>;

// --- Assignment Schemas ---

export const rubricCriterionSchema = z
  .object({
    criterion: z.string().trim().min(2).max(180),
    maxPoints: z.number().int().min(1).max(100),
    description: z.string().trim().max(400).optional(),
  })
  .strict();

export const createAssignmentRequestSchema = z
  .object({
    title: z.string().trim().min(2).max(180),
    instructions: z.string().trim().min(5).max(10_000),
    allowedTypes: z
      .array(assignmentAllowedTypeSchema)
      .min(1)
      .default(['text_report', 'repo_url']),
    maxScore: z.number().int().min(1).max(1000).default(100),
    passingScore: z.number().int().min(1).max(1000).default(60),
    rubric: z.array(rubricCriterionSchema).max(20).default([]),
    attachmentUrls: z.array(safeHttpUrlSchema).max(10).default([]),
  })
  .strict()
  .refine((d) => d.passingScore <= d.maxScore, {
    path: ['passingScore'],
    message: 'passingScore cannot exceed maxScore',
  });

export type CreateAssignmentRequestDto = z.infer<
  typeof createAssignmentRequestSchema
>;

export const updateAssignmentRequestSchema = z
  .object({
    title: z.string().trim().min(2).max(180).optional(),
    instructions: z.string().trim().min(5).max(10_000).optional(),
    allowedTypes: z.array(assignmentAllowedTypeSchema).min(1).optional(),
    maxScore: z.number().int().min(1).max(1000).optional(),
    passingScore: z.number().int().min(1).max(1000).optional(),
    rubric: z.array(rubricCriterionSchema).max(20).optional(),
    attachmentUrls: z.array(safeHttpUrlSchema).max(10).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one assignment field must be provided',
  });

export type UpdateAssignmentRequestDto = z.infer<
  typeof updateAssignmentRequestSchema
>;

export const assignmentDtoSchema = z
  .object({
    id: z.string().min(1),
    courseId: z.string().min(1),
    lessonId: z.string().min(1),
    title: z.string().min(1),
    instructions: z.string().min(1),
    allowedTypes: z.array(assignmentAllowedTypeSchema),
    maxScore: z.number().int().min(1),
    passingScore: z.number().int().min(1),
    rubric: z.array(
      z
        .object({
          criterion: z.string().min(1),
          maxPoints: z.number().int().min(1),
          description: z.string().nullable(),
        })
        .strict()
    ),
    attachmentUrls: z.array(z.string()),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type AssignmentDto = z.infer<typeof assignmentDtoSchema>;

export const assignmentUploadUrlRequestSchema = z
  .object({
    fileName: z.string().trim().min(1).max(180),
    mimeType: assignmentAttachmentMimeSchema,
    sizeBytes: z.number().int().min(1).max(MAX_ASSIGNMENT_FILE_BYTES),
  })
  .strict();

export type AssignmentUploadUrlRequestDto = z.infer<
  typeof assignmentUploadUrlRequestSchema
>;

export const assignmentUploadUrlResponseSchema = z
  .object({
    storageKey: z.string().min(1),
    uploadUrl: z.string().min(1),
    method: z.literal('PUT'),
    headers: z.record(z.string(), z.string()),
    expiresAt: z.string().datetime(),
  })
  .strict();

export type AssignmentUploadUrlResponseDto = z.infer<
  typeof assignmentUploadUrlResponseSchema
>;

export const submitAssignmentRequestSchema = z
  .object({
    textContent: z.string().trim().max(20_000).optional(),
    repoUrl: safeHttpUrlSchema.nullable().optional(),
    demoVideoUrl: safeHttpUrlSchema.nullable().optional(),
    attachments: z
      .array(
        z
          .object({
            fileName: z.string().trim().min(1).max(180),
            storageKey: z.string().trim().min(5).max(300),
            mimeType: assignmentAttachmentMimeSchema,
            sizeBytes: z.number().int().min(1).max(MAX_ASSIGNMENT_FILE_BYTES),
          })
          .strict()
      )
      .max(5)
      .default([]),
  })
  .strict()
  .refine(
    (d) =>
      Boolean(d.textContent?.trim()) ||
      Boolean(d.repoUrl) ||
      Boolean(d.demoVideoUrl) ||
      d.attachments.length > 0,
    {
      message:
        'Provide textContent, repoUrl, demoVideoUrl, or at least one file attachment',
    }
  );

export type SubmitAssignmentRequestDto = z.infer<
  typeof submitAssignmentRequestSchema
>;

export const gradeSubmissionRequestSchema = z
  .object({
    decision: z.enum(['graded', 'resubmission_requested']).default('graded'),
    rubricScores: z
      .array(
        z
          .object({
            criterion: z.string().trim().min(1).max(180),
            points: z.number().int().min(0).max(100),
            comment: z.string().trim().max(400).optional(),
          })
          .strict()
      )
      .max(20)
      .default([]),
    totalScore: z.number().int().min(0).max(1000),
    instructorFeedback: z.string().trim().min(3).max(4000),
  })
  .strict();

export type GradeSubmissionRequestDto = z.infer<
  typeof gradeSubmissionRequestSchema
>;

export const assignmentSubmissionDtoSchema = z
  .object({
    id: z.string().min(1),
    assignmentId: z.string().min(1),
    courseId: z.string().min(1),
    userId: z.string().min(1),
    attemptNumber: z.number().int().min(1),
    textContent: z.string().nullable(),
    repoUrl: z.string().nullable(),
    demoVideoUrl: z.string().nullable(),
    attachments: z.array(
      z
        .object({
          fileName: z.string().min(1),
          mimeType: z.string().min(1),
          sizeBytes: z.number().int().min(0),
        })
        .strict()
    ),
    status: assignmentSubmissionStatusSchema,
    rubricScores: z.array(
      z
        .object({
          criterion: z.string().min(1),
          points: z.number().int().min(0),
          comment: z.string().nullable(),
        })
        .strict()
    ),
    totalScore: z.number().int().min(0).nullable(),
    passed: z.boolean(),
    instructorFeedback: z.string().nullable(),
    gradedBy: z.string().nullable(),
    gradedAt: z.string().datetime().nullable(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type AssignmentSubmissionDto = z.infer<
  typeof assignmentSubmissionDtoSchema
>;

// --- Certificate Schemas ---

export const certificateDtoSchema = z
  .object({
    id: z.string().min(1),
    certificateCode: z.string().min(1),
    userId: z.string().min(1),
    courseId: z.string().min(1),
    enrollmentId: z.string().min(1),
    recipientName: z.string().min(1),
    courseTitle: z.string().min(1),
    instructorName: z.string().min(1),
    issuedAt: z.string().datetime(),
    status: certificateStatusSchema,
    revokedAt: z.string().datetime().nullable(),
    revocationReason: z.string().nullable(),
  })
  .strict();

export type CertificateDto = z.infer<typeof certificateDtoSchema>;

export const publicCertificateVerificationDtoSchema = z
  .object({
    certificateCode: z.string().min(1),
    recipientName: z.string().min(1),
    courseTitle: z.string().min(1),
    instructorName: z.string().min(1),
    issuedAt: z.string().datetime(),
    status: certificateStatusSchema,
    revokedAt: z.string().datetime().nullable(),
    revocationReason: z.string().nullable(),
  })
  .strict();

export type PublicCertificateVerificationDto = z.infer<
  typeof publicCertificateVerificationDtoSchema
>;

export const revokeCertificateRequestSchema = z
  .object({
    reason: z.string().trim().min(5).max(400),
  })
  .strict();

export type RevokeCertificateRequestDto = z.infer<
  typeof revokeCertificateRequestSchema
>;

// --- Review Schemas ---

export const createReviewRequestSchema = z
  .object({
    rating: z.number().int().min(1).max(5),
    title: z.string().trim().min(2).max(160),
    comment: z.string().trim().min(5).max(2000),
  })
  .strict();

export type CreateReviewRequestDto = z.infer<typeof createReviewRequestSchema>;

export const reviewDtoSchema = z
  .object({
    id: z.string().min(1),
    targetType: reviewTargetTypeSchema,
    targetId: z.string().min(1),
    userId: z.string().min(1),
    authorName: z.string().min(1),
    rating: z.number().int().min(1).max(5),
    title: z.string().min(1),
    comment: z.string().min(1),
    isVerifiedPurchase: z.boolean(),
    status: reviewStatusSchema,
    createdAt: z.string().datetime(),
  })
  .strict();

export type ReviewDto = z.infer<typeof reviewDtoSchema>;

export const listInstructorSubmissionsQuerySchema = z.object({
  courseId: objectIdParamSchema.optional(),
  status: assignmentSubmissionStatusSchema.optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListInstructorSubmissionsQueryDto = z.infer<
  typeof listInstructorSubmissionsQuerySchema
>;
