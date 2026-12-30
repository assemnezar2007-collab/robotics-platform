import crypto from 'node:crypto';
import mongoose, {
  Types,
  type ClientSession,
  type Connection,
} from 'mongoose';
import {
  API_ERROR_CODES,
  type CertificateDto,
  type PublicCertificateVerificationDto,
  type RevokeCertificateRequestDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../errors/index.js';
import type { AssignmentsService } from '../assignments/assignment.service.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type { CoursesService } from '../courses/course.service.js';
import type { EnrollmentsService } from '../enrollments/enrollment.service.js';
import type { QuizzesService } from '../quizzes/quiz.service.js';
import type { UsersService } from '../users/users.service.js';
import {
  toCertificateDto,
  toPublicCertificateVerificationDto,
} from './certificate.dto.js';
import {
  getCertificateModel,
  type CertificateRecord,
} from './certificate.model.js';

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

function generateCertificateCode(issuedAt: Date): string {
  const year = issuedAt.getUTCFullYear();
  const suffix = crypto.randomBytes(5).toString('hex').toUpperCase();
  return `RP-${year}-${suffix}`;
}

export interface CertificatesServiceDeps {
  coursesService: CoursesService;
  enrollmentsService: EnrollmentsService;
  quizzesService: QuizzesService;
  assignmentsService: AssignmentsService;
  usersService: UsersService;
  auditService: AuditService;
  connection?: Connection;
}

export class CertificatesService {
  private readonly coursesService: CoursesService;
  private readonly enrollmentsService: EnrollmentsService;
  private readonly quizzesService: QuizzesService;
  private readonly assignmentsService: AssignmentsService;
  private readonly usersService: UsersService;
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private initPromise: Promise<void> | null = null;

  constructor(deps: CertificatesServiceDeps) {
    this.coursesService = deps.coursesService;
    this.enrollmentsService = deps.enrollmentsService;
    this.quizzesService = deps.quizzesService;
    this.assignmentsService = deps.assignmentsService;
    this.usersService = deps.usersService;
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  private get CertificateModel() {
    return getCertificateModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.CertificateModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  async listMyCertificates(auth: AuthContext): Promise<CertificateDto[]> {
    await this.ensureModelsReady();
    const records = await this.CertificateModel.find({
      userId: new Types.ObjectId(auth.userId),
    })
      .sort({ issuedAt: -1 })
      .lean<CertificateRecord[]>()
      .exec();

    return records.map(toCertificateDto);
  }

  async claimCertificate(
    auth: AuthContext,
    courseId: string,
    meta: RequestMetadata = {}
  ): Promise<CertificateDto> {
    await this.ensureModelsReady();

    const courseMeta =
      await this.coursesService.getCourseCertificateMeta(courseId);
    if (!courseMeta) {
      throw new NotFoundError('Course not found');
    }

    const enrollment =
      await this.enrollmentsService.getActiveEnrollmentForCourse(
        auth.userId,
        courseId
      );
    if (!enrollment) {
      throw new ForbiddenError(
        'Active course enrollment is required to claim a certificate',
        API_ERROR_CODES.NOT_ENROLLED
      );
    }

    const userObjectId = new Types.ObjectId(auth.userId);
    const courseObjectId = new Types.ObjectId(courseId);

    // Idempotent return if already issued (including revoked — never auto-reissue revoked certs)
    const existing = await this.CertificateModel.findOne({
      userId: userObjectId,
      courseId: courseObjectId,
    })
      .lean<CertificateRecord | null>()
      .exec();
    if (existing) {
      return toCertificateDto(existing);
    }

    const missingCriteria: Array<{ field: string; issue: string }> = [];

    if (enrollment.progressPct < 100) {
      missingCriteria.push({
        field: 'progressPct',
        issue: `Course lesson completion is ${enrollment.progressPct}%; 100% is required`,
      });
    }

    if (courseMeta.completionRules.requireAllQuizzesPass) {
      const passedQuizzes = await this.quizzesService.hasPassedAllCourseQuizzes(
        auth.userId,
        courseId
      );
      if (!passedQuizzes) {
        missingCriteria.push({
          field: 'quizzes',
          issue: 'All course quizzes must be passed before claiming a certificate',
        });
      }
    }

    if (courseMeta.completionRules.requireAllAssignmentsPass) {
      const passedAssignments =
        await this.assignmentsService.hasPassedAllCourseAssignments(
          auth.userId,
          courseId
        );
      if (!passedAssignments) {
        missingCriteria.push({
          field: 'assignments',
          issue:
            'All graded lab assignments must be passed before claiming a certificate',
        });
      }
    }

    if (missingCriteria.length > 0) {
      throw new UnprocessableEntityError(
        'Course completion criteria not met for certificate issuance',
        API_ERROR_CODES.CERTIFICATE_CRITERIA_NOT_MET,
        missingCriteria
      );
    }

    const [recipient, instructor] = await Promise.all([
      this.usersService.getUserContactSummary(auth.userId),
      this.usersService.getUserContactSummary(courseMeta.instructorId),
    ]);

    const issuedAt = new Date();
    try {
      const created = await this.CertificateModel.create({
        certificateCode: generateCertificateCode(issuedAt),
        userId: userObjectId,
        courseId: courseObjectId,
        enrollmentId: new Types.ObjectId(enrollment.id),
        recipientName: recipient?.fullName || 'Student',
        courseTitle: courseMeta.title,
        instructorName: instructor?.fullName || 'Instructor',
        issuedAt,
        status: 'valid',
        revokedAt: null,
        revokedBy: null,
        revocationReason: null,
      });

      const dto = toCertificateDto(created.toObject());
      await this.auditService.record({
        actorId: auth.userId,
        actorRoles: auth.roles,
        action: 'certificates.issued',
        resourceType: 'certificate',
        resourceId: dto.id,
        after: {
          certificateCode: dto.certificateCode,
          courseId,
          enrollmentId: enrollment.id,
        },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });
      return dto;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const concurrent = await this.CertificateModel.findOne({
          userId: userObjectId,
          courseId: courseObjectId,
        })
          .lean<CertificateRecord | null>()
          .exec();
        if (concurrent) {
          return toCertificateDto(concurrent);
        }
      }
      throw error;
    }
  }

  async verifyByCode(code: string): Promise<PublicCertificateVerificationDto> {
    await this.ensureModelsReady();
    const normalized = code.trim().toUpperCase();
    if (!normalized) {
      throw new NotFoundError('Certificate not found');
    }

    const record = await this.CertificateModel.findOne({
      certificateCode: normalized,
    })
      .lean<CertificateRecord | null>()
      .exec();
    if (!record) {
      throw new NotFoundError('Certificate not found');
    }
    return toPublicCertificateVerificationDto(record);
  }

  async adminRevokeCertificate(
    auth: AuthContext,
    certificateId: string,
    dto: RevokeCertificateRequestDto,
    meta: RequestMetadata = {}
  ): Promise<CertificateDto> {
    await this.ensureModelsReady();
    const record = await this.CertificateModel.findById(
      new Types.ObjectId(certificateId)
    ).exec();
    if (!record) {
      throw new NotFoundError('Certificate not found');
    }

    const previousStatus = record.status;
    record.status = 'revoked';
    record.revokedAt = new Date();
    record.revokedBy = new Types.ObjectId(auth.userId);
    record.revocationReason = dto.reason;
    await record.save();

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'certificates.revoked',
      resourceType: 'certificate',
      resourceId: certificateId,
      before: { status: previousStatus },
      after: {
        status: 'revoked',
        certificateCode: record.certificateCode,
        reason: dto.reason,
      },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return toCertificateDto(record.toObject());
  }

  /**
   * Revokes any currently valid certificates for a user's courses inside the
   * caller's refund transaction. Returns revoked certificate summaries so audit
   * logs can be recorded right after transaction commit.
   */
  async revokeCertificatesForOrder(
    auth: AuthContext,
    params: {
      userId: string;
      courseIds: readonly string[];
      orderId: string;
      reason: string;
    },
    session?: ClientSession
  ): Promise<Array<{ id: string; certificateCode: string }>> {
    await this.ensureModelsReady();
    if (params.courseIds.length === 0) return [];

    const courseObjectIds = Array.from(new Set(params.courseIds)).map(
      (id) => new Types.ObjectId(id)
    );
    const query = this.CertificateModel.find({
      userId: new Types.ObjectId(params.userId),
      courseId: { $in: courseObjectIds },
      status: 'valid',
    });
    if (session) query.session(session);
    const records = await query.exec();

    const now = new Date();
    const revoked: Array<{ id: string; certificateCode: string }> = [];
    for (const rec of records) {
      rec.status = 'revoked';
      rec.revokedAt = now;
      rec.revokedBy = new Types.ObjectId(auth.userId);
      rec.revocationReason = params.reason;
      await rec.save(session ? { session } : undefined);
      revoked.push({
        id: rec._id.toString(),
        certificateCode: rec.certificateCode,
      });
    }

    return revoked;
  }

  async recordRefundCertificateRevocationAudits(
    auth: AuthContext,
    revoked: ReadonlyArray<{ id: string; certificateCode: string }>,
    orderId: string,
    reason: string,
    meta: RequestMetadata = {}
  ): Promise<void> {
    for (const item of revoked) {
      await this.auditService.record({
        actorId: auth.userId,
        actorRoles: auth.roles,
        action: 'certificates.revoked_by_refund',
        resourceType: 'certificate',
        resourceId: item.id,
        before: { status: 'valid' },
        after: {
          status: 'revoked',
          certificateCode: item.certificateCode,
          orderId,
          reason,
        },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });
    }
  }

  async getCertificatesIssuedCount(fromDate?: Date, toDate?: Date): Promise<number> {
    await this.ensureModelsReady();
    const filter: Record<string, unknown> = { status: 'valid' };
    if (fromDate || toDate) {
      filter.issuedAt = {
        ...(fromDate ? { $gte: fromDate } : {}),
        ...(toDate ? { $lt: toDate } : {}),
      };
    }
    return this.CertificateModel.countDocuments(filter).exec();
  }

  async listCertificateReportRows(
    fromDate: Date,
    limit: number
  ): Promise<
    Array<{
      certificateCode: string;
      recipientName: string;
      courseTitle: string;
      instructorName: string;
      status: string;
      issuedAt: string;
    }>
  > {
    await this.ensureModelsReady();
    const records = await this.CertificateModel.find({
      issuedAt: { $gte: fromDate },
    })
      .sort({ issuedAt: -1 })
      .limit(limit)
      .lean<CertificateRecord[]>()
      .exec();

    return records.map((r) => ({
      certificateCode: r.certificateCode,
      recipientName: r.recipientName,
      courseTitle: r.courseTitle,
      instructorName: r.instructorName,
      status: r.status,
      issuedAt: r.issuedAt.toISOString(),
    }));
  }
}
