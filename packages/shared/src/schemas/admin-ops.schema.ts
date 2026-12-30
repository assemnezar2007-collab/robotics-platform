import { z } from 'zod';
import { PREFERRED_LANGUAGES } from '../constants/roles.js';
import { CURRENCY_EGP, piastersSchema } from '../utils/money.js';
import { PAYMENT_METHODS, paymentMethodSchema } from './commerce.schema.js';

// --- Platform Settings Schemas (Non-Secret Configuration Only) ---

export const SETTINGS_GROUPS = [
  'general',
  'commerce',
  'lms',
  'payments',
  'notifications',
] as const;
export type SettingsGroup = (typeof SETTINGS_GROUPS)[number];
export const settingsGroupSchema = z.enum(SETTINGS_GROUPS);

export const PAYMENT_ONBOARDING_STATUSES = [
  'not_configured',
  'pending_kyc',
  'sandbox',
  'live',
] as const;
export type PaymentOnboardingStatus =
  (typeof PAYMENT_ONBOARDING_STATUSES)[number];
export const paymentOnboardingStatusSchema = z.enum(
  PAYMENT_ONBOARDING_STATUSES
);

export const generalSettingsSchema = z
  .object({
    siteName: z.string().trim().min(2).max(120),
    siteNameAr: z.string().trim().min(2).max(120),
    supportEmail: z.string().trim().email().max(160),
    defaultLanguage: z.enum(PREFERRED_LANGUAGES),
    maintenanceMode: z.boolean(),
  })
  .strict();
export type GeneralSettingsDto = z.infer<typeof generalSettingsSchema>;

export const commerceSettingsSchema = z
  .object({
    currency: z.literal(CURRENCY_EGP),
    taxRatePct: z.number().min(0).max(30),
    defaultShippingFeePiasters: piastersSchema,
    freeShippingThresholdPiasters: piastersSchema,
    codMaxOrderPiasters: piastersSchema,
    maxPendingPhysicalOrdersPerUser: z.number().int().min(1).max(20),
  })
  .strict();
export type CommerceSettingsDto = z.infer<typeof commerceSettingsSchema>;

export const lmsSettingsSchema = z
  .object({
    defaultMinVideoWatchPct: z.number().int().min(50).max(100),
    allowFreeSelfEnrollment: z.boolean(),
    requireAdminCourseApproval: z.boolean(),
  })
  .strict();
export type LmsSettingsDto = z.infer<typeof lmsSettingsSchema>;

export const paymentMethodSettingSchema = z
  .object({
    isEnabled: z.boolean(),
    onboardingStatus: paymentOnboardingStatusSchema,
    displayLabel: z.string().trim().min(2).max(120),
    displayLabelAr: z.string().trim().min(2).max(120),
    sortOrder: z.number().int().min(0).max(100),
    reservationTtlMinutes: z.number().int().min(5).max(10_080),
  })
  .strict();
export type PaymentMethodSettingDto = z.infer<
  typeof paymentMethodSettingSchema
>;

export const paymentsSettingsInputSchema = z
  .object({
    methods: z.partialRecord(paymentMethodSchema, paymentMethodSettingSchema),
    manualInstapayAccountLabel: z.string().trim().max(160),
    manualInstapayInstructions: z.string().trim().max(1000),
    manualInstapayInstructionsAr: z.string().trim().max(1000),
  })
  .strict();
export type PaymentsSettingsInputDto = z.infer<
  typeof paymentsSettingsInputSchema
>;

export const paymentsSettingsSchema = z
  .object({
    methods: z.record(paymentMethodSchema, paymentMethodSettingSchema),
    manualInstapayAccountLabel: z.string().trim().max(160),
    manualInstapayInstructions: z.string().trim().max(1000),
    manualInstapayInstructionsAr: z.string().trim().max(1000),
  })
  .strict();
export type PaymentsSettingsDto = z.infer<typeof paymentsSettingsSchema>;

export const notificationsSettingsSchema = z
  .object({
    sendOrderConfirmationEmail: z.boolean(),
    sendShippingNotificationEmail: z.boolean(),
    sendCertificateIssuedEmail: z.boolean(),
  })
  .strict();
export type NotificationsSettingsDto = z.infer<
  typeof notificationsSettingsSchema
>;

export const allSettingsDtoSchema = z
  .object({
    general: generalSettingsSchema,
    commerce: commerceSettingsSchema,
    lms: lmsSettingsSchema,
    payments: paymentsSettingsSchema,
    notifications: notificationsSettingsSchema,
    updatedAt: z.string().datetime(),
  })
  .strict();
export type AllSettingsDto = z.infer<typeof allSettingsDtoSchema>;

export const publicSettingsDtoSchema = z
  .object({
    siteName: z.string().min(1),
    siteNameAr: z.string().min(1),
    supportEmail: z.string().email(),
    defaultLanguage: z.enum(PREFERRED_LANGUAGES),
    maintenanceMode: z.boolean(),
    currency: z.literal(CURRENCY_EGP),
    defaultShippingFeePiasters: piastersSchema,
    freeShippingThresholdPiasters: piastersSchema,
    enabledPaymentMethods: z.array(
      z
        .object({
          method: z.enum(PAYMENT_METHODS),
          displayLabel: z.string().min(1),
          displayLabelAr: z.string().min(1),
          sortOrder: z.number().int(),
        })
        .strict()
    ),
  })
  .strict();
export type PublicSettingsDto = z.infer<typeof publicSettingsDtoSchema>;

// --- Analytics Schemas ---

export const analyticsRangeQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});
export type AnalyticsRangeQueryDto = z.infer<typeof analyticsRangeQuerySchema>;

export const analyticsDailyPointSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    grossRevenue: piastersSchema,
    courseRevenue: piastersSchema,
    hardwareRevenue: piastersSchema,
    ordersCount: z.number().int().min(0),
  })
  .strict();

export const adminOverviewAnalyticsDtoSchema = z
  .object({
    currency: z.literal(CURRENCY_EGP),
    periodDays: z.number().int().min(1),
    grossRevenuePiasters: piastersSchema,
    courseRevenuePiasters: piastersSchema,
    hardwareRevenuePiasters: piastersSchema,
    refundsTotalPiasters: piastersSchema,
    netRevenuePiasters: z.number().int(),
    ordersCount: z.number().int().min(0),
    paidOrdersCount: z.number().int().min(0),
    pendingOrdersCount: z.number().int().min(0),
    pendingManualPaymentsCount: z.number().int().min(0),
    totalUsersCount: z.number().int().min(0),
    activeEnrollmentsCount: z.number().int().min(0),
    certificatesIssuedCount: z.number().int().min(0),
    lowStockSkuCount: z.number().int().min(0),
    pendingCourseApprovalsCount: z.number().int().min(0),
    dailySeries: z.array(analyticsDailyPointSchema),
  })
  .strict();
export type AdminOverviewAnalyticsDto = z.infer<
  typeof adminOverviewAnalyticsDtoSchema
>;

export const adminCommerceAnalyticsDtoSchema = z
  .object({
    currency: z.literal(CURRENCY_EGP),
    periodDays: z.number().int().min(1),
    grossRevenuePiasters: piastersSchema,
    refundsTotalPiasters: piastersSchema,
    averageOrderValuePiasters: piastersSchema,
    estimatedMarginPiasters: z.number().int(),
    ordersByPaymentMethod: z.array(
      z
        .object({
          paymentMethod: paymentMethodSchema,
          ordersCount: z.number().int().min(0),
          revenuePiasters: piastersSchema,
        })
        .strict()
    ),
    topProducts: z.array(
      z
        .object({
          productId: z.string().min(1),
          title: z.string().min(1),
          unitsSold: z.number().int().min(0),
          revenuePiasters: piastersSchema,
        })
        .strict()
    ),
    couponSummary: z
      .object({
        totalRedemptions: z.number().int().min(0),
        totalDiscountGrantedPiasters: piastersSchema,
      })
      .strict(),
  })
  .strict();
export type AdminCommerceAnalyticsDto = z.infer<
  typeof adminCommerceAnalyticsDtoSchema
>;

export const adminLmsAnalyticsDtoSchema = z
  .object({
    totalPublishedCourses: z.number().int().min(0),
    pendingReviewCourses: z.number().int().min(0),
    totalEnrollments: z.number().int().min(0),
    completedEnrollments: z.number().int().min(0),
    completionRatePct: z.number().min(0).max(100),
    certificatesIssued: z.number().int().min(0),
    topCourses: z.array(
      z
        .object({
          courseId: z.string().min(1),
          title: z.string().min(1),
          titleAr: z.string().nullable(),
          enrollmentsCount: z.number().int().min(0),
          averageRating: z.number().min(0).max(5),
          reviewCount: z.number().int().min(0),
        })
        .strict()
    ),
  })
  .strict();
export type AdminLmsAnalyticsDto = z.infer<typeof adminLmsAnalyticsDtoSchema>;

/**
 * Instructor-scoped analytics — strictly academic/course metrics in V1
 * (instructor payouts & revenue shares are out of scope per docs/README.md).
 */
export const instructorOverviewAnalyticsDtoSchema = z
  .object({
    coursesCount: z.number().int().min(0),
    publishedCoursesCount: z.number().int().min(0),
    totalEnrollments: z.number().int().min(0),
    completedEnrollments: z.number().int().min(0),
    averageCompletionPct: z.number().min(0).max(100),
    averageRating: z.number().min(0).max(5),
    pendingSubmissionsCount: z.number().int().min(0),
    courses: z.array(
      z
        .object({
          courseId: z.string().min(1),
          slug: z.string().min(1),
          title: z.string().min(1),
          titleAr: z.string().nullable(),
          status: z.string().min(1),
          enrollmentsCount: z.number().int().min(0),
          averageRating: z.number().min(0).max(5),
          reviewCount: z.number().int().min(0),
        })
        .strict()
    ),
  })
  .strict();
export type InstructorOverviewAnalyticsDto = z.infer<
  typeof instructorOverviewAnalyticsDtoSchema
>;

// --- Reports & Async Exports Schemas ---

export const REPORT_TYPES = [
  'sales',
  'inventory',
  'enrollments',
  'certificates',
  'coupons',
  'instructors',
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export const reportTypeSchema = z.enum(REPORT_TYPES);

export const REPORT_EXPORT_FORMATS = ['csv', 'pdf'] as const;
export type ReportExportFormat = (typeof REPORT_EXPORT_FORMATS)[number];
export const reportExportFormatSchema = z.enum(REPORT_EXPORT_FORMATS);

export const REPORT_EXPORT_STATUSES = [
  'pending',
  'completed',
  'failed',
] as const;
export type ReportExportStatus = (typeof REPORT_EXPORT_STATUSES)[number];
export const reportExportStatusSchema = z.enum(REPORT_EXPORT_STATUSES);

export const reportQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
export type ReportQueryDto = z.infer<typeof reportQuerySchema>;

export const createReportExportRequestSchema = z
  .object({
    format: reportExportFormatSchema,
    days: z.number().int().min(1).max(365).default(30),
    limit: z.number().int().min(1).max(500).default(200),
  })
  .strict();
export type CreateReportExportRequestDto = z.infer<
  typeof createReportExportRequestSchema
>;

export const reportTableDtoSchema = z
  .object({
    reportType: reportTypeSchema,
    generatedAt: z.string().datetime(),
    columns: z.array(
      z
        .object({
          key: z.string().min(1),
          label: z.string().min(1),
        })
        .strict()
    ),
    rows: z.array(
      z.record(
        z.string(),
        z.union([z.string(), z.number(), z.boolean(), z.null()])
      )
    ),
    summary: z.record(z.string(), z.union([z.string(), z.number()])),
  })
  .strict();
export type ReportTableDto = z.infer<typeof reportTableDtoSchema>;

export const reportExportDtoSchema = z
  .object({
    id: z.string().min(1),
    reportType: reportTypeSchema,
    format: reportExportFormatSchema,
    status: reportExportStatusSchema,
    fileName: z.string().min(1),
    rowCount: z.number().int().min(0),
    requestedBy: z.string().min(1),
    createdAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
  })
  .strict();
export type ReportExportDto = z.infer<typeof reportExportDtoSchema>;
