import crypto from 'node:crypto';
import mongoose, { Types, type Connection } from 'mongoose';
import {
  API_ERROR_CODES,
  PERMISSIONS,
  type AssignmentDto,
  type AssignmentSubmissionDto,
  type AssignmentUploadUrlRequestDto,
  type AssignmentUploadUrlResponseDto,
  type CreateAssignmentRequestDto,
  type GradeSubmissionRequestDto,
  type ListInstructorSubmissionsQueryDto,
  type PaginationMeta,
  type SubmitAssignmentRequestDto,
  type UpdateAssignmentRequestDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../errors/index.js';
import type { IStorageProvider } from '../../providers/storage/storage.interface.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type { CoursesService } from '../courses/course.service.js';
import type { EnrollmentsService } from '../enrollments/enrollment.service.js';
import type { LessonsService } from '../lessons/lesson.service.js';
import type { ProgressService } from '../progress/progress.service.js';
import {
  getAssignmentSubmissionModel,
  type AssignmentSubmissionRecord,
} from './assignment-submission.model.js';
import { toAssignmentDto, toAssignmentSubmissionDto } from './assignment.dto.js';
import { getAssignmentModel, type AssignmentRecord } from './assignment.model.js';

const MIME_TO_EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  'text/plain': 'txt',
  'image/png': 'png',
  'image/jpeg': 'jpg',
};

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

export interface AssignmentsServiceDeps {
  coursesService: CoursesService;
  lessonsService: LessonsService;
  enrollmentsService: EnrollmentsService;
  progressService: ProgressService;
  storageProvider: IStorageProvider;
  auditService: AuditService;
  connection?: Connection;
}

export class AssignmentsService {
  private readonly coursesService: CoursesService;
  private readonly lessonsService: LessonsService;
  private readonly enrollmentsService: EnrollmentsService;
  private readonly progressService: ProgressService;
  private readonly storageProvider: IStorageProvider;
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private initPromise: Promise<void> | null = null;

  constructor(deps: AssignmentsServiceDeps) {
    this.coursesService = deps.coursesService;
    this.lessonsService = deps.lessonsService;
    this.enrollmentsService = deps.enrollmentsService;
    this.progressService = deps.progressService;
    this.storageProvider = deps.storageProvider;
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  private get AssignmentModel() {
    return getAssignmentModel(this.connection);
  }

  private get SubmissionModel() {
    return getAssignmentSubmissionModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = Promise.all([
        this.AssignmentModel.init(),
        this.SubmissionModel.init(),
      ])
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  private async assertCanAccessCourseAssignment(
    auth: AuthContext,
    courseId: string,
    lessonId: string
  ): Promise<void> {
    const isAdmin = auth.permissions.includes(PERMISSIONS.COURSES_UPDATE_ANY);
    if (isAdmin) return;
    const courseCtx = await this.coursesService.getCourseAccessContext(courseId);
    if (!courseCtx) {
      throw new NotFoundError('Course not found');
    }
    if (courseCtx.instructorId === auth.userId) return;
    if (courseCtx.status !== 'published') {
      throw new NotFoundError('Assignment not found');
    }
    const lessonInfo =
      await this.lessonsService.getLessonOwnershipInfo(lessonId);
    if (!lessonInfo || !lessonInfo.isSectionPublished) {
      throw new NotFoundError('Assignment not found');
    }
    const enrolled = await this.enrollmentsService.hasActiveEnrollment(
      auth.userId,
      courseId
    );
    if (!enrolled) {
      throw new ForbiddenError(
        'Active course enrollment is required to access this assignment',
        API_ERROR_CODES.NOT_ENROLLED
      );
    }
  }

  async createOrReplaceAssignment(
    auth: AuthContext,
    lessonId: string,
    dto: CreateAssignmentRequestDto,
    meta: RequestMetadata = {}
  ): Promise<AssignmentDto> {
    await this.ensureModelsReady();

    const lessonInfo =
      await this.lessonsService.getLessonOwnershipInfo(lessonId);
    if (!lessonInfo) {
      throw new NotFoundError('Lesson not found');
    }
    if (lessonInfo.type !== 'assignment') {
      throw new UnprocessableEntityError(
        'Assignments can only be attached to lessons with type "assignment"'
      );
    }
    await this.coursesService.assertCanManageCourse(auth, lessonInfo.courseId);

    const saved = await this.AssignmentModel.findOneAndUpdate(
      { lessonId: new Types.ObjectId(lessonId) },
      {
        $set: {
          courseId: new Types.ObjectId(lessonInfo.courseId),
          lessonId: new Types.ObjectId(lessonId),
          title: dto.title,
          instructions: dto.instructions,
          allowedTypes: dto.allowedTypes,
          maxScore: dto.maxScore,
          passingScore: dto.passingScore,
          rubric: dto.rubric.map((r) => ({
            criterion: r.criterion,
            maxPoints: r.maxPoints,
            description: r.description ?? null,
          })),
          attachmentUrls: dto.attachmentUrls,
        },
      },
      { upsert: true, returnDocument: 'after' }
    )
      .lean<AssignmentRecord>()
      .exec();

    const result = toAssignmentDto(saved);
    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'assignments.upserted',
      resourceType: 'assignment',
      resourceId: result.id,
      after: { lessonId, courseId: lessonInfo.courseId, title: result.title },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });
    return result;
  }

  async updateAssignment(
    auth: AuthContext,
    assignmentId: string,
    dto: UpdateAssignmentRequestDto,
    meta: RequestMetadata = {}
  ): Promise<AssignmentDto> {
    await this.ensureModelsReady();

    const existing = await this.AssignmentModel.findById(
      new Types.ObjectId(assignmentId)
    ).exec();
    if (!existing) {
      throw new NotFoundError('Assignment not found');
    }

    await this.coursesService.assertCanManageCourse(
      auth,
      existing.courseId.toString()
    );

    const effectiveMaxScore = dto.maxScore ?? existing.maxScore;
    const effectivePassingScore = dto.passingScore ?? existing.passingScore;
    if (effectivePassingScore > effectiveMaxScore) {
      throw new UnprocessableEntityError(
        'passingScore cannot exceed maxScore'
      );
    }

    if (dto.title !== undefined) existing.title = dto.title;
    if (dto.instructions !== undefined) existing.instructions = dto.instructions;
    if (dto.allowedTypes !== undefined) existing.allowedTypes = dto.allowedTypes;
    if (dto.maxScore !== undefined) existing.maxScore = dto.maxScore;
    if (dto.passingScore !== undefined) existing.passingScore = dto.passingScore;
    if (dto.rubric !== undefined) {
      existing.rubric = dto.rubric.map((r) => ({
        criterion: r.criterion,
        maxPoints: r.maxPoints,
        description: r.description ?? null,
      }));
    }
    if (dto.attachmentUrls !== undefined) {
      existing.attachmentUrls = dto.attachmentUrls;
    }

    await existing.save();
    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'assignments.updated',
      resourceType: 'assignment',
      resourceId: assignmentId,
      after: { updatedFields: Object.keys(dto) },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });
    return toAssignmentDto(existing.toObject());
  }

  async getAssignmentByLesson(
    auth: AuthContext,
    lessonId: string
  ): Promise<AssignmentDto> {
    await this.ensureModelsReady();
    const assignment = await this.AssignmentModel.findOne({
      lessonId: new Types.ObjectId(lessonId),
    })
      .lean<AssignmentRecord | null>()
      .exec();
    if (!assignment) {
      throw new NotFoundError('Assignment not found for this lesson');
    }
    await this.assertCanAccessCourseAssignment(
      auth,
      assignment.courseId.toString(),
      assignment.lessonId.toString()
    );
    return toAssignmentDto(assignment);
  }

  async getAssignmentById(
    auth: AuthContext,
    assignmentId: string
  ): Promise<AssignmentDto> {
    await this.ensureModelsReady();
    const assignment = await this.AssignmentModel.findById(
      new Types.ObjectId(assignmentId)
    )
      .lean<AssignmentRecord | null>()
      .exec();
    if (!assignment) {
      throw new NotFoundError('Assignment not found');
    }
    await this.assertCanAccessCourseAssignment(
      auth,
      assignment.courseId.toString(),
      assignment.lessonId.toString()
    );
    return toAssignmentDto(assignment);
  }

  async requestAttachmentUploadUrl(
    auth: AuthContext,
    assignmentId: string,
    dto: AssignmentUploadUrlRequestDto
  ): Promise<AssignmentUploadUrlResponseDto> {
    await this.ensureModelsReady();
    const assignment = await this.AssignmentModel.findById(
      new Types.ObjectId(assignmentId)
    )
      .lean<AssignmentRecord | null>()
      .exec();
    if (!assignment) {
      throw new NotFoundError('Assignment not found');
    }
    await this.assertCanAccessCourseAssignment(
      auth,
      assignment.courseId.toString(),
      assignment.lessonId.toString()
    );
    if (!assignment.allowedTypes.includes('file_upload')) {
      throw new UnprocessableEntityError(
        'File uploads are not enabled for this assignment'
      );
    }

    const ext = MIME_TO_EXT[dto.mimeType];
    if (!ext) {
      throw new UnprocessableEntityError('Unsupported attachment MIME type');
    }

    const storageKey = `private/assignment-submissions/${assignmentId}/${auth.userId}/${crypto.randomUUID()}.${ext}`;
    const signed = await this.storageProvider.createSignedUploadUrl({
      storageKey,
      mimeType: dto.mimeType,
      sizeBytes: dto.sizeBytes,
      visibility: 'private',
      expiresInSeconds: 600,
    });

    return {
      storageKey: signed.storageKey,
      uploadUrl: signed.uploadUrl,
      method: signed.method,
      headers: signed.headers,
      expiresAt: signed.expiresAt,
    };
  }

  async submitAssignment(
    auth: AuthContext,
    assignmentId: string,
    dto: SubmitAssignmentRequestDto
  ): Promise<AssignmentSubmissionDto> {
    await this.ensureModelsReady();
    const assignment = await this.AssignmentModel.findById(
      new Types.ObjectId(assignmentId)
    )
      .lean<AssignmentRecord | null>()
      .exec();
    if (!assignment) {
      throw new NotFoundError('Assignment not found');
    }
    await this.assertCanAccessCourseAssignment(
      auth,
      assignment.courseId.toString(),
      assignment.lessonId.toString()
    );

    const allowed = new Set(assignment.allowedTypes);
    if (dto.textContent?.trim() && !allowed.has('text_report')) {
      throw new UnprocessableEntityError(
        'Text report submission is not enabled for this assignment'
      );
    }
    if (dto.repoUrl && !allowed.has('repo_url')) {
      throw new UnprocessableEntityError(
        'Repository URL submission is not enabled for this assignment'
      );
    }
    if (dto.demoVideoUrl && !allowed.has('demo_video_url')) {
      throw new UnprocessableEntityError(
        'Demo video URL submission is not enabled for this assignment'
      );
    }
    if (dto.attachments.length > 0 && !allowed.has('file_upload')) {
      throw new UnprocessableEntityError(
        'File uploads are not enabled for this assignment'
      );
    }

    // Strict anchored regex prevents `..` traversal and cross-user / cross-assignment key injection
    const expectedKeyPattern = new RegExp(
      `^private/assignment-submissions/${assignmentId}/${auth.userId}/[0-9a-f-]+\\.(pdf|zip|txt|png|jpg)$`
    );
    for (const attachment of dto.attachments) {
      if (!expectedKeyPattern.test(attachment.storageKey)) {
        throw new ForbiddenError(
          'Attachment storageKey does not match this assignment and user'
        );
      }
    }

    const userObjectId = new Types.ObjectId(auth.userId);
    const latest = await this.SubmissionModel.findOne({
      assignmentId: assignment._id,
      userId: userObjectId,
    })
      .sort({ attemptNumber: -1 })
      .select('attemptNumber')
      .lean<{ attemptNumber: number } | null>()
      .exec();

    try {
      const created = await this.SubmissionModel.create({
        assignmentId: assignment._id,
        courseId: assignment.courseId,
        userId: userObjectId,
        attemptNumber: (latest?.attemptNumber ?? 0) + 1,
        textContent: dto.textContent?.trim() || null,
        repoUrl: dto.repoUrl ?? null,
        demoVideoUrl: dto.demoVideoUrl ?? null,
        attachments: dto.attachments.map((a) => ({
          fileName: a.fileName,
          storageKey: a.storageKey,
          mimeType: a.mimeType,
          sizeBytes: a.sizeBytes,
        })),
        status: 'submitted',
        rubricScores: [],
        totalScore: null,
        passed: false,
        instructorFeedback: null,
        gradedBy: null,
        gradedAt: null,
      });

      return toAssignmentSubmissionDto(created.toObject());
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError(
          'Concurrent assignment submission detected; please retry'
        );
      }
      throw error;
    }
  }

  async listMySubmissions(
    auth: AuthContext,
    assignmentId: string
  ): Promise<AssignmentSubmissionDto[]> {
    await this.ensureModelsReady();
    const assignment = await this.AssignmentModel.findById(
      new Types.ObjectId(assignmentId)
    )
      .lean<AssignmentRecord | null>()
      .exec();
    if (!assignment) {
      throw new NotFoundError('Assignment not found');
    }
    await this.assertCanAccessCourseAssignment(
      auth,
      assignment.courseId.toString(),
      assignment.lessonId.toString()
    );

    const records = await this.SubmissionModel.find({
      assignmentId: assignment._id,
      userId: new Types.ObjectId(auth.userId),
    })
      .sort({ attemptNumber: -1 })
      .lean<AssignmentSubmissionRecord[]>()
      .exec();

    return records.map(toAssignmentSubmissionDto);
  }

  async listInstructorSubmissions(
    auth: AuthContext,
    query: ListInstructorSubmissionsQueryDto
  ): Promise<{ items: AssignmentSubmissionDto[]; pagination: PaginationMeta }> {
    await this.ensureModelsReady();

    const isAdmin = auth.permissions.includes(PERMISSIONS.COURSES_UPDATE_ANY);
    const filter: Record<string, unknown> = {};

    if (isAdmin) {
      if (query.courseId) {
        filter.courseId = new Types.ObjectId(query.courseId);
      }
    } else {
      const ownedIds = await this.coursesService.listInstructorCourseIds(
        auth.userId
      );
      if (query.courseId) {
        if (!ownedIds.includes(query.courseId)) {
          throw new ForbiddenError(
            'You can only view submissions for your own courses'
          );
        }
        filter.courseId = new Types.ObjectId(query.courseId);
      } else {
        if (ownedIds.length === 0) {
          return {
            items: [],
            pagination: {
              page: query.page,
              limit: query.limit,
              total: 0,
              totalPages: 0,
              hasNext: false,
              hasPrev: query.page > 1,
            },
          };
        }
        filter.courseId = {
          $in: ownedIds.map((id) => new Types.ObjectId(id)),
        };
      }
    }

    if (query.status) {
      filter.status = query.status;
    }

    const skip = (query.page - 1) * query.limit;
    const [records, total] = await Promise.all([
      this.SubmissionModel.find(filter)
        .sort({ createdAt: 1 })
        .skip(skip)
        .limit(query.limit)
        .lean<AssignmentSubmissionRecord[]>()
        .exec(),
      this.SubmissionModel.countDocuments(filter).exec(),
    ]);

    const totalPages = total === 0 ? 0 : Math.ceil(total / query.limit);

    return {
      items: records.map(toAssignmentSubmissionDto),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasNext: query.page < totalPages,
        hasPrev: query.page > 1,
      },
    };
  }

  async gradeSubmission(
    auth: AuthContext,
    submissionId: string,
    dto: GradeSubmissionRequestDto,
    meta: RequestMetadata = {}
  ): Promise<AssignmentSubmissionDto> {
    await this.ensureModelsReady();

    const submission = await this.SubmissionModel.findById(
      new Types.ObjectId(submissionId)
    ).exec();
    if (!submission) {
      throw new NotFoundError('Assignment submission not found');
    }

    await this.coursesService.assertCanManageCourse(
      auth,
      submission.courseId.toString()
    );

    const assignment = await this.AssignmentModel.findById(
      submission.assignmentId
    )
      .lean<AssignmentRecord | null>()
      .exec();
    if (!assignment) {
      throw new NotFoundError('Assignment not found');
    }

    if (dto.totalScore > assignment.maxScore) {
      throw new UnprocessableEntityError(
        `totalScore (${dto.totalScore}) cannot exceed assignment maxScore (${assignment.maxScore})`
      );
    }

    if (dto.rubricScores.length > 0) {
      const rubricMap = new Map(
        assignment.rubric.map((r) => [r.criterion, r.maxPoints])
      );
      const seenCriteria = new Set<string>();
      for (const score of dto.rubricScores) {
        if (seenCriteria.has(score.criterion)) {
          throw new UnprocessableEntityError(
            `Duplicate rubric criterion: ${score.criterion}`
          );
        }
        seenCriteria.add(score.criterion);
        const maxPts = rubricMap.get(score.criterion);
        if (maxPts === undefined) {
          throw new UnprocessableEntityError(
            `Unknown rubric criterion: ${score.criterion}`
          );
        }
        if (score.points > maxPts) {
          throw new UnprocessableEntityError(
            `Rubric score for "${score.criterion}" (${score.points}) exceeds maxPoints (${maxPts})`
          );
        }
      }
    }

    const passed =
      dto.decision === 'graded' && dto.totalScore >= assignment.passingScore;

    submission.status = dto.decision;
    submission.rubricScores = dto.rubricScores.map((r) => ({
      criterion: r.criterion,
      points: r.points,
      comment: r.comment ?? null,
    }));
    submission.totalScore = dto.totalScore;
    submission.passed = passed;
    submission.instructorFeedback = dto.instructorFeedback;
    submission.gradedBy = new Types.ObjectId(auth.userId);
    submission.gradedAt = new Date();
    await submission.save();

    if (passed) {
      await this.progressService.markGradedLessonCompleted(
        submission.userId.toString(),
        assignment.lessonId.toString()
      );
    }

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'assignments.submission_graded',
      resourceType: 'assignment_submission',
      resourceId: submissionId,
      after: {
        assignmentId: assignment._id.toString(),
        courseId: submission.courseId.toString(),
        studentUserId: submission.userId.toString(),
        decision: dto.decision,
        totalScore: dto.totalScore,
        passed,
      },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return toAssignmentSubmissionDto(submission.toObject());
  }

  async getSubmissionAttachmentDownloadUrl(
    auth: AuthContext,
    submissionId: string,
    attachmentIndex: number
  ): Promise<{ downloadUrl: string; expiresAt: string }> {
    await this.ensureModelsReady();

    const submission = await this.SubmissionModel.findById(
      new Types.ObjectId(submissionId)
    )
      .lean<AssignmentSubmissionRecord | null>()
      .exec();
    if (!submission) {
      throw new NotFoundError('Assignment submission not found');
    }

    const isOwner = submission.userId.toString() === auth.userId;
    if (!isOwner) {
      await this.coursesService.assertCanManageCourse(
        auth,
        submission.courseId.toString()
      );
    }

    const attachment = submission.attachments[attachmentIndex];
    if (!attachment) {
      throw new NotFoundError('Submission attachment not found');
    }

    return this.storageProvider.createSignedDownloadUrl({
      storageKey: attachment.storageKey,
      fileName: attachment.fileName,
      expiresInSeconds: 300,
    });
  }

  /**
   * Used by `CertificatesService` to verify `completionRules.requireAllAssignmentsPass`.
   * Strictly scoped to published-section, certificate-required lessons.
   */
  async hasPassedAllCourseAssignments(
    userId: string,
    courseId: string
  ): Promise<boolean> {
    await this.ensureModelsReady();
    const requiredLessonIds =
      await this.lessonsService.listRequiredLessonIdsForCourse(courseId);
    if (requiredLessonIds.length === 0) return true;

    const courseObjectId = new Types.ObjectId(courseId);
    const assignments = await this.AssignmentModel.find({
      courseId: courseObjectId,
      lessonId: { $in: requiredLessonIds },
    })
      .select('_id')
      .lean<Array<{ _id: Types.ObjectId }>>()
      .exec();
    if (assignments.length === 0) return true;

    const passedAssignmentIds = await this.SubmissionModel.find({
      courseId: courseObjectId,
      assignmentId: { $in: assignments.map((a) => a._id) },
      userId: new Types.ObjectId(userId),
      passed: true,
    })
      .distinct('assignmentId')
      .exec();

    const passedSet = new Set(
      (passedAssignmentIds as Types.ObjectId[]).map((id) => id.toString())
    );
    return assignments.every((a) => passedSet.has(a._id.toString()));
  }

  async countPendingSubmissionsForCourses(
    courseIds: readonly string[]
  ): Promise<number> {
    await this.ensureModelsReady();
    if (courseIds.length === 0) return 0;
    return this.SubmissionModel.countDocuments({
      courseId: { $in: courseIds.map((id) => new Types.ObjectId(id)) },
      status: { $in: ['submitted', 'under_review'] },
    }).exec();
  }
}
