import mongoose, {
  Types,
  type ClientSession,
  type Connection,
} from 'mongoose';
import {
  API_ERROR_CODES,
  type AdminGrantEnrollmentDto,
  type AdminUpdateEnrollmentStatusDto,
  type EnrollmentDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../errors/index.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import { toEnrollmentDto } from './enrollment.dto.js';
import {
  getEnrollmentModel,
  type EnrollmentRecord,
} from './enrollment.model.js';

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

export interface CourseEnrollmentLookup {
  getCourseEnrollmentInfo(courseId: string): Promise<{
    id: string;
    status: string;
    pricingType: 'free' | 'paid';
  } | null>;
  incrementEnrollmentCount(
    courseId: Types.ObjectId,
    delta: number,
    session?: ClientSession
  ): Promise<void>;
}

export interface EnrollmentsServiceDeps {
  auditService: AuditService;
  connection?: Connection;
}

export class EnrollmentsService {
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private courseLookup: CourseEnrollmentLookup | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(deps: EnrollmentsServiceDeps) {
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  setCourseLookup(lookup: CourseEnrollmentLookup): void {
    this.courseLookup = lookup;
  }

  private get EnrollmentModel() {
    return getEnrollmentModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.EnrollmentModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  async hasActiveEnrollment(
    userId: string,
    courseId: string
  ): Promise<boolean> {
    await this.ensureModelsReady();
    const record = await this.EnrollmentModel.findOne({
      userId: new Types.ObjectId(userId),
      courseId: new Types.ObjectId(courseId),
      status: { $in: ['active', 'completed'] },
    })
      .select('_id expiresAt')
      .lean<{ _id: Types.ObjectId; expiresAt: Date | null } | null>()
      .exec();

    if (!record) return false;
    if (record.expiresAt && record.expiresAt.getTime() < Date.now()) {
      return false;
    }
    return true;
  }

  async getActiveEnrollmentForCourse(
    userId: string,
    courseId: string
  ): Promise<EnrollmentDto | null> {
    await this.ensureModelsReady();
    const record = await this.EnrollmentModel.findOne({
      userId: new Types.ObjectId(userId),
      courseId: new Types.ObjectId(courseId),
      status: { $in: ['active', 'completed'] },
    })
      .lean<EnrollmentRecord | null>()
      .exec();

    if (!record) return null;
    if (record.expiresAt && record.expiresAt.getTime() < Date.now()) {
      return null;
    }
    return toEnrollmentDto(record);
  }

  async selfEnrollFreeCourse(
    auth: AuthContext,
    courseId: string
  ): Promise<EnrollmentDto> {
    await this.ensureModelsReady();
    if (!this.courseLookup) {
      throw new Error('CourseEnrollmentLookup is not configured');
    }

    const course = await this.courseLookup.getCourseEnrollmentInfo(courseId);

    if (!course || course.status !== 'published') {
      throw new NotFoundError('Published course not found');
    }

    if (course.pricingType !== 'free') {
      throw new UnprocessableEntityError(
        'Paid courses require checkout payment before enrollment'
      );
    }

    try {
      const created = await this.EnrollmentModel.create({
        userId: new Types.ObjectId(auth.userId),
        courseId: new Types.ObjectId(courseId),
        orderId: null,
        source: 'free',
        status: 'active',
        progressPct: 0,
        completedLessonsCount: 0,
        lastAccessedLessonId: null,
        enrolledAt: new Date(),
        completedAt: null,
        expiresAt: null,
      });

      await this.courseLookup.incrementEnrollmentCount(
        new Types.ObjectId(courseId),
        1
      );

      return toEnrollmentDto(created.toObject());
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError(
          'You are already enrolled in this course',
          API_ERROR_CODES.ALREADY_ENROLLED
        );
      }
      throw error;
    }
  }

  async listMyEnrollments(auth: AuthContext): Promise<EnrollmentDto[]> {
    await this.ensureModelsReady();
    const records = await this.EnrollmentModel.find({
      userId: new Types.ObjectId(auth.userId),
      status: { $in: ['active', 'completed'] },
    })
      .sort({ updatedAt: -1 })
      .lean<EnrollmentRecord[]>()
      .exec();

    return records.map(toEnrollmentDto);
  }

  async getMyEnrollmentForCourse(
    auth: AuthContext,
    courseId: string
  ): Promise<EnrollmentDto> {
    await this.ensureModelsReady();
    const record = await this.EnrollmentModel.findOne({
      userId: new Types.ObjectId(auth.userId),
      courseId: new Types.ObjectId(courseId),
    })
      .lean<EnrollmentRecord | null>()
      .exec();

    if (!record) {
      throw new NotFoundError('Enrollment not found for this course');
    }

    return toEnrollmentDto(record);
  }

  async adminGrantEnrollment(
    auth: AuthContext,
    dto: AdminGrantEnrollmentDto,
    meta: RequestMetadata = {}
  ): Promise<EnrollmentDto> {
    await this.ensureModelsReady();
    if (!this.courseLookup) {
      throw new Error('CourseEnrollmentLookup is not configured');
    }

    const course = await this.courseLookup.getCourseEnrollmentInfo(
      dto.courseId
    );
    if (!course) {
      throw new NotFoundError('Course not found');
    }

    try {
      const created = await this.EnrollmentModel.create({
        userId: new Types.ObjectId(dto.userId),
        courseId: new Types.ObjectId(dto.courseId),
        orderId: null,
        source: 'admin_grant',
        status: 'active',
        progressPct: 0,
        completedLessonsCount: 0,
        lastAccessedLessonId: null,
        enrolledAt: new Date(),
        completedAt: null,
        expiresAt: null,
      });

      await this.courseLookup.incrementEnrollmentCount(
        new Types.ObjectId(dto.courseId),
        1
      );

      const result = toEnrollmentDto(created.toObject());
      await this.auditService.record({
        actorId: auth.userId,
        actorRoles: auth.roles,
        action: 'enrollments.admin_granted',
        resourceType: 'enrollment',
        resourceId: result.id,
        after: {
          userId: dto.userId,
          courseId: dto.courseId,
          reason: dto.reason ?? null,
        },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });

      return result;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError(
          'User is already enrolled in this course',
          API_ERROR_CODES.ALREADY_ENROLLED
        );
      }
      throw error;
    }
  }

  async adminUpdateEnrollmentStatus(
    auth: AuthContext,
    enrollmentId: string,
    dto: AdminUpdateEnrollmentStatusDto,
    meta: RequestMetadata = {}
  ): Promise<EnrollmentDto> {
    await this.ensureModelsReady();

    const existing = await this.EnrollmentModel.findById(
      new Types.ObjectId(enrollmentId)
    ).exec();

    if (!existing) {
      throw new NotFoundError('Enrollment not found');
    }

    const prevStatus = existing.status;
    existing.status = dto.status;
    await existing.save();

    const wasCounted = prevStatus === 'active' || prevStatus === 'completed';
    const isCounted = dto.status === 'active';
    if (this.courseLookup && wasCounted !== isCounted) {
      await this.courseLookup.incrementEnrollmentCount(
        existing.courseId,
        isCounted ? 1 : -1
      );
    }

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'enrollments.status_updated',
      resourceType: 'enrollment',
      resourceId: enrollmentId,
      before: { status: prevStatus },
      after: { status: dto.status, reason: dto.reason ?? null },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return toEnrollmentDto(existing.toObject());
  }

  async updateProgressCache(params: {
    enrollmentId: Types.ObjectId;
    progressPct: number;
    completedLessonsCount: number;
    lastAccessedLessonId: Types.ObjectId;
    isCourseCompleted: boolean;
  }): Promise<void> {
    await this.ensureModelsReady();
    const setFields: Record<string, unknown> = {
      progressPct: params.progressPct,
      completedLessonsCount: params.completedLessonsCount,
      lastAccessedLessonId: params.lastAccessedLessonId,
    };
    if (params.isCourseCompleted) {
      setFields.status = 'completed';
    }
    await this.EnrollmentModel.updateOne(
      { _id: params.enrollmentId },
      { $set: setFields }
    ).exec();
    if (params.isCourseCompleted) {
      // Preserve historical completedAt timestamp once populated
      await this.EnrollmentModel.updateOne(
        { _id: params.enrollmentId, completedAt: null },
        { $set: { completedAt: new Date() } }
      ).exec();
    }
  }

  /**
   * Idempotently grants enrollments for courses and hardware bundles upon server-verified payment.
   * Uses unique `(userId, courseId)` upsert so webhook retries never create duplicates or double-count stats.
   */
  async grantOrderEnrollments(
    params: {
      userId: Types.ObjectId;
      orderId: Types.ObjectId;
      courseIds: readonly Types.ObjectId[];
      source: 'purchase' | 'bundle';
    },
    session: ClientSession
  ): Promise<void> {
    await this.ensureModelsReady();
    const dedupedIds = Array.from(
      new Set(params.courseIds.map((id) => id.toString()))
    ).map((id) => new Types.ObjectId(id));

    for (const courseId of dedupedIds) {
      const existing = await this.EnrollmentModel.findOne({
        userId: params.userId,
        courseId,
      })
        .session(session)
        .exec();

      if (existing) {
        if (existing.status === 'suspended' || existing.status === 'refunded') {
          existing.status = 'active';
          existing.orderId = params.orderId;
          await existing.save({ session });
          if (this.courseLookup) {
            await this.courseLookup.incrementEnrollmentCount(courseId, 1, session);
          }
        }
        continue;
      }

      await this.EnrollmentModel.create(
        [
          {
            userId: params.userId,
            courseId,
            orderId: params.orderId,
            source: params.source,
            status: 'active',
            progressPct: 0,
            completedLessonsCount: 0,
            lastAccessedLessonId: null,
            enrolledAt: new Date(),
            completedAt: null,
            expiresAt: null,
          },
        ],
        { session }
      );

      if (this.courseLookup) {
        await this.courseLookup.incrementEnrollmentCount(courseId, 1, session);
      }
    }
  }

  /**
   * Revokes active/completed enrollments tied to a refunded order (inside the refund transaction).
   * Returns the affected courseIds so CertificatesService can optionally revoke issued certificates.
   */
  async revokeOrderEnrollments(
    params: {
      orderId: Types.ObjectId;
      userId: Types.ObjectId;
      courseIds: readonly Types.ObjectId[];
    },
    session: ClientSession
  ): Promise<string[]> {
    await this.ensureModelsReady();
    const records = await this.EnrollmentModel.find({
      userId: params.userId,
      orderId: params.orderId,
      status: { $in: ['active', 'completed'] },
    })
      .session(session)
      .exec();

    const affectedCourseIds: string[] = [];
    for (const rec of records) {
      rec.status = 'refunded';
      await rec.save({ session });
      affectedCourseIds.push(rec.courseId.toString());
      if (this.courseLookup) {
        await this.courseLookup.incrementEnrollmentCount(
          rec.courseId,
          -1,
          session
        );
      }
    }

    return affectedCourseIds;
  }

  async getEnrollmentMetrics(courseIds?: readonly string[]): Promise<{
    totalEnrollments: number;
    activeEnrollments: number;
    completedEnrollments: number;
    averageProgressPct: number;
  }> {
    await this.ensureModelsReady();
    const match: Record<string, unknown> = {
      status: { $in: ['active', 'completed'] },
    };
    if (courseIds) {
      if (courseIds.length === 0) {
        return {
          totalEnrollments: 0,
          activeEnrollments: 0,
          completedEnrollments: 0,
          averageProgressPct: 0,
        };
      }
      match.courseId = {
        $in: courseIds.map((id) => new Types.ObjectId(id)),
      };
    }

    const agg = await this.EnrollmentModel.aggregate<{
      _id: null;
      total: number;
      active: number;
      completed: number;
      avgProgress: number;
    }>([
      { $match: match },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          active: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
          completed: {
            $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] },
          },
          avgProgress: { $avg: '$progressPct' },
        },
      },
    ]).exec();

    const row = agg[0];
    return {
      totalEnrollments: row?.total ?? 0,
      activeEnrollments: row?.active ?? 0,
      completedEnrollments: row?.completed ?? 0,
      averageProgressPct: Math.round((row?.avgProgress ?? 0) * 100) / 100,
    };
  }

  async countEnrollmentsCreatedBetween(from: Date, to: Date): Promise<number> {
    await this.ensureModelsReady();
    return this.EnrollmentModel.countDocuments({
      enrolledAt: { $gte: from, $lt: to },
    }).exec();
  }

  async listEnrollmentReportRows(
    fromDate: Date,
    limit: number
  ): Promise<
    Array<{
      enrollmentId: string;
      userId: string;
      courseId: string;
      source: string;
      status: string;
      progressPct: number;
      enrolledAt: string;
    }>
  > {
    await this.ensureModelsReady();
    const records = await this.EnrollmentModel.find({
      enrolledAt: { $gte: fromDate },
    })
      .sort({ enrolledAt: -1 })
      .limit(limit)
      .lean<EnrollmentRecord[]>()
      .exec();

    return records.map((r) => ({
      enrollmentId: r._id.toString(),
      userId: r.userId.toString(),
      courseId: r.courseId.toString(),
      source: r.source,
      status: r.status,
      progressPct: r.progressPct,
      enrolledAt: r.enrolledAt.toISOString(),
    }));
  }
}
