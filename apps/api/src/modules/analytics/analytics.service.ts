import mongoose, { type Connection } from 'mongoose';
import {
  CURRENCY_EGP,
  type AdminCommerceAnalyticsDto,
  type AdminLmsAnalyticsDto,
  type AdminOverviewAnalyticsDto,
  type AnalyticsRangeQueryDto,
  type InstructorOverviewAnalyticsDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import { ValidationError } from '../../errors/index.js';
import type { AssignmentsService } from '../assignments/assignment.service.js';
import type { CertificatesService } from '../certificates/certificate.service.js';
import type { CouponsService } from '../coupons/coupon.service.js';
import type { CoursesService } from '../courses/course.service.js';
import type { EnrollmentsService } from '../enrollments/enrollment.service.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import type { OrdersService } from '../orders/order.service.js';
import type { PaymentsService } from '../payments/payment.service.js';
import type { UsersService } from '../users/users.service.js';
import {
  getAnalyticsDailySnapshotModel,
  type AnalyticsDailySnapshotRecord,
} from './analytics-snapshot.model.js';

export interface AnalyticsServiceDeps {
  ordersService: OrdersService;
  usersService: UsersService;
  inventoryService: InventoryService;
  paymentsService: PaymentsService;
  coursesService: CoursesService;
  enrollmentsService: EnrollmentsService;
  certificatesService: CertificatesService;
  couponsService: CouponsService;
  assignmentsService: AssignmentsService;
  connection?: Connection;
}

export class AnalyticsService {
  private readonly ordersService: OrdersService;
  private readonly usersService: UsersService;
  private readonly inventoryService: InventoryService;
  private readonly paymentsService: PaymentsService;
  private readonly coursesService: CoursesService;
  private readonly enrollmentsService: EnrollmentsService;
  private readonly certificatesService: CertificatesService;
  private readonly couponsService: CouponsService;
  private readonly assignmentsService: AssignmentsService;
  private readonly connection: Connection;
  private initPromise: Promise<void> | null = null;

  constructor(deps: AnalyticsServiceDeps) {
    this.ordersService = deps.ordersService;
    this.usersService = deps.usersService;
    this.inventoryService = deps.inventoryService;
    this.paymentsService = deps.paymentsService;
    this.coursesService = deps.coursesService;
    this.enrollmentsService = deps.enrollmentsService;
    this.certificatesService = deps.certificatesService;
    this.couponsService = deps.couponsService;
    this.assignmentsService = deps.assignmentsService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  private get SnapshotModel() {
    return getAnalyticsDailySnapshotModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.SnapshotModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  async getAdminOverview(
    query: AnalyticsRangeQueryDto
  ): Promise<AdminOverviewAnalyticsDto> {
    const now = new Date();
    const fromDate = new Date(now.getTime() - query.days * 86_400_000);

    const [
      orders,
      pendingManualPaymentsCount,
      totalUsersCount,
      enrollments,
      certificatesIssuedCount,
      lowStockSkuCount,
      courseStats,
    ] = await Promise.all([
      this.ordersService.getOrderAnalyticsMetrics(fromDate, now),
      this.paymentsService.getPendingManualReviewCount(),
      this.usersService.getTotalUsersCount(),
      this.enrollmentsService.getEnrollmentMetrics(),
      this.certificatesService.getCertificatesIssuedCount(fromDate, now),
      this.inventoryService.getLowStockCount(),
      this.coursesService.getLmsCourseStats(),
    ]);

    return {
      currency: CURRENCY_EGP,
      periodDays: query.days,
      grossRevenuePiasters: orders.grossRevenuePiasters,
      courseRevenuePiasters: orders.courseRevenuePiasters,
      hardwareRevenuePiasters: orders.hardwareRevenuePiasters,
      refundsTotalPiasters: orders.refundsTotalPiasters,
      netRevenuePiasters:
        orders.grossRevenuePiasters - orders.refundsTotalPiasters,
      ordersCount: orders.ordersCount,
      paidOrdersCount: orders.paidOrdersCount,
      pendingOrdersCount: orders.pendingOrdersCount,
      pendingManualPaymentsCount,
      totalUsersCount,
      activeEnrollmentsCount: enrollments.activeEnrollments,
      certificatesIssuedCount,
      lowStockSkuCount,
      pendingCourseApprovalsCount: courseStats.pendingReviewCourses,
      dailySeries: orders.dailySeries,
    };
  }

  async getAdminCommerce(
    query: AnalyticsRangeQueryDto
  ): Promise<AdminCommerceAnalyticsDto> {
    const now = new Date();
    const fromDate = new Date(now.getTime() - query.days * 86_400_000);

    const [orders, couponAnalytics] = await Promise.all([
      this.ordersService.getOrderAnalyticsMetrics(fromDate, now),
      this.couponsService.getCouponAnalytics(fromDate),
    ]);

    const averageOrderValuePiasters =
      orders.paidOrdersCount > 0
        ? Math.round(orders.grossRevenuePiasters / orders.paidOrdersCount)
        : 0;

    const couponSummary = couponAnalytics.reduce(
      (acc, c) => ({
        totalRedemptions: acc.totalRedemptions + c.usedCount,
        totalDiscountGrantedPiasters:
          acc.totalDiscountGrantedPiasters + c.totalDiscountGranted,
      }),
      { totalRedemptions: 0, totalDiscountGrantedPiasters: 0 }
    );

    return {
      currency: CURRENCY_EGP,
      periodDays: query.days,
      grossRevenuePiasters: orders.grossRevenuePiasters,
      refundsTotalPiasters: orders.refundsTotalPiasters,
      averageOrderValuePiasters,
      estimatedMarginPiasters: orders.estimatedMarginPiasters,
      ordersByPaymentMethod: orders.ordersByPaymentMethod,
      topProducts: orders.topProducts,
      couponSummary,
    };
  }

  async getAdminLms(): Promise<AdminLmsAnalyticsDto> {
    const [courseStats, enrollments, certificatesIssued] = await Promise.all([
      this.coursesService.getLmsCourseStats(),
      this.enrollmentsService.getEnrollmentMetrics(),
      this.certificatesService.getCertificatesIssuedCount(),
    ]);

    const completionRatePct =
      enrollments.totalEnrollments > 0
        ? Math.round(
            (enrollments.completedEnrollments / enrollments.totalEnrollments) *
              10_000
          ) / 100
        : 0;

    return {
      totalPublishedCourses: courseStats.totalPublishedCourses,
      pendingReviewCourses: courseStats.pendingReviewCourses,
      totalEnrollments: enrollments.totalEnrollments,
      completedEnrollments: enrollments.completedEnrollments,
      completionRatePct,
      certificatesIssued,
      topCourses: courseStats.topCourses,
    };
  }

  /**
   * Instructor-scoped analytics — strictly academic/course metrics in V1
   * (instructor payouts & revenue shares are strictly out of scope per docs/README.md).
   */
  async getInstructorOverview(
    auth: AuthContext
  ): Promise<InstructorOverviewAnalyticsDto> {
    const courses = await this.coursesService.listInstructorCoursesAnalytics(
      auth.userId
    );
    const courseIds = courses.map((c) => c.courseId);

    const [enrollments, pendingSubmissionsCount] = await Promise.all([
      this.enrollmentsService.getEnrollmentMetrics(courseIds),
      this.assignmentsService.countPendingSubmissionsForCourses(courseIds),
    ]);

    const publishedCoursesCount = courses.filter(
      (c) => c.status === 'published'
    ).length;

    let weightedRatingSum = 0;
    let totalReviews = 0;
    for (const c of courses) {
      if (c.reviewCount > 0) {
        weightedRatingSum += c.averageRating * c.reviewCount;
        totalReviews += c.reviewCount;
      }
    }
    const averageRating =
      totalReviews > 0
        ? Math.round((weightedRatingSum / totalReviews) * 100) / 100
        : 0;

    return {
      coursesCount: courses.length,
      publishedCoursesCount,
      totalEnrollments: enrollments.totalEnrollments,
      completedEnrollments: enrollments.completedEnrollments,
      averageCompletionPct: enrollments.averageProgressPct,
      averageRating,
      pendingSubmissionsCount,
      courses,
    };
  }

  /**
   * Upserts the UTC daily snapshot document into `analytics_daily_snapshots`.
   * Designed to be invoked idempotently by a scheduled daily rollup job.
   */
  async runDailySnapshotRollup(
    dateUtcStr?: string
  ): Promise<AnalyticsDailySnapshotRecord> {
    await this.ensureModelsReady();

    const targetDate =
      dateUtcStr ??
      new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      throw new ValidationError(
        [{ field: 'date', issue: 'Date must be in YYYY-MM-DD format' }],
        'Invalid snapshot date format'
      );
    }

    const dayStart = new Date(`${targetDate}T00:00:00.000Z`);
    if (
      Number.isNaN(dayStart.getTime()) ||
      dayStart.toISOString().slice(0, 10) !== targetDate
    ) {
      throw new ValidationError(
        [{ field: 'date', issue: 'Invalid calendar date' }],
        'Invalid snapshot date'
      );
    }
    const dayEnd = new Date(dayStart.getTime() + 86_400_000);

    const [orders, newUsersCount, newEnrollmentsCount, certificatesIssuedCount] =
      await Promise.all([
        this.ordersService.getOrderAnalyticsMetrics(dayStart, dayEnd),
        this.usersService.countUsersCreatedBetween(dayStart, dayEnd),
        this.enrollmentsService.countEnrollmentsCreatedBetween(
          dayStart,
          dayEnd
        ),
        this.certificatesService.getCertificatesIssuedCount(dayStart, dayEnd),
      ]);

    const updated = await this.SnapshotModel.findOneAndUpdate(
      { date: targetDate },
      {
        $set: {
          date: targetDate,
          grossRevenuePiasters: orders.grossRevenuePiasters,
          courseRevenuePiasters: orders.courseRevenuePiasters,
          hardwareRevenuePiasters: orders.hardwareRevenuePiasters,
          refundsTotalPiasters: orders.refundsTotalPiasters,
          ordersCount: orders.ordersCount,
          paidOrdersCount: orders.paidOrdersCount,
          newUsersCount,
          newEnrollmentsCount,
          certificatesIssuedCount,
          generatedAt: new Date(),
        },
      },
      { upsert: true, returnDocument: 'after' }
    )
      .lean<AnalyticsDailySnapshotRecord>()
      .exec();

    return updated;
  }
}
