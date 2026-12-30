import { z } from 'zod';
import { CURRENCY_EGP, piastersSchema } from '../utils/money.js';
import { slugSchema } from '../utils/slug.js';
import { preferredLanguageSchema } from './auth.schema.js';
import { objectIdParamSchema } from './user.schema.js';

export const COURSE_DOMAINS = [
  'electronics',
  'embedded',
  'iot',
  'robotics',
  'pcb',
] as const;
export type CourseDomain = (typeof COURSE_DOMAINS)[number];
export const courseDomainSchema = z.enum(COURSE_DOMAINS);

export const COURSE_LEVELS = [
  'beginner',
  'intermediate',
  'advanced',
] as const;
export type CourseLevel = (typeof COURSE_LEVELS)[number];
export const courseLevelSchema = z.enum(COURSE_LEVELS);

export const COURSE_PRICING_TYPES = ['free', 'paid'] as const;
export type CoursePricingType = (typeof COURSE_PRICING_TYPES)[number];
export const coursePricingTypeSchema = z.enum(COURSE_PRICING_TYPES);

export const COURSE_STATUSES = [
  'draft',
  'pending_review',
  'published',
  'archived',
] as const;
export type CourseStatus = (typeof COURSE_STATUSES)[number];
export const courseStatusSchema = z.enum(COURSE_STATUSES);

export const LESSON_TYPES = [
  'video',
  'article',
  'quiz',
  'assignment',
  'resource_pack',
] as const;
export type LessonType = (typeof LESSON_TYPES)[number];
export const lessonTypeSchema = z.enum(LESSON_TYPES);

export const LESSON_RESOURCE_KINDS = [
  'datasheet',
  'schematic',
  'bom',
  'firmware',
  'repo',
  'other',
] as const;
export type LessonResourceKind = (typeof LESSON_RESOURCE_KINDS)[number];
export const lessonResourceKindSchema = z.enum(LESSON_RESOURCE_KINDS);

export const VIDEO_PROVIDERS = [
  'local',
  'bunny',
  'cloudflare',
  'mux',
  's3',
] as const;
export type VideoProvider = (typeof VIDEO_PROVIDERS)[number];
export const videoProviderSchema = z.enum(VIDEO_PROVIDERS);

export const VIDEO_ASSET_STATUSES = [
  'uploading',
  'processing',
  'ready',
  'failed',
] as const;
export type VideoAssetStatus = (typeof VIDEO_ASSET_STATUSES)[number];
export const videoAssetStatusSchema = z.enum(VIDEO_ASSET_STATUSES);

export const ENROLLMENT_SOURCES = [
  'free',
  'purchase',
  'bundle',
  'admin_grant',
] as const;
export type EnrollmentSource = (typeof ENROLLMENT_SOURCES)[number];
export const enrollmentSourceSchema = z.enum(ENROLLMENT_SOURCES);

export const ENROLLMENT_STATUSES = [
  'active',
  'completed',
  'suspended',
  'refunded',
] as const;
export type EnrollmentStatus = (typeof ENROLLMENT_STATUSES)[number];
export const enrollmentStatusSchema = z.enum(ENROLLMENT_STATUSES);

export const LESSON_PROGRESS_STATUSES = [
  'not_started',
  'in_progress',
  'completed',
] as const;
export type LessonProgressStatus = (typeof LESSON_PROGRESS_STATUSES)[number];
export const lessonProgressStatusSchema = z.enum(LESSON_PROGRESS_STATUSES);

const safeUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (url) =>
      url.startsWith('https://') ||
      url.startsWith('http://') ||
      (url.startsWith('/') && !url.startsWith('//')),
    'URL must use http(s) or a safe relative path'
  );

export const courseHardwareRequirementSchema = z
  .object({
    productId: objectIdParamSchema,
    variantId: objectIdParamSchema.nullable().optional(),
    quantity: z.number().int().min(1).max(100).default(1),
    isRequired: z.boolean().default(true),
    note: z.string().trim().max(240).optional(),
  })
  .strict();

export type CourseHardwareRequirementDto = z.infer<
  typeof courseHardwareRequirementSchema
>;

export const courseCompletionRulesSchema = z
  .object({
    minVideoWatchPct: z.number().int().min(10).max(100).default(85),
    requireAllQuizzesPass: z.boolean().default(true),
    requireAllAssignmentsPass: z.boolean().default(true),
  })
  .strict();

export const updateCourseCompletionRulesSchema = z
  .object({
    minVideoWatchPct: z.number().int().min(10).max(100).optional(),
    requireAllQuizzesPass: z.boolean().optional(),
    requireAllAssignmentsPass: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one completion rule field must be provided',
  });

export type CourseCompletionRulesDto = z.infer<
  typeof courseCompletionRulesSchema
>;

export const lessonResourceSchema = z
  .object({
    title: z.string().trim().min(1).max(180),
    kind: lessonResourceKindSchema.default('other'),
    url: safeUrlSchema,
    fileSizeBytes: z.number().int().min(0).max(500 * 1024 * 1024).optional(),
  })
  .strict();

export type LessonResourceDto = z.infer<typeof lessonResourceSchema>;

// --- Course Request Schemas ---

export const createCourseRequestSchema = z
  .object({
    title: z.string().trim().min(3, 'Course title is required').max(180),
    titleAr: z.string().trim().min(3).max(180).optional(),
    slug: slugSchema,
    subtitle: z.string().trim().min(3).max(300),
    subtitleAr: z.string().trim().max(300).optional(),
    description: z.string().trim().min(10).max(15_000),
    descriptionAr: z.string().trim().max(15_000).optional(),
    categoryId: objectIdParamSchema,
    domain: courseDomainSchema,
    level: courseLevelSchema.default('beginner'),
    language: preferredLanguageSchema.default('ar'),
    thumbnailUrl: safeUrlSchema.nullable().optional(),
    promoVideoAssetId: objectIdParamSchema.nullable().optional(),
    pricingType: coursePricingTypeSchema.default('free'),
    price: piastersSchema.default(0),
    salePrice: piastersSchema.nullable().optional(),
    prerequisites: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
    learningOutcomes: z.array(z.string().trim().min(1).max(200)).max(30).default([]),
    hardwareRequirements: z
      .array(courseHardwareRequirementSchema)
      .max(25)
      .default([]),
    completionRules: courseCompletionRulesSchema.optional(),
    tags: z.array(z.string().trim().min(1).max(50)).max(30).default([]),
  })
  .strict()
  .refine(
    (d) => (d.pricingType === 'free' ? d.price === 0 : d.price > 0),
    {
      path: ['price'],
      message: 'Free courses must have price 0; paid courses must have price > 0',
    }
  )
  .refine(
    (d) =>
      d.salePrice === undefined ||
      d.salePrice === null ||
      (d.pricingType === 'paid' && d.salePrice > 0 && d.salePrice < d.price),
    {
      path: ['salePrice'],
      message:
        'Sale price must be greater than 0 and less than base price on paid courses',
    }
  );

export type CreateCourseRequestDto = z.infer<typeof createCourseRequestSchema>;

// Explicit update schema (no `.default(...)` calls to prevent Zod v4 clobbering)
export const updateCourseRequestSchema = z
  .object({
    title: z.string().trim().min(3).max(180).optional(),
    titleAr: z.string().trim().min(3).max(180).nullable().optional(),
    slug: slugSchema.optional(),
    subtitle: z.string().trim().min(3).max(300).optional(),
    subtitleAr: z.string().trim().max(300).nullable().optional(),
    description: z.string().trim().min(10).max(15_000).optional(),
    descriptionAr: z.string().trim().max(15_000).nullable().optional(),
    categoryId: objectIdParamSchema.optional(),
    domain: courseDomainSchema.optional(),
    level: courseLevelSchema.optional(),
    language: preferredLanguageSchema.optional(),
    thumbnailUrl: safeUrlSchema.nullable().optional(),
    promoVideoAssetId: objectIdParamSchema.nullable().optional(),
    pricingType: coursePricingTypeSchema.optional(),
    price: piastersSchema.optional(),
    salePrice: piastersSchema.nullable().optional(),
    prerequisites: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
    learningOutcomes: z.array(z.string().trim().min(1).max(200)).max(30).optional(),
    hardwareRequirements: z
      .array(courseHardwareRequirementSchema)
      .max(25)
      .optional(),
    completionRules: updateCourseCompletionRulesSchema.optional(),
    tags: z.array(z.string().trim().min(1).max(50)).max(30).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one course field must be provided',
  });

export type UpdateCourseRequestDto = z.infer<typeof updateCourseRequestSchema>;

export const adminUpdateCourseStatusSchema = z
  .object({
    status: z.enum(['draft', 'published', 'archived']),
    note: z.string().trim().max(300).optional(),
  })
  .strict();

export type AdminUpdateCourseStatusDto = z.infer<
  typeof adminUpdateCourseStatusSchema
>;

const COURSE_SORT_OPTIONS = [
  'createdAt',
  '-createdAt',
  'price',
  '-price',
  '-enrollments',
  '-rating',
] as const;

export const listCoursesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    q: z.string().trim().min(1).max(120).optional(),
    categoryId: objectIdParamSchema.optional(),
    categorySlug: slugSchema.optional(),
    domain: courseDomainSchema.optional(),
    level: courseLevelSchema.optional(),
    language: preferredLanguageSchema.optional(),
    pricingType: coursePricingTypeSchema.optional(),
    minPrice: z.coerce.number().int().min(0).optional(),
    maxPrice: z.coerce.number().int().min(0).optional(),
    status: courseStatusSchema.optional(),
    tag: z.string().trim().min(1).max(50).optional(),
    sort: z.enum(COURSE_SORT_OPTIONS).default('-createdAt'),
  })
  .refine(
    (d) =>
      d.minPrice === undefined ||
      d.maxPrice === undefined ||
      d.minPrice <= d.maxPrice,
    {
      path: ['maxPrice'],
      message: 'maxPrice must be greater than or equal to minPrice',
    }
  );

export type ListCoursesQueryDto = z.infer<typeof listCoursesQuerySchema>;

// --- Section & Lesson Schemas ---

export const createSectionRequestSchema = z
  .object({
    title: z.string().trim().min(2, 'Section title is required').max(180),
    titleAr: z.string().trim().min(2).max(180).optional(),
    description: z.string().trim().max(500).optional(),
    isPublished: z.boolean().default(true),
  })
  .strict();

export type CreateSectionRequestDto = z.infer<typeof createSectionRequestSchema>;

export const updateSectionRequestSchema = z
  .object({
    title: z.string().trim().min(2).max(180).optional(),
    titleAr: z.string().trim().min(2).max(180).nullable().optional(),
    description: z.string().trim().max(500).nullable().optional(),
    isPublished: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one section field must be provided',
  });

export type UpdateSectionRequestDto = z.infer<typeof updateSectionRequestSchema>;

export const reorderSectionsRequestSchema = z
  .object({
    sectionIds: z.array(objectIdParamSchema).min(1).max(200),
  })
  .strict();

export type ReorderSectionsRequestDto = z.infer<
  typeof reorderSectionsRequestSchema
>;

export const createLessonRequestSchema = z
  .object({
    title: z.string().trim().min(2, 'Lesson title is required').max(180),
    titleAr: z.string().trim().min(2).max(180).optional(),
    slug: slugSchema,
    type: lessonTypeSchema.default('video'),
    isFreePreview: z.boolean().default(false),
    isRequiredForCertificate: z.boolean().default(true),
    videoAssetId: objectIdParamSchema.nullable().optional(),
    articleContent: z.string().trim().max(50_000).optional(),
    resources: z.array(lessonResourceSchema).max(20).default([]),
    durationSec: z.number().int().min(0).max(86_400).default(0),
  })
  .strict();

export type CreateLessonRequestDto = z.infer<typeof createLessonRequestSchema>;

export const updateLessonRequestSchema = z
  .object({
    title: z.string().trim().min(2).max(180).optional(),
    titleAr: z.string().trim().min(2).max(180).nullable().optional(),
    slug: slugSchema.optional(),
    type: lessonTypeSchema.optional(),
    isFreePreview: z.boolean().optional(),
    isRequiredForCertificate: z.boolean().optional(),
    videoAssetId: objectIdParamSchema.nullable().optional(),
    articleContent: z.string().trim().max(50_000).nullable().optional(),
    resources: z.array(lessonResourceSchema).max(20).optional(),
    durationSec: z.number().int().min(0).max(86_400).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one lesson field must be provided',
  });

export type UpdateLessonRequestDto = z.infer<typeof updateLessonRequestSchema>;

export const reorderLessonsRequestSchema = z
  .object({
    lessonIds: z.array(objectIdParamSchema).min(1).max(300),
  })
  .strict();

export type ReorderLessonsRequestDto = z.infer<
  typeof reorderLessonsRequestSchema
>;

// --- Video Hosting Schemas ---

export const createVideoUploadIntentSchema = z
  .object({
    courseId: objectIdParamSchema.nullable().optional(),
    fileName: z.string().trim().min(1).max(200),
    mimeType: z.enum(['video/mp4', 'video/webm', 'video/quicktime']),
    sizeBytes: z.number().int().min(1).max(2 * 1024 * 1024 * 1024),
    durationSec: z.number().int().min(0).max(86_400).optional(),
  })
  .strict();

export type CreateVideoUploadIntentDto = z.infer<
  typeof createVideoUploadIntentSchema
>;

// --- Enrollment & Progress Schemas ---

export const adminGrantEnrollmentSchema = z
  .object({
    userId: objectIdParamSchema,
    courseId: objectIdParamSchema,
    reason: z.string().trim().min(2).max(300).optional(),
  })
  .strict();

export type AdminGrantEnrollmentDto = z.infer<
  typeof adminGrantEnrollmentSchema
>;

export const adminUpdateEnrollmentStatusSchema = z
  .object({
    status: z.enum(['active', 'suspended', 'refunded']),
    reason: z.string().trim().min(2).max(300).optional(),
  })
  .strict();

export type AdminUpdateEnrollmentStatusDto = z.infer<
  typeof adminUpdateEnrollmentStatusSchema
>;

export const updateLessonProgressSchema = z
  .object({
    lastPositionSec: z.number().int().min(0).max(86_400),
    watchedPct: z.number().min(0).max(100),
    markCompleted: z.boolean().optional(),
  })
  .strict();

export type UpdateLessonProgressDto = z.infer<typeof updateLessonProgressSchema>;

// --- Response DTO Schemas ---

export const courseStatsSchema = z
  .object({
    totalLessons: z.number().int().min(0),
    totalDurationSec: z.number().int().min(0),
    enrollmentCount: z.number().int().min(0),
    averageRating: z.number().min(0).max(5),
    reviewCount: z.number().int().min(0),
  })
  .strict();

export const lessonSummaryDtoSchema = z
  .object({
    id: z.string().min(1),
    courseId: z.string().min(1),
    sectionId: z.string().min(1),
    title: z.string().min(1),
    titleAr: z.string().nullable(),
    slug: z.string().min(1),
    type: lessonTypeSchema,
    sortOrder: z.number().int().min(0),
    isFreePreview: z.boolean(),
    isRequiredForCertificate: z.boolean(),
    durationSec: z.number().int().min(0),
    hasVideo: z.boolean(),
    resourceCount: z.number().int().min(0),
  })
  .strict();

export type LessonSummaryDto = z.infer<typeof lessonSummaryDtoSchema>;

export const lessonDetailDtoSchema = lessonSummaryDtoSchema
  .extend({
    videoAssetId: z.string().nullable(),
    articleContent: z.string().nullable(),
    resources: z.array(lessonResourceSchema),
  })
  .strict();

export type LessonDetailDto = z.infer<typeof lessonDetailDtoSchema>;

export const sectionWithLessonsDtoSchema = z
  .object({
    id: z.string().min(1),
    courseId: z.string().min(1),
    title: z.string().min(1),
    titleAr: z.string().nullable(),
    description: z.string().nullable(),
    sortOrder: z.number().int().min(0),
    isPublished: z.boolean(),
    lessons: z.array(lessonSummaryDtoSchema),
  })
  .strict();

export type SectionWithLessonsDto = z.infer<typeof sectionWithLessonsDtoSchema>;

export const courseDtoSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    titleAr: z.string().nullable(),
    slug: z.string().min(1),
    subtitle: z.string(),
    subtitleAr: z.string().nullable(),
    description: z.string(),
    descriptionAr: z.string().nullable(),
    instructorId: z.string().min(1),
    categoryId: z.string().min(1),
    domain: courseDomainSchema,
    level: courseLevelSchema,
    language: preferredLanguageSchema,
    thumbnailUrl: z.string().nullable(),
    promoVideoAssetId: z.string().nullable(),
    pricingType: coursePricingTypeSchema,
    price: piastersSchema,
    salePrice: piastersSchema.nullable(),
    currency: z.literal(CURRENCY_EGP),
    status: courseStatusSchema,
    prerequisites: z.array(z.string()),
    learningOutcomes: z.array(z.string()),
    hardwareRequirements: z.array(courseHardwareRequirementSchema),
    completionRules: courseCompletionRulesSchema,
    stats: courseStatsSchema,
    tags: z.array(z.string()),
    publishedAt: z.string().datetime().nullable(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    sections: z.array(sectionWithLessonsDtoSchema).optional(),
  })
  .strict();

export type CourseDto = z.infer<typeof courseDtoSchema>;

export const videoAssetDtoSchema = z
  .object({
    id: z.string().min(1),
    ownerId: z.string().min(1),
    courseId: z.string().nullable(),
    provider: videoProviderSchema,
    providerAssetId: z.string().min(1),
    status: videoAssetStatusSchema,
    durationSec: z.number().int().min(0),
    thumbnailUrl: z.string().nullable(),
    errorMessage: z.string().nullable(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type VideoAssetDto = z.infer<typeof videoAssetDtoSchema>;

export const videoUploadIntentResponseSchema = z
  .object({
    asset: videoAssetDtoSchema,
    uploadUrl: z.string().min(1),
    method: z.literal('PUT'),
    headers: z.record(z.string(), z.string()),
    expiresAt: z.string().datetime(),
  })
  .strict();

export type VideoUploadIntentResponseDto = z.infer<
  typeof videoUploadIntentResponseSchema
>;

export const lessonPlaybackResponseSchema = z
  .object({
    lessonId: z.string().min(1),
    assetId: z.string().min(1),
    provider: videoProviderSchema,
    playbackUrl: z.string().min(1),
    expiresAt: z.string().datetime(),
    durationSec: z.number().int().min(0),
    resumePositionSec: z.number().int().min(0),
  })
  .strict();

export type LessonPlaybackResponseDto = z.infer<
  typeof lessonPlaybackResponseSchema
>;

export const enrollmentDtoSchema = z
  .object({
    id: z.string().min(1),
    userId: z.string().min(1),
    courseId: z.string().min(1),
    orderId: z.string().nullable(),
    source: enrollmentSourceSchema,
    status: enrollmentStatusSchema,
    progressPct: z.number().min(0).max(100),
    completedLessonsCount: z.number().int().min(0),
    lastAccessedLessonId: z.string().nullable(),
    enrolledAt: z.string().datetime(),
    completedAt: z.string().datetime().nullable(),
    expiresAt: z.string().datetime().nullable(),
  })
  .strict();

export type EnrollmentDto = z.infer<typeof enrollmentDtoSchema>;

export const lessonProgressDtoSchema = z
  .object({
    id: z.string().min(1),
    enrollmentId: z.string().min(1),
    userId: z.string().min(1),
    courseId: z.string().min(1),
    lessonId: z.string().min(1),
    status: lessonProgressStatusSchema,
    lastPositionSec: z.number().int().min(0),
    maxWatchedPct: z.number().min(0).max(100),
    completedAt: z.string().datetime().nullable(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type LessonProgressDto = z.infer<typeof lessonProgressDtoSchema>;
