import mongoose, { Types, type Connection } from 'mongoose';
import {
  API_ERROR_CODES,
  PERMISSIONS,
  type AuthMessageResponseDto,
  type CreateLessonRequestDto,
  type LessonDetailDto,
  type LessonPlaybackResponseDto,
  type LessonSummaryDto,
  type LessonType,
  type ReorderLessonsRequestDto,
  type UpdateLessonRequestDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../errors/index.js';
import { withTransaction } from '../../utils/transaction.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type { EnrollmentsService } from '../enrollments/enrollment.service.js';
import type {
  LessonProgressLookup,
  ProgressService,
} from '../progress/progress.service.js';
import type {
  VideoReferenceChecker,
  VideosService,
} from '../videos/video.service.js';
import { toLessonDetailDto, toLessonSummaryDto } from './lesson.dto.js';
import { getLessonModel, type LessonRecord } from './lesson.model.js';

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

export interface LessonCourseAccessHelper {
  getCourseAccessContext(courseId: string): Promise<{
    id: string;
    instructorId: string;
    status: string;
    minVideoWatchPct: number;
  } | null>;
  assertCanManageCourse(auth: AuthContext, courseId: string): Promise<void>;
  getSectionCourseId(sectionId: string): Promise<string | null>;
  isSectionPublished(sectionId: string): Promise<boolean>;
  listPublishedSectionIds(courseId: Types.ObjectId): Promise<Types.ObjectId[]>;
  syncCourseLessonStats(courseId: Types.ObjectId): Promise<void>;
}

export interface LessonsServiceDeps {
  videosService: VideosService;
  enrollmentsService: EnrollmentsService;
  progressService: ProgressService;
  auditService: AuditService;
  connection?: Connection;
}

export class LessonsService
  implements LessonProgressLookup, VideoReferenceChecker
{
  private readonly videosService: VideosService;
  private readonly enrollmentsService: EnrollmentsService;
  private readonly progressService: ProgressService;
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private courseHelper: LessonCourseAccessHelper | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(deps: LessonsServiceDeps) {
    this.videosService = deps.videosService;
    this.enrollmentsService = deps.enrollmentsService;
    this.progressService = deps.progressService;
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;

    this.progressService.setLessonLookup(this);
    this.videosService.registerReferenceChecker(this);
  }

  setCourseHelper(helper: LessonCourseAccessHelper): void {
    this.courseHelper = helper;
  }

  private get LessonModel() {
    return getLessonModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.LessonModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  async listSummariesByCourse(
    courseId: Types.ObjectId
  ): Promise<LessonSummaryDto[]> {
    await this.ensureModelsReady();
    const records = await this.LessonModel.find({ courseId })
      .sort({ sortOrder: 1, createdAt: 1 })
      .lean<LessonRecord[]>()
      .exec();
    return records.map(toLessonSummaryDto);
  }

  async countLessonsInSection(sectionId: Types.ObjectId): Promise<number> {
    await this.ensureModelsReady();
    return this.LessonModel.countDocuments({ sectionId }).exec();
  }

  async computeCourseLessonStats(
    courseId: Types.ObjectId
  ): Promise<{ totalLessons: number; totalDurationSec: number }> {
    await this.ensureModelsReady();
    const lessons = await this.LessonModel.find({ courseId })
      .select('durationSec')
      .lean<Array<{ durationSec: number }>>()
      .exec();
    return {
      totalLessons: lessons.length,
      totalDurationSec: lessons.reduce((acc, l) => acc + (l.durationSec || 0), 0),
    };
  }

  async getLessonOwnershipInfo(lessonId: string): Promise<{
    lessonId: string;
    courseId: string;
    sectionId: string;
    type: LessonType;
    isSectionPublished: boolean;
  } | null> {
    await this.ensureModelsReady();
    const rec = await this.LessonModel.findById(new Types.ObjectId(lessonId))
      .select('_id courseId sectionId type')
      .lean<Pick<LessonRecord, '_id' | 'courseId' | 'sectionId' | 'type'> | null>()
      .exec();
    if (!rec) return null;
    const isSectionPublished = this.courseHelper
      ? await this.courseHelper.isSectionPublished(rec.sectionId.toString())
      : false;
    return {
      lessonId: rec._id.toString(),
      courseId: rec.courseId.toString(),
      sectionId: rec.sectionId.toString(),
      type: rec.type,
      isSectionPublished,
    };
  }

  /**
   * Lists lesson ObjectIds in published sections that are required for certificate
   * issuance. Used by QuizzesService and AssignmentsService so optional, draft-section,
   * or orphaned deleted-lesson assessments never block certificate claims.
   */
  async listRequiredLessonIdsForCourse(
    courseId: string
  ): Promise<Types.ObjectId[]> {
    await this.ensureModelsReady();
    if (!this.courseHelper) {
      return [];
    }
    const courseObjectId = new Types.ObjectId(courseId);
    const publishedSectionIds =
      await this.courseHelper.listPublishedSectionIds(courseObjectId);
    if (publishedSectionIds.length === 0) {
      return [];
    }
    const lessons = await this.LessonModel.find({
      courseId: courseObjectId,
      sectionId: { $in: publishedSectionIds },
      isRequiredForCertificate: true,
    })
      .select('_id')
      .lean<Array<{ _id: Types.ObjectId }>>()
      .exec();
    return lessons.map((l) => l._id);
  }

  async hasVideoAssetReferences(assetId: Types.ObjectId): Promise<boolean> {
    await this.ensureModelsReady();
    const count = await this.LessonModel.countDocuments({
      videoAssetId: assetId,
    }).exec();
    return count > 0;
  }

  async getLessonCompletionContext(lessonId: string): Promise<{
    lessonId: string;
    courseId: string;
    lessonType: LessonType;
    minVideoWatchPct: number;
    requiredLessonIds: string[];
  } | null> {
    await this.ensureModelsReady();
    const lesson = await this.LessonModel.findById(new Types.ObjectId(lessonId))
      .lean<LessonRecord | null>()
      .exec();
    if (!lesson || !this.courseHelper) {
      return null;
    }
    const [courseCtx, sectionPublished] = await Promise.all([
      this.courseHelper.getCourseAccessContext(lesson.courseId.toString()),
      this.courseHelper.isSectionPublished(lesson.sectionId.toString()),
    ]);
    if (!courseCtx || courseCtx.status !== 'published' || !sectionPublished) {
      return null;
    }

    const publishedSectionIds =
      await this.courseHelper.listPublishedSectionIds(lesson.courseId);

    const requiredLessons =
      publishedSectionIds.length === 0
        ? []
        : await this.LessonModel.find({
            courseId: lesson.courseId,
            sectionId: { $in: publishedSectionIds },
            isRequiredForCertificate: true,
          })
            .select('_id')
            .lean<Array<{ _id: Types.ObjectId }>>()
            .exec();

    return {
      lessonId: lesson._id.toString(),
      courseId: lesson.courseId.toString(),
      lessonType: lesson.type,
      minVideoWatchPct: courseCtx.minVideoWatchPct,
      requiredLessonIds: requiredLessons.map((l) => l._id.toString()),
    };
  }

  private async assertCanReadLesson(
    auth: AuthContext | undefined,
    lesson: LessonRecord
  ): Promise<void> {
    const courseCtx = this.courseHelper
      ? await this.courseHelper.getCourseAccessContext(
          lesson.courseId.toString()
        )
      : null;
    if (!courseCtx) {
      throw new NotFoundError('Course not found');
    }

    const isAdmin =
      auth?.permissions.includes(PERMISSIONS.COURSES_UPDATE_ANY) === true;
    const isOwner = auth !== undefined && courseCtx.instructorId === auth.userId;

    if (isAdmin || isOwner) {
      return;
    }

    if (courseCtx.status !== 'published') {
      throw new NotFoundError('Lesson not found');
    }

    const sectionPublished = await this.courseHelper!.isSectionPublished(
      lesson.sectionId.toString()
    );
    if (!sectionPublished) {
      throw new NotFoundError('Lesson not found');
    }

    if (lesson.isFreePreview) {
      return;
    }

    if (!auth) {
      throw new ForbiddenError(
        'Active course enrollment is required to access this lesson',
        API_ERROR_CODES.NOT_ENROLLED
      );
    }

    const enrolled = await this.enrollmentsService.hasActiveEnrollment(
      auth.userId,
      lesson.courseId.toString()
    );
    if (!enrolled) {
      throw new ForbiddenError(
        'Active course enrollment is required to access this lesson',
        API_ERROR_CODES.NOT_ENROLLED
      );
    }
  }

  async getLessonDetail(
    auth: AuthContext | undefined,
    lessonId: string
  ): Promise<LessonDetailDto> {
    await this.ensureModelsReady();
    const lesson = await this.LessonModel.findById(new Types.ObjectId(lessonId))
      .lean<LessonRecord | null>()
      .exec();
    if (!lesson) {
      throw new NotFoundError('Lesson not found');
    }

    await this.assertCanReadLesson(auth, lesson);
    return toLessonDetailDto(lesson);
  }

  async getLessonPlayback(
    auth: AuthContext | undefined,
    lessonId: string
  ): Promise<LessonPlaybackResponseDto> {
    await this.ensureModelsReady();
    const lesson = await this.LessonModel.findById(new Types.ObjectId(lessonId))
      .lean<LessonRecord | null>()
      .exec();
    if (!lesson) {
      throw new NotFoundError('Lesson not found');
    }

    await this.assertCanReadLesson(auth, lesson);

    if (!lesson.videoAssetId) {
      throw new UnprocessableEntityError(
        'This lesson does not have an attached video asset'
      );
    }

    const { asset, playback } =
      await this.videosService.issueSignedPlaybackForAsset({
        assetId: lesson.videoAssetId,
        lessonId: lesson._id.toString(),
        userId: auth?.userId ?? null,
      });

    const resumePositionSec = await this.progressService.getResumePositionSec(
      auth?.userId ?? null,
      lesson._id.toString()
    );

    return {
      lessonId: lesson._id.toString(),
      assetId: asset.id,
      provider: asset.provider,
      playbackUrl: playback.playbackUrl,
      expiresAt: playback.expiresAt,
      durationSec: asset.durationSec || lesson.durationSec,
      resumePositionSec,
    };
  }

  async createLesson(
    auth: AuthContext,
    sectionId: string,
    dto: CreateLessonRequestDto,
    meta: RequestMetadata = {}
  ): Promise<LessonDetailDto> {
    await this.ensureModelsReady();
    if (!this.courseHelper) {
      throw new Error('LessonCourseAccessHelper is not configured');
    }

    const courseId = await this.courseHelper.getSectionCourseId(sectionId);
    if (!courseId) {
      throw new NotFoundError('Section not found');
    }

    await this.courseHelper.assertCanManageCourse(auth, courseId);

    if (dto.videoAssetId) {
      await this.videosService.assertAssetBelongsToOwnerOrAdmin(
        auth,
        dto.videoAssetId
      );
    }

    const sectionObjectId = new Types.ObjectId(sectionId);
    const courseObjectId = new Types.ObjectId(courseId);
    const lastLesson = await this.LessonModel.findOne({
      sectionId: sectionObjectId,
    })
      .sort({ sortOrder: -1 })
      .select('sortOrder')
      .lean<{ sortOrder: number } | null>()
      .exec();
    const nextOrder = (lastLesson?.sortOrder ?? -1) + 1;

    try {
      const created = await this.LessonModel.create({
        courseId: courseObjectId,
        sectionId: sectionObjectId,
        title: dto.title,
        titleAr: dto.titleAr ?? null,
        slug: dto.slug,
        type: dto.type,
        sortOrder: nextOrder,
        isFreePreview: dto.isFreePreview,
        isRequiredForCertificate: dto.isRequiredForCertificate,
        videoAssetId: dto.videoAssetId
          ? new Types.ObjectId(dto.videoAssetId)
          : null,
        articleContent: dto.articleContent ?? null,
        resources: dto.resources,
        durationSec: dto.durationSec,
      });

      await this.courseHelper.syncCourseLessonStats(courseObjectId);
      const result = toLessonDetailDto(created.toObject());
      await this.auditService.record({
        actorId: auth.userId,
        actorRoles: auth.roles,
        action: 'lessons.created',
        resourceType: 'lesson',
        resourceId: result.id,
        after: { courseId, sectionId, slug: result.slug, type: result.type },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });
      return result;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError(
          `Lesson slug "${dto.slug}" already exists in this course`
        );
      }
      throw error;
    }
  }

  async updateLesson(
    auth: AuthContext,
    lessonId: string,
    dto: UpdateLessonRequestDto,
    meta: RequestMetadata = {}
  ): Promise<LessonDetailDto> {
    await this.ensureModelsReady();
    if (!this.courseHelper) {
      throw new Error('LessonCourseAccessHelper is not configured');
    }

    const existing = await this.LessonModel.findById(
      new Types.ObjectId(lessonId)
    ).exec();
    if (!existing) {
      throw new NotFoundError('Lesson not found');
    }

    await this.courseHelper.assertCanManageCourse(
      auth,
      existing.courseId.toString()
    );

    if (dto.videoAssetId) {
      await this.videosService.assertAssetBelongsToOwnerOrAdmin(
        auth,
        dto.videoAssetId
      );
    }

    if (dto.title !== undefined) existing.title = dto.title;
    if (dto.titleAr !== undefined) existing.titleAr = dto.titleAr;
    if (dto.slug !== undefined) existing.slug = dto.slug;
    if (dto.type !== undefined) existing.type = dto.type;
    if (dto.isFreePreview !== undefined) {
      existing.isFreePreview = dto.isFreePreview;
    }
    if (dto.isRequiredForCertificate !== undefined) {
      existing.isRequiredForCertificate = dto.isRequiredForCertificate;
    }
    if (dto.videoAssetId !== undefined) {
      existing.videoAssetId = dto.videoAssetId
        ? new Types.ObjectId(dto.videoAssetId)
        : null;
    }
    if (dto.articleContent !== undefined) {
      existing.articleContent = dto.articleContent;
    }
    if (dto.resources !== undefined) existing.resources = dto.resources;
    if (dto.durationSec !== undefined) existing.durationSec = dto.durationSec;

    try {
      await existing.save();
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError(
          `Lesson slug "${existing.slug}" already exists in this course`
        );
      }
      throw error;
    }

    await this.courseHelper.syncCourseLessonStats(existing.courseId);
    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'lessons.updated',
      resourceType: 'lesson',
      resourceId: lessonId,
      after: { updatedFields: Object.keys(dto) },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return toLessonDetailDto(existing.toObject());
  }

  async reorderLessons(
    auth: AuthContext,
    sectionId: string,
    dto: ReorderLessonsRequestDto
  ): Promise<LessonSummaryDto[]> {
    await this.ensureModelsReady();
    if (!this.courseHelper) {
      throw new Error('LessonCourseAccessHelper is not configured');
    }

    const courseId = await this.courseHelper.getSectionCourseId(sectionId);
    if (!courseId) {
      throw new NotFoundError('Section not found');
    }
    await this.courseHelper.assertCanManageCourse(auth, courseId);

    const sectionObjectId = new Types.ObjectId(sectionId);
    const existing = await this.LessonModel.find({ sectionId: sectionObjectId })
      .select('_id')
      .lean<Array<{ _id: Types.ObjectId }>>()
      .exec();

    const existingIds = new Set(existing.map((e) => e._id.toString()));
    if (
      dto.lessonIds.length !== existingIds.size ||
      new Set(dto.lessonIds).size !== existingIds.size ||
      dto.lessonIds.some((id) => !existingIds.has(id))
    ) {
      throw new UnprocessableEntityError(
        'lessonIds must contain every lesson in the target section exactly once'
      );
    }

    await withTransaction<void>(
      async (session) => {
        for (let idx = 0; idx < dto.lessonIds.length; idx++) {
          await this.LessonModel.updateOne(
            { _id: new Types.ObjectId(dto.lessonIds[idx]!), sectionId: sectionObjectId },
            { $set: { sortOrder: idx } },
            { session }
          ).exec();
        }
      },
      { connection: this.connection }
    );

    const reordered = await this.LessonModel.find({ sectionId: sectionObjectId })
      .sort({ sortOrder: 1 })
      .lean<LessonRecord[]>()
      .exec();
    return reordered.map(toLessonSummaryDto);
  }

  async deleteLesson(
    auth: AuthContext,
    lessonId: string,
    meta: RequestMetadata = {}
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();
    if (!this.courseHelper) {
      throw new Error('LessonCourseAccessHelper is not configured');
    }

    const existing = await this.LessonModel.findById(
      new Types.ObjectId(lessonId)
    )
      .lean<LessonRecord | null>()
      .exec();
    if (!existing) {
      throw new NotFoundError('Lesson not found');
    }

    await this.courseHelper.assertCanManageCourse(
      auth,
      existing.courseId.toString()
    );

    await this.LessonModel.deleteOne({ _id: existing._id }).exec();
    await this.courseHelper.syncCourseLessonStats(existing.courseId);

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'lessons.deleted',
      resourceType: 'lesson',
      resourceId: lessonId,
      before: { title: existing.title, courseId: existing.courseId.toString() },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return { message: 'Lesson deleted successfully' };
  }
}
