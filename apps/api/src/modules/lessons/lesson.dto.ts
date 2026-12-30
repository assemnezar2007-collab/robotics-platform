import type {
  LessonDetailDto,
  LessonSummaryDto,
} from '@robotics-platform/shared';
import type { LessonRecord } from './lesson.model.js';

export function toLessonSummaryDto(record: LessonRecord): LessonSummaryDto {
  return {
    id: record._id.toString(),
    courseId: record.courseId.toString(),
    sectionId: record.sectionId.toString(),
    title: record.title,
    titleAr: record.titleAr ?? null,
    slug: record.slug,
    type: record.type,
    sortOrder: record.sortOrder,
    isFreePreview: record.isFreePreview,
    isRequiredForCertificate: record.isRequiredForCertificate,
    durationSec: record.durationSec,
    hasVideo: record.videoAssetId !== null,
    resourceCount: record.resources.length,
  };
}

export function toLessonDetailDto(record: LessonRecord): LessonDetailDto {
  return {
    ...toLessonSummaryDto(record),
    videoAssetId: record.videoAssetId ? record.videoAssetId.toString() : null,
    articleContent: record.articleContent ?? null,
    resources: record.resources.map((res) => ({
      title: res.title,
      kind: res.kind,
      url: res.url,
      ...(res.fileSizeBytes !== undefined
        ? { fileSizeBytes: res.fileSizeBytes }
        : {}),
    })),
  };
}
