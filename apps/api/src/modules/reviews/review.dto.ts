import type { ReviewDto } from '@robotics-platform/shared';
import type { ReviewRecord } from './review.model.js';

export function toReviewDto(record: ReviewRecord): ReviewDto {
  return {
    id: record._id.toString(),
    targetType: record.targetType,
    targetId: record.targetId.toString(),
    userId: record.userId.toString(),
    authorName: record.authorName,
    rating: record.rating,
    title: record.title,
    comment: record.comment,
    isVerifiedPurchase: record.isVerifiedPurchase,
    status: record.status,
    createdAt: record.createdAt.toISOString(),
  };
}
