import {
  CURRENCY_EGP,
  type CourseDto,
  type SectionWithLessonsDto,
} from '@robotics-platform/shared';
import type { CourseRecord } from './course.model.js';

export function toCourseDto(
  record: CourseRecord,
  sections?: readonly SectionWithLessonsDto[]
): CourseDto {
  return {
    id: record._id.toString(),
    title: record.title,
    titleAr: record.titleAr ?? null,
    slug: record.slug,
    subtitle: record.subtitle,
    subtitleAr: record.subtitleAr ?? null,
    description: record.description,
    descriptionAr: record.descriptionAr ?? null,
    instructorId: record.instructorId.toString(),
    categoryId: record.categoryId.toString(),
    domain: record.domain,
    level: record.level,
    language: record.language,
    thumbnailUrl: record.thumbnailUrl ?? null,
    promoVideoAssetId: record.promoVideoAssetId
      ? record.promoVideoAssetId.toString()
      : null,
    pricingType: record.pricingType,
    price: record.price,
    salePrice: record.salePrice ?? null,
    currency: CURRENCY_EGP,
    status: record.status,
    prerequisites: [...record.prerequisites],
    learningOutcomes: [...record.learningOutcomes],
    hardwareRequirements: record.hardwareRequirements.map((req) => ({
      productId: req.productId.toString(),
      variantId: req.variantId ? req.variantId.toString() : null,
      quantity: req.quantity,
      isRequired: req.isRequired,
      ...(req.note ? { note: req.note } : {}),
    })),
    completionRules: {
      minVideoWatchPct: record.completionRules?.minVideoWatchPct ?? 85,
      requireAllQuizzesPass:
        record.completionRules?.requireAllQuizzesPass ?? true,
      requireAllAssignmentsPass:
        record.completionRules?.requireAllAssignmentsPass ?? true,
    },
    stats: {
      totalLessons: record.stats?.totalLessons ?? 0,
      totalDurationSec: record.stats?.totalDurationSec ?? 0,
      enrollmentCount: record.stats?.enrollmentCount ?? 0,
      averageRating: record.stats?.averageRating ?? 0,
      reviewCount: record.stats?.reviewCount ?? 0,
    },
    tags: [...record.tags],
    publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    ...(sections !== undefined ? { sections: [...sections] } : {}),
  };
}
