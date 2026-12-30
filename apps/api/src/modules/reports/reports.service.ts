import mongoose, { Types, type Connection } from 'mongoose';
import {
  PERMISSIONS,
  REPORT_TYPES,
  type CreateReportExportRequestDto,
  type Permission,
  type ReportExportDto,
  type ReportQueryDto,
  type ReportTableDto,
  type ReportType,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import { ForbiddenError, NotFoundError } from '../../errors/index.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type { CertificatesService } from '../certificates/certificate.service.js';
import type { CouponsService } from '../coupons/coupon.service.js';
import type { CoursesService } from '../courses/course.service.js';
import type { EnrollmentsService } from '../enrollments/enrollment.service.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import type { OrdersService } from '../orders/order.service.js';
import {
  getReportExportModel,
  type ReportExportRecord,
} from './report-export.model.js';
import { generateReportCsv, generateReportPdf } from './report-formatter.js';

const REPORT_REQUIRED_PERMISSIONS: Readonly<
  Record<ReportType, readonly Permission[]>
> = {
  sales: [PERMISSIONS.AUDIT_READ_ANY, PERMISSIONS.ORDERS_READ_ANY],
  coupons: [PERMISSIONS.AUDIT_READ_ANY, PERMISSIONS.ORDERS_READ_ANY],
  inventory: [PERMISSIONS.AUDIT_READ_ANY, PERMISSIONS.INVENTORY_READ_ANY],
  enrollments: [PERMISSIONS.AUDIT_READ_ANY, PERMISSIONS.ENROLLMENTS_READ_ANY],
  certificates: [PERMISSIONS.AUDIT_READ_ANY, PERMISSIONS.ENROLLMENTS_READ_ANY],
  instructors: [PERMISSIONS.AUDIT_READ_ANY, PERMISSIONS.COURSES_PUBLISH],
};

function canAccessReportType(
  auth: AuthContext,
  reportType: ReportType
): boolean {
  const allowed = REPORT_REQUIRED_PERMISSIONS[reportType];
  return allowed.some((perm) => auth.permissions.includes(perm));
}

function toReportExportDto(record: ReportExportRecord): ReportExportDto {
  return {
    id: record._id.toString(),
    reportType: record.reportType,
    format: record.format,
    status: record.status,
    fileName: record.fileName,
    rowCount: record.rowCount,
    requestedBy: record.requestedBy.toString(),
    createdAt: record.createdAt.toISOString(),
    expiresAt: record.expiresAt.toISOString(),
  };
}

export interface ReportsServiceDeps {
  ordersService: OrdersService;
  inventoryService: InventoryService;
  enrollmentsService: EnrollmentsService;
  certificatesService: CertificatesService;
  couponsService: CouponsService;
  coursesService: CoursesService;
  auditService: AuditService;
  connection?: Connection;
  exportTtlMs?: number;
}

export class ReportsService {
  private readonly ordersService: OrdersService;
  private readonly inventoryService: InventoryService;
  private readonly enrollmentsService: EnrollmentsService;
  private readonly certificatesService: CertificatesService;
  private readonly couponsService: CouponsService;
  private readonly coursesService: CoursesService;
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private readonly exportTtlMs: number;
  private initPromise: Promise<void> | null = null;

  constructor(deps: ReportsServiceDeps) {
    this.ordersService = deps.ordersService;
    this.inventoryService = deps.inventoryService;
    this.enrollmentsService = deps.enrollmentsService;
    this.certificatesService = deps.certificatesService;
    this.couponsService = deps.couponsService;
    this.coursesService = deps.coursesService;
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
    this.exportTtlMs = deps.exportTtlMs ?? 24 * 60 * 60 * 1_000;
  }

  private get ExportModel() {
    return getReportExportModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.ExportModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  private assertCanAccessReportType(
    auth: AuthContext,
    reportType: ReportType
  ): void {
    if (!canAccessReportType(auth, reportType)) {
      throw new ForbiddenError(
        `You do not have permission to access "${reportType}" reports`
      );
    }
  }

  async queryReport(
    auth: AuthContext,
    reportType: ReportType,
    query: ReportQueryDto
  ): Promise<ReportTableDto> {
    this.assertCanAccessReportType(auth, reportType);

    const now = new Date();
    const fromDate = new Date(now.getTime() - query.days * 86_400_000);
    const generatedAt = now.toISOString();

    switch (reportType) {
      case 'sales': {
        const rawRows = await this.ordersService.listSalesReportRows(
          fromDate,
          query.limit
        );
        const paidStatuses = new Set(['paid', 'partially_refunded', 'refunded']);
        let paidOrdersCount = 0;
        let paidVolumePiasters = 0;
        let refundedPiasters = 0;
        const rows = rawRows.map((r) => {
          if (paidStatuses.has(r.paymentStatus)) {
            paidOrdersCount += 1;
            paidVolumePiasters += r.grandTotalPiasters;
            refundedPiasters += r.refundedPiasters;
          }
          return {
            orderNumber: r.orderNumber,
            paymentMethod: r.paymentMethod,
            paymentStatus: r.paymentStatus,
            fulfillmentStatus: r.fulfillmentStatus,
            subtotalEgp: r.subtotalEgp,
            discountEgp: r.discountEgp,
            grandTotalEgp: r.grandTotalEgp,
            refundedEgp: r.refundedEgp,
            createdAt: r.createdAt,
          };
        });
        return {
          reportType: 'sales',
          generatedAt,
          columns: [
            { key: 'orderNumber', label: 'Order Number' },
            { key: 'paymentMethod', label: 'Payment Method' },
            { key: 'paymentStatus', label: 'Payment Status' },
            { key: 'fulfillmentStatus', label: 'Fulfillment Status' },
            { key: 'subtotalEgp', label: 'Subtotal (EGP)' },
            { key: 'discountEgp', label: 'Discount (EGP)' },
            { key: 'grandTotalEgp', label: 'Grand Total (EGP)' },
            { key: 'refundedEgp', label: 'Refunded (EGP)' },
            { key: 'createdAt', label: 'Created At' },
          ],
          rows,
          summary: {
            periodDays: query.days,
            ordersCount: rows.length,
            paidOrdersCount,
            paidVolumeEgp: (paidVolumePiasters / 100).toFixed(2),
            refundedEgp: (refundedPiasters / 100).toFixed(2),
          },
        };
      }

      case 'inventory': {
        const rows = await this.inventoryService.listInventoryReportRows(
          query.limit
        );
        const lowStockCount = rows.filter((r) => r.isLowStock).length;
        return {
          reportType: 'inventory',
          generatedAt,
          columns: [
            { key: 'sku', label: 'SKU' },
            { key: 'warehouseLocation', label: 'Warehouse' },
            { key: 'onHand', label: 'On Hand' },
            { key: 'reserved', label: 'Reserved' },
            { key: 'available', label: 'Available' },
            { key: 'lowStockThreshold', label: 'Low Stock Threshold' },
            { key: 'isLowStock', label: 'Low Stock' },
          ],
          rows,
          summary: {
            skuCount: rows.length,
            lowStockCount,
          },
        };
      }

      case 'enrollments': {
        const rows = await this.enrollmentsService.listEnrollmentReportRows(
          fromDate,
          query.limit
        );
        const avgProgress =
          rows.length > 0
            ? Math.round(
                (rows.reduce((sum, r) => sum + r.progressPct, 0) /
                  rows.length) *
                  100
              ) / 100
            : 0;
        return {
          reportType: 'enrollments',
          generatedAt,
          columns: [
            { key: 'enrollmentId', label: 'Enrollment ID' },
            { key: 'userId', label: 'Student ID' },
            { key: 'courseId', label: 'Course ID' },
            { key: 'source', label: 'Source' },
            { key: 'status', label: 'Status' },
            { key: 'progressPct', label: 'Progress (%)' },
            { key: 'enrolledAt', label: 'Enrolled At' },
          ],
          rows,
          summary: {
            periodDays: query.days,
            enrollmentsCount: rows.length,
            averageProgressPct: avgProgress,
          },
        };
      }

      case 'certificates': {
        const rows = await this.certificatesService.listCertificateReportRows(
          fromDate,
          query.limit
        );
        const validCount = rows.filter((r) => r.status === 'valid').length;
        return {
          reportType: 'certificates',
          generatedAt,
          columns: [
            { key: 'certificateCode', label: 'Certificate Code' },
            { key: 'recipientName', label: 'Recipient' },
            { key: 'courseTitle', label: 'Course' },
            { key: 'instructorName', label: 'Instructor' },
            { key: 'status', label: 'Status' },
            { key: 'issuedAt', label: 'Issued At' },
          ],
          rows,
          summary: {
            periodDays: query.days,
            totalCertificates: rows.length,
            validCertificates: validCount,
          },
        };
      }

      case 'coupons': {
        const analytics = (
          await this.couponsService.getCouponAnalytics(fromDate)
        ).slice(0, query.limit);
        const rows = analytics.map((c) => ({
          code: c.code,
          discountType: c.discountType,
          isActive: c.isActive,
          usedCount: c.usedCount,
          maxTotalUses: c.maxTotalUses,
          uniqueUsers: c.uniqueUsers,
          totalDiscountEgp: (c.totalDiscountGranted / 100).toFixed(2),
        }));
        const totalDiscountPiasters = analytics.reduce(
          (sum, c) => sum + c.totalDiscountGranted,
          0
        );
        return {
          reportType: 'coupons',
          generatedAt,
          columns: [
            { key: 'code', label: 'Code' },
            { key: 'discountType', label: 'Type' },
            { key: 'isActive', label: 'Active' },
            { key: 'usedCount', label: 'Redemptions' },
            { key: 'maxTotalUses', label: 'Max Uses' },
            { key: 'uniqueUsers', label: 'Unique Users' },
            { key: 'totalDiscountEgp', label: 'Discount Granted (EGP)' },
          ],
          rows,
          summary: {
            periodDays: query.days,
            couponsCount: rows.length,
            totalDiscountEgp: (totalDiscountPiasters / 100).toFixed(2),
          },
        };
      }

      case 'instructors': {
        const rows = await this.coursesService.listInstructorReportRows(
          query.limit
        );
        return {
          reportType: 'instructors',
          generatedAt,
          columns: [
            { key: 'instructorId', label: 'Instructor ID' },
            { key: 'coursesCount', label: 'Total Courses' },
            { key: 'publishedCoursesCount', label: 'Published Courses' },
            { key: 'totalEnrollments', label: 'Total Enrollments' },
            { key: 'averageRating', label: 'Average Rating' },
            { key: 'totalReviews', label: 'Total Reviews' },
          ],
          rows,
          summary: {
            instructorsCount: rows.length,
          },
        };
      }
    }
  }

  async createExport(
    auth: AuthContext,
    reportType: ReportType,
    dto: CreateReportExportRequestDto,
    meta: RequestMetadata = {}
  ): Promise<ReportExportDto> {
    await this.ensureModelsReady();

    const table = await this.queryReport(auth, reportType, {
      days: dto.days,
      limit: dto.limit,
    });

    const stamp = new Date()
      .toISOString()
      .replace(/[:.]/g, '-')
      .slice(0, 19);
    const fileName = `report-${reportType}-${stamp}.${dto.format}`;
    const mimeType =
      dto.format === 'csv' ? 'text/csv; charset=utf-8' : 'application/pdf';
    const buffer =
      dto.format === 'csv'
        ? generateReportCsv(table)
        : generateReportPdf(table);

    const expiresAt = new Date(Date.now() + this.exportTtlMs);
    const created = await this.ExportModel.create({
      reportType,
      format: dto.format,
      status: 'completed',
      fileName,
      mimeType,
      contentBase64: buffer.toString('base64'),
      rowCount: table.rows.length,
      requestedBy: new Types.ObjectId(auth.userId),
      expiresAt,
    });

    const result = toReportExportDto(created.toObject());

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'reports.export_created',
      resourceType: 'report_export',
      resourceId: result.id,
      after: {
        reportType: result.reportType,
        format: result.format,
        rowCount: result.rowCount,
        fileName: result.fileName,
      },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return result;
  }

  async listExports(auth: AuthContext, limit = 30): Promise<ReportExportDto[]> {
    await this.ensureModelsReady();

    const allowedTypes = REPORT_TYPES.filter((type) =>
      canAccessReportType(auth, type)
    );
    if (allowedTypes.length === 0) {
      throw new ForbiddenError('Insufficient permissions to view report exports');
    }

    const records = await this.ExportModel.find({
      reportType: { $in: allowedTypes },
      expiresAt: { $gt: new Date() },
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('-contentBase64')
      .lean<ReportExportRecord[]>()
      .exec();

    return records.map(toReportExportDto);
  }

  async downloadExport(
    auth: AuthContext,
    exportId: string
  ): Promise<{ fileName: string; mimeType: string; buffer: Buffer }> {
    await this.ensureModelsReady();

    if (!Types.ObjectId.isValid(exportId)) {
      throw new NotFoundError('Report export not found or has expired');
    }

    const record = await this.ExportModel.findById(new Types.ObjectId(exportId))
      .lean<ReportExportRecord | null>()
      .exec();

    if (
      !record ||
      record.status !== 'completed' ||
      record.expiresAt.getTime() <= Date.now()
    ) {
      throw new NotFoundError('Report export not found or has expired');
    }

    this.assertCanAccessReportType(auth, record.reportType);

    const safeFileName = record.fileName.replace(/[^A-Za-z0-9._-]/g, '');
    return {
      fileName: safeFileName || `report-${record.reportType}.${record.format}`,
      mimeType: record.mimeType,
      buffer: Buffer.from(record.contentBase64, 'base64'),
    };
  }
}
