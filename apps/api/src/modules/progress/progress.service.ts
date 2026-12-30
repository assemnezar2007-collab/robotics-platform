import mongoose, { Types, type Connection } from 'mongoose';
import {
  API_ERROR_CODES,
  type LessonProgressDto,
  type LessonType,
  type UpdateLessonProgressDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import { ForbiddenError, NotFoundError } from '../../errors/index.js';
import type { EnrollmentsService } from '../enrollments/enrollment.service.js';
import {
  getLessonProgressModel,
  type LessonProgressRecord,
} from './lesson-progress.model.js';
import { toLessonProgressDto } from './progress.dto.js';

export interface LessonProgressLookup {
  getLessonCompletionContext(lessonId: string): Promise<{
    lessonId: string;
    courseId: string;
    lessonType: LessonType;
    minVideoWatchPct: number;
    requiredLessonIds: string[];
  } | null>;
}

export interface ProgressServiceDeps {
  enrollmentsService: EnrollmentsService;
  connection?: Connection;
}

export class ProgressService {
  private readonly enrollmentsService: EnrollmentsService;
  private readonly connection: Connection;
  private lessonLookup: LessonProgressLookup | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(deps: ProgressServiceDeps) {
    this.enrollmentsService = deps.enrollmentsService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  setLessonLookup(lookup: LessonProgressLookup): void {
    this.lessonLookup = lookup;
  }

  private get ProgressModel() {
    return getLessonProgressModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.ProgressModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  async getResumePositionSec(
    userId: string | null,
    lessonId: string
  ): Promise<number> {
    if (!userId) return 0;
    await this.ensureModelsReady();
    const record = await this.ProgressModel.findOne({
      userId: new Types.ObjectId(userId),
      lessonId: new Types.ObjectId(lessonId),
    })
      .select('lastPositionSec')
      .lean<{ lastPositionSec: number } | null>()
      .exec();

    return record?.lastPositionSec ?? 0;
  }

  async listMyCourseProgress(
    auth: AuthContext,
    courseId: string
  ): Promise<LessonProgressDto[]> {
    await this.ensureModelsReady();
    const records = await this.ProgressModel.find({
      userId: new Types.ObjectId(auth.userId),
      courseId: new Types.ObjectId(courseId),
    })
      .lean<LessonProgressRecord[]>()
      .exec();

    return records.map(toLessonProgressDto);
  }

  async updateLessonProgress(
    auth: AuthContext,
    lessonId: string,
    dto: UpdateLessonProgressDto
  ): Promise<{
    lessonProgress: LessonProgressDto;
    courseProgressPct: number;
    completedLessonsCount: number;
  }> {
    await this.ensureModelsReady();

    const context = this.lessonLookup
      ? await this.lessonLookup.getLessonCompletionContext(lessonId)
      : null;

    if (!context) {
      throw new NotFoundError('Lesson not found');
    }

    const enrollment =
      await this.enrollmentsService.getActiveEnrollmentForCourse(
        auth.userId,
        context.courseId
      );
    if (!enrollment) {
      throw new ForbiddenError(
        'Active course enrollment is required to record lesson progress',
        API_ERROR_CODES.NOT_ENROLLED
      );
    }

    const userObjectId = new Types.ObjectId(auth.userId);
    const courseObjectId = new Types.ObjectId(context.courseId);
    const lessonObjectId = new Types.ObjectId(context.lessonId);
    const enrollmentObjectId = new Types.ObjectId(enrollment.id);

    const existing = await this.ProgressModel.findOne({
      userId: userObjectId,
      lessonId: lessonObjectId,
    }).exec();

    const nextMaxWatched = Math.max(
      existing?.maxWatchedPct ?? 0,
      dto.watchedPct
    );
    let reachedThreshold = false;
    if (context.lessonType === 'video') {
      // FR-PRG-03: Video lessons must meet minVideoWatchPct; client markCompleted cannot bypass
      reachedThreshold = nextMaxWatched >= context.minVideoWatchPct;
    } else if (
      context.lessonType === 'article' ||
      context.lessonType === 'resource_pack'
    ) {
      reachedThreshold =
        dto.markCompleted === true ||
        nextMaxWatched >= context.minVideoWatchPct;
    } else {
      // Quiz and assignment lessons are completed exclusively by server-side grading (Phase 5)
      reachedThreshold = false;
    }
    const isCompleted = existing?.status === 'completed' || reachedThreshold;
    const nextStatus = isCompleted ? 'completed' : 'in_progress';
    const nextCompletedAt = isCompleted
      ? (existing?.completedAt ?? new Date())
      : null;

    const saved = await this.ProgressModel.findOneAndUpdate(
      { userId: userObjectId, lessonId: lessonObjectId },
      {
        $set: {
          enrollmentId: enrollmentObjectId,
          courseId: courseObjectId,
          status: nextStatus,
          lastPositionSec: dto.lastPositionSec,
          maxWatchedPct: nextMaxWatched,
          completedAt: nextCompletedAt,
        },
      },
      { upsert: true, returnDocument: 'after' }
    )
      .lean<LessonProgressRecord>()
      .exec();

    // Compute aggregate course completion percentage over required lessons
    const requiredSet = new Set(context.requiredLessonIds);
    const completedRecords = await this.ProgressModel.find({
      userId: userObjectId,
      courseId: courseObjectId,
      status: 'completed',
    })
      .select('lessonId')
      .lean<Array<{ lessonId: Types.ObjectId }>>()
      .exec();

    const completedRequiredCount = completedRecords.filter((rec) =>
      requiredSet.has(rec.lessonId.toString())
    ).length;
    const totalRequired = requiredSet.size;
    const courseProgressPct =
      totalRequired > 0
        ? Math.min(100, Math.round((completedRequiredCount / totalRequired) * 100))
        : 0;

    await this.enrollmentsService.updateProgressCache({
      enrollmentId: enrollmentObjectId,
      progressPct: courseProgressPct,
      completedLessonsCount: completedRecords.length,
      lastAccessedLessonId: lessonObjectId,
      isCourseCompleted: totalRequired > 0 && completedRequiredCount >= totalRequired,
    });

    return {
      lessonProgress: toLessonProgressDto(saved),
      courseProgressPct,
      completedLessonsCount: completedRecords.length,
    };
  }

  /**
   * Server-only completion trigger invoked strictly when a student passes a graded
   * `quiz` or `assignment` lesson (never callable directly by client progress PATCH).
   */
  async markGradedLessonCompleted(
    userId: string,
    lessonId: string
  ): Promise<void> {
    await this.ensureModelsReady();
    const context = this.lessonLookup
      ? await this.lessonLookup.getLessonCompletionContext(lessonId)
      : null;
    if (!context) return;

    const enrollment =
      await this.enrollmentsService.getActiveEnrollmentForCourse(
        userId,
        context.courseId
      );
    if (!enrollment) return;

    const userObjectId = new Types.ObjectId(userId);
    const courseObjectId = new Types.ObjectId(context.courseId);
    const lessonObjectId = new Types.ObjectId(context.lessonId);
    const enrollmentObjectId = new Types.ObjectId(enrollment.id);

    const existing = await this.ProgressModel.findOne({
      userId: userObjectId,
      lessonId: lessonObjectId,
    }).exec();

    await this.ProgressModel.findOneAndUpdate(
      { userId: userObjectId, lessonId: lessonObjectId },
      {
        $set: {
          enrollmentId: enrollmentObjectId,
          courseId: courseObjectId,
          status: 'completed',
          maxWatchedPct: 100,
          completedAt: existing?.completedAt ?? new Date(),
        },
        $setOnInsert: {
          lastPositionSec: 0,
        },
      },
      { upsert: true, returnDocument: 'after' }
    ).exec();

    const requiredSet = new Set(context.requiredLessonIds);
    const completedRecords = await this.ProgressModel.find({
      userId: userObjectId,
      courseId: courseObjectId,
      status: 'completed',
    })
      .select('lessonId')
      .lean<Array<{ lessonId: Types.ObjectId }>>()
      .exec();

    const completedRequiredCount = completedRecords.filter((rec) =>
      requiredSet.has(rec.lessonId.toString())
    ).length;
    const totalRequired = requiredSet.size;
    const courseProgressPct =
      totalRequired > 0
        ? Math.min(100, Math.round((completedRequiredCount / totalRequired) * 100))
        : 0;

    await this.enrollmentsService.updateProgressCache({
      enrollmentId: enrollmentObjectId,
      progressPct: courseProgressPct,
      completedLessonsCount: completedRecords.length,
      lastAccessedLessonId: lessonObjectId,
      isCourseCompleted:
        totalRequired > 0 && completedRequiredCount >= totalRequired,
    });
  }
}
