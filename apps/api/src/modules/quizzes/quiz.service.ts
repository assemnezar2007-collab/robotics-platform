import mongoose, { Types, type Connection } from 'mongoose';
import {
  API_ERROR_CODES,
  PERMISSIONS,
  type CreateQuizRequestDto,
  type InstructorQuizDto,
  type QuizAttemptDto,
  type StudentQuizDto,
  type SubmitQuizAttemptRequestDto,
  type UpdateQuizRequestDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../errors/index.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type { CoursesService } from '../courses/course.service.js';
import type { EnrollmentsService } from '../enrollments/enrollment.service.js';
import type { LessonsService } from '../lessons/lesson.service.js';
import type { ProgressService } from '../progress/progress.service.js';
import {
  getQuizAttemptModel,
  type QuizAttemptRecord,
} from './quiz-attempt.model.js';
import {
  gradeQuizSubmission,
  toInstructorQuizDto,
  toQuizAttemptDto,
  toStudentQuizDto,
} from './quiz.dto.js';
import { getQuizModel, type QuizRecord } from './quiz.model.js';

const TIMER_GRACE_MS = 5_000;

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

export interface QuizzesServiceDeps {
  coursesService: CoursesService;
  lessonsService: LessonsService;
  enrollmentsService: EnrollmentsService;
  progressService: ProgressService;
  auditService: AuditService;
  connection?: Connection;
}

export class QuizzesService {
  private readonly coursesService: CoursesService;
  private readonly lessonsService: LessonsService;
  private readonly enrollmentsService: EnrollmentsService;
  private readonly progressService: ProgressService;
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private initPromise: Promise<void> | null = null;

  constructor(deps: QuizzesServiceDeps) {
    this.coursesService = deps.coursesService;
    this.lessonsService = deps.lessonsService;
    this.enrollmentsService = deps.enrollmentsService;
    this.progressService = deps.progressService;
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  private get QuizModel() {
    return getQuizModel(this.connection);
  }

  private get AttemptModel() {
    return getQuizAttemptModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = Promise.all([
        this.QuizModel.init(),
        this.AttemptModel.init(),
      ])
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  private async assertStudentCanTakeCourseQuiz(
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
      throw new NotFoundError('Quiz not found');
    }
    const lessonInfo =
      await this.lessonsService.getLessonOwnershipInfo(lessonId);
    if (!lessonInfo || !lessonInfo.isSectionPublished) {
      throw new NotFoundError('Quiz not found');
    }
    const enrolled = await this.enrollmentsService.hasActiveEnrollment(
      auth.userId,
      courseId
    );
    if (!enrolled) {
      throw new ForbiddenError(
        'Active course enrollment is required to take this quiz',
        API_ERROR_CODES.NOT_ENROLLED
      );
    }
  }

  async createOrReplaceQuiz(
    auth: AuthContext,
    lessonId: string,
    dto: CreateQuizRequestDto,
    meta: RequestMetadata = {}
  ): Promise<InstructorQuizDto> {
    await this.ensureModelsReady();

    const lessonInfo =
      await this.lessonsService.getLessonOwnershipInfo(lessonId);
    if (!lessonInfo) {
      throw new NotFoundError('Lesson not found');
    }
    if (lessonInfo.type !== 'quiz') {
      throw new UnprocessableEntityError(
        'Quizzes can only be attached to lessons with type "quiz"'
      );
    }
    await this.coursesService.assertCanManageCourse(auth, lessonInfo.courseId);

    const normalizedQuestions = dto.questions.map((q) => ({
      _id: new Types.ObjectId(),
      type: q.type,
      prompt: q.prompt,
      codeSnippet: q.codeSnippet ?? null,
      imageUrl: q.imageUrl ?? null,
      options: q.options.map((o) => ({
        id: o.id,
        text: o.text,
        isCorrect: o.isCorrect,
      })),
      numericAnswer: q.numericAnswer
        ? {
            value: q.numericAnswer.value,
            tolerance: q.numericAnswer.tolerance,
            unit: q.numericAnswer.unit ?? null,
          }
        : null,
      points: q.points,
      explanation: q.explanation ?? null,
    }));

    const saved = await this.QuizModel.findOneAndUpdate(
      { lessonId: new Types.ObjectId(lessonId) },
      {
        $set: {
          courseId: new Types.ObjectId(lessonInfo.courseId),
          lessonId: new Types.ObjectId(lessonId),
          title: dto.title,
          instructions: dto.instructions ?? null,
          timeLimitSec: dto.timeLimitSec ?? null,
          passingScorePct: dto.passingScorePct,
          maxAttempts: dto.maxAttempts,
          shuffleQuestions: dto.shuffleQuestions,
          showCorrectAnswersAfter: dto.showCorrectAnswersAfter,
          questions: normalizedQuestions,
        },
      },
      { upsert: true, returnDocument: 'after' }
    )
      .lean<QuizRecord>()
      .exec();

    const result = toInstructorQuizDto(saved);
    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'quizzes.upserted',
      resourceType: 'quiz',
      resourceId: result.id,
      after: { lessonId, courseId: lessonInfo.courseId, title: result.title },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });
    return result;
  }

  async updateQuiz(
    auth: AuthContext,
    quizId: string,
    dto: UpdateQuizRequestDto,
    meta: RequestMetadata = {}
  ): Promise<InstructorQuizDto> {
    await this.ensureModelsReady();

    const existing = await this.QuizModel.findById(
      new Types.ObjectId(quizId)
    ).exec();
    if (!existing) {
      throw new NotFoundError('Quiz not found');
    }

    await this.coursesService.assertCanManageCourse(
      auth,
      existing.courseId.toString()
    );

    if (dto.title !== undefined) existing.title = dto.title;
    if (dto.instructions !== undefined) existing.instructions = dto.instructions;
    if (dto.timeLimitSec !== undefined) existing.timeLimitSec = dto.timeLimitSec;
    if (dto.passingScorePct !== undefined) {
      existing.passingScorePct = dto.passingScorePct;
    }
    if (dto.maxAttempts !== undefined) existing.maxAttempts = dto.maxAttempts;
    if (dto.shuffleQuestions !== undefined) {
      existing.shuffleQuestions = dto.shuffleQuestions;
    }
    if (dto.showCorrectAnswersAfter !== undefined) {
      existing.showCorrectAnswersAfter = dto.showCorrectAnswersAfter;
    }
    if (dto.questions !== undefined) {
      existing.questions = dto.questions.map((q) => ({
        _id: new Types.ObjectId(),
        type: q.type,
        prompt: q.prompt,
        codeSnippet: q.codeSnippet ?? null,
        imageUrl: q.imageUrl ?? null,
        options: q.options.map((o) => ({
          id: o.id,
          text: o.text,
          isCorrect: o.isCorrect,
        })),
        numericAnswer: q.numericAnswer
          ? {
              value: q.numericAnswer.value,
              tolerance: q.numericAnswer.tolerance,
              unit: q.numericAnswer.unit ?? null,
            }
          : null,
        points: q.points,
        explanation: q.explanation ?? null,
      }));
    }

    await existing.save();
    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'quizzes.updated',
      resourceType: 'quiz',
      resourceId: quizId,
      after: { updatedFields: Object.keys(dto) },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });
    return toInstructorQuizDto(existing.toObject());
  }

  async getQuizForInstructorByLesson(
    auth: AuthContext,
    lessonId: string
  ): Promise<InstructorQuizDto> {
    await this.ensureModelsReady();
    const quiz = await this.QuizModel.findOne({
      lessonId: new Types.ObjectId(lessonId),
    })
      .lean<QuizRecord | null>()
      .exec();
    if (!quiz) {
      throw new NotFoundError('Quiz not found for this lesson');
    }
    await this.coursesService.assertCanManageCourse(
      auth,
      quiz.courseId.toString()
    );
    return toInstructorQuizDto(quiz);
  }

  async getQuizForStudentByLesson(
    auth: AuthContext,
    lessonId: string
  ): Promise<StudentQuizDto> {
    await this.ensureModelsReady();
    const quiz = await this.QuizModel.findOne({
      lessonId: new Types.ObjectId(lessonId),
    })
      .lean<QuizRecord | null>()
      .exec();
    if (!quiz) {
      throw new NotFoundError('Quiz not found for this lesson');
    }
    await this.assertStudentCanTakeCourseQuiz(
      auth,
      quiz.courseId.toString(),
      quiz.lessonId.toString()
    );
    return toStudentQuizDto(quiz);
  }

  async getQuizForStudent(
    auth: AuthContext,
    quizId: string
  ): Promise<StudentQuizDto> {
    await this.ensureModelsReady();
    const quiz = await this.QuizModel.findById(new Types.ObjectId(quizId))
      .lean<QuizRecord | null>()
      .exec();
    if (!quiz) {
      throw new NotFoundError('Quiz not found');
    }
    await this.assertStudentCanTakeCourseQuiz(
      auth,
      quiz.courseId.toString(),
      quiz.lessonId.toString()
    );
    return toStudentQuizDto(quiz);
  }

  async startAttempt(
    auth: AuthContext,
    quizId: string
  ): Promise<QuizAttemptDto> {
    await this.ensureModelsReady();
    const quiz = await this.QuizModel.findById(new Types.ObjectId(quizId))
      .lean<QuizRecord | null>()
      .exec();
    if (!quiz) {
      throw new NotFoundError('Quiz not found');
    }

    await this.assertStudentCanTakeCourseQuiz(
      auth,
      quiz.courseId.toString(),
      quiz.lessonId.toString()
    );

    const userObjectId = new Types.ObjectId(auth.userId);
    const existingAttempts = await this.AttemptModel.find({
      quizId: quiz._id,
      userId: userObjectId,
    })
      .sort({ attemptNumber: -1 })
      .lean<QuizAttemptRecord[]>()
      .exec();

    // Return existing active in-progress attempt if not expired
    const inProgress = existingAttempts.find((a) => a.status === 'in_progress');
    if (inProgress) {
      const expired =
        inProgress.expiresAt !== null &&
        Date.now() > inProgress.expiresAt.getTime() + TIMER_GRACE_MS;
      if (!expired) {
        return toQuizAttemptDto(inProgress);
      }
      await this.AttemptModel.updateOne(
        { _id: inProgress._id, status: 'in_progress' },
        {
          $set: {
            status: 'timed_out',
            answers: [],
            scoreEarned: 0,
            scorePct: 0,
            passed: false,
            submittedAt: new Date(),
          },
        }
      ).exec();
    }

    if (existingAttempts.length >= quiz.maxAttempts) {
      throw new UnprocessableEntityError(
        `Maximum attempts (${quiz.maxAttempts}) reached for this quiz`,
        API_ERROR_CODES.QUIZ_ATTEMPT_LIMIT_REACHED
      );
    }

    const now = new Date();
    const expiresAt = quiz.timeLimitSec
      ? new Date(now.getTime() + quiz.timeLimitSec * 1000)
      : null;
    const maxScore = quiz.questions.reduce((sum, q) => sum + q.points, 0);

    try {
      const created = await this.AttemptModel.create({
        quizId: quiz._id,
        courseId: quiz.courseId,
        userId: userObjectId,
        attemptNumber: (existingAttempts[0]?.attemptNumber ?? 0) + 1,
        status: 'in_progress',
        answers: [],
        scoreEarned: 0,
        maxScore,
        scorePct: 0,
        passed: false,
        startedAt: now,
        expiresAt,
        submittedAt: null,
      });

      return toQuizAttemptDto(created.toObject());
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const concurrent = await this.AttemptModel.findOne({
          quizId: quiz._id,
          userId: userObjectId,
          status: 'in_progress',
        })
          .sort({ attemptNumber: -1 })
          .lean<QuizAttemptRecord | null>()
          .exec();
        if (concurrent) {
          return toQuizAttemptDto(concurrent);
        }
        throw new ConflictError(
          'Concurrent quiz attempt creation detected; please retry'
        );
      }
      throw error;
    }
  }

  async submitAttempt(
    auth: AuthContext,
    attemptId: string,
    dto: SubmitQuizAttemptRequestDto
  ): Promise<QuizAttemptDto> {
    await this.ensureModelsReady();

    const attempt = await this.AttemptModel.findById(
      new Types.ObjectId(attemptId)
    )
      .lean<QuizAttemptRecord | null>()
      .exec();
    if (!attempt) {
      throw new NotFoundError('Quiz attempt not found');
    }
    if (attempt.userId.toString() !== auth.userId) {
      throw new ForbiddenError('You do not own this quiz attempt');
    }
    if (attempt.status !== 'in_progress') {
      throw new UnprocessableEntityError(
        'This quiz attempt has already been submitted',
        API_ERROR_CODES.INVALID_STATE_TRANSITION
      );
    }

    const quiz = await this.QuizModel.findById(attempt.quizId)
      .lean<QuizRecord | null>()
      .exec();
    if (!quiz) {
      throw new NotFoundError('Quiz not found');
    }

    const now = new Date();
    const isTimedOut =
      attempt.expiresAt !== null &&
      now.getTime() > attempt.expiresAt.getTime() + TIMER_GRACE_MS;

    if (isTimedOut) {
      // Atomically close expired attempt without grading or leaking answers/explanations
      const closed = await this.AttemptModel.findOneAndUpdate(
        {
          _id: attempt._id,
          userId: new Types.ObjectId(auth.userId),
          status: 'in_progress',
        },
        {
          $set: {
            status: 'timed_out',
            answers: [],
            scoreEarned: 0,
            scorePct: 0,
            passed: false,
            submittedAt: now,
          },
        },
        { returnDocument: 'after' }
      )
        .lean<QuizAttemptRecord | null>()
        .exec();

      if (!closed) {
        throw new UnprocessableEntityError(
          'This quiz attempt has already been submitted',
          API_ERROR_CODES.INVALID_STATE_TRANSITION
        );
      }

      throw new UnprocessableEntityError(
        'Quiz attempt time limit has expired',
        API_ERROR_CODES.QUIZ_ATTEMPT_EXPIRED
      );
    }

    const graded = gradeQuizSubmission(
      quiz.questions,
      dto.answers,
      quiz.passingScorePct
    );

    const updated = await this.AttemptModel.findOneAndUpdate(
      {
        _id: attempt._id,
        userId: new Types.ObjectId(auth.userId),
        status: 'in_progress',
      },
      {
        $set: {
          status: 'submitted',
          answers: graded.gradedAnswers,
          scoreEarned: graded.scoreEarned,
          maxScore: graded.maxScore,
          scorePct: graded.scorePct,
          passed: graded.passed,
          submittedAt: now,
        },
      },
      { returnDocument: 'after' }
    )
      .lean<QuizAttemptRecord | null>()
      .exec();

    if (!updated) {
      throw new UnprocessableEntityError(
        'This quiz attempt has already been submitted',
        API_ERROR_CODES.INVALID_STATE_TRANSITION
      );
    }

    if (updated.passed) {
      await this.progressService.markGradedLessonCompleted(
        auth.userId,
        quiz.lessonId.toString()
      );
    }

    return toQuizAttemptDto(updated, {
      includeExplanations: quiz.showCorrectAnswersAfter,
    });
  }

  async listMyAttempts(
    auth: AuthContext,
    quizId: string
  ): Promise<QuizAttemptDto[]> {
    await this.ensureModelsReady();
    const quiz = await this.QuizModel.findById(new Types.ObjectId(quizId))
      .lean<QuizRecord | null>()
      .exec();
    if (!quiz) {
      throw new NotFoundError('Quiz not found');
    }
    await this.assertStudentCanTakeCourseQuiz(
      auth,
      quiz.courseId.toString(),
      quiz.lessonId.toString()
    );

    const records = await this.AttemptModel.find({
      quizId: quiz._id,
      userId: new Types.ObjectId(auth.userId),
    })
      .sort({ attemptNumber: -1 })
      .lean<QuizAttemptRecord[]>()
      .exec();

    return records.map((r) =>
      toQuizAttemptDto(r, { includeExplanations: quiz.showCorrectAnswersAfter })
    );
  }

  /**
   * Used by `CertificatesService` to verify `completionRules.requireAllQuizzesPass`.
   * Strictly scoped to published-section, certificate-required lessons.
   */
  async hasPassedAllCourseQuizzes(
    userId: string,
    courseId: string
  ): Promise<boolean> {
    await this.ensureModelsReady();
    const requiredLessonIds =
      await this.lessonsService.listRequiredLessonIdsForCourse(courseId);
    if (requiredLessonIds.length === 0) return true;

    const courseObjectId = new Types.ObjectId(courseId);
    const quizzes = await this.QuizModel.find({
      courseId: courseObjectId,
      lessonId: { $in: requiredLessonIds },
    })
      .select('_id')
      .lean<Array<{ _id: Types.ObjectId }>>()
      .exec();
    if (quizzes.length === 0) return true;

    const passedQuizIds = await this.AttemptModel.find({
      courseId: courseObjectId,
      quizId: { $in: quizzes.map((q) => q._id) },
      userId: new Types.ObjectId(userId),
      passed: true,
    })
      .distinct('quizId')
      .exec();

    const passedSet = new Set(
      (passedQuizIds as Types.ObjectId[]).map((id) => id.toString())
    );
    return quizzes.every((q) => passedSet.has(q._id.toString()));
  }
}
